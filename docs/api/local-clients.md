---
title: Connect apps and sync content
description: Connect official apps through browser OAuth and mirror item text and tags into local SQLite.
---

An approved app can connect to a microfeed instance using its root URL, sign in
through the browser, and keep item text and tags in local SQLite. Browsing,
latest lists, tag filters, and random review cards then work offline. Creating,
editing, publishing, and deleting content require an immediate online API save.

## Connect an official app

For setup on iPhone or iPad, see [Connect your site in the iOS app](/content-management/ios/#connect-your-site).

First [enable API access](/api/authentication/#enable-the-api) and
[built-in login](/manage/domains-and-access/#enable-built-in-login).
Cloudflare Access by itself does not provide this OAuth flow.

Official apps come with their connection details configured by microfeed. Enter
the instance URL in the app, sign in in the browser, and approve the requested
permissions. There is no app-registration form or callback URL to fill in.
If you enabled [two-factor authentication](/manage/domains-and-access/#optional-two-factor-authentication),
enter the code on the microfeed sign-in page. The client never needs the code.
Use **Account settings → App access** to review or revoke granted connections.
An emergency 2FA reset revokes those connections. Sign in again to reconnect.

Database migrations install these server-managed registrations:

| Client ID | Product | Callback |
| --- | --- | --- |
| `microfeed-apple` | iOS, iPadOS, and macOS | `org.microfeed.apple:/oauth/callback` |
| `microfeed-android` | Android | `org.microfeed.android:/oauth/callback` |
| `microfeed-browser-extension` | Chrome, Edge, and Firefox | Reserved; disabled until published extension callbacks ship |

The existing `microfeed-cli` registration is preserved and managed by microfeed.
Official native registrations are enabled for the API with read, write, and
refresh permissions available for consent. The API itself must be enabled.
These registrations prepare the server; they do not install the apps.
Custom API app registration is not exposed in the dashboard or an account
endpoint. Reusable registration policy remains in the backend for future use.
Official callback changes ship with microfeed updates and database migrations.
A public client ID is not a secret or proof of an installed app's
identity. Browser consent and PKCE remain required. MCP retains its separate
registration flow and token resource.

## Connect from a client

1. Fetch `/.well-known/microfeed` from the instance origin. It returns the API
   base URL, OAuth metadata URLs, API resource, sync endpoint, and supported
   sync versions. Discovery requires an enabled API and built-in login but does
   not require publishing the API reference.
2. Read the advertised authorization-server metadata. Use authorization code
   with PKCE **S256**, a fresh unpredictable `state`, the approved client ID, an
   exact registered callback, and an explicit `scope` within its allowed set.
3. Set `resource` to the instance origin, such as `https://feed.example.com`.
   Preserve the same resource in the code exchange and refresh requests. The
   MCP resource `/mcp/` does not authorize REST API requests.
4. Open authorization in the platform's browser authentication session. The
   administrator signs in and approves access. Verify returned `state` and
   issuer, then exchange the code using the matching verifier and callback.
5. Store access and refresh credentials securely and separately for each
   instance. Send access tokens in `Authorization: Bearer …`. Request
   `offline_access` for refresh, store each rotated refresh token atomically,
   and use the discovered revocation endpoint when disconnecting.

Public clients have no embedded shared secret. Browser and extension clients
use credential-free fetches for token, revoke, and introspection requests:
`credentials: "omit"`. These endpoints and Bearer API routes support CORS;
login, consent, and account routes keep their cookie/origin protections.

## Build the local content mirror

Call `GET /api/v1/sync/?sync_version=1&limit=100` with a Bearer credential
that has `content:read` permission. An approved app can use its OAuth access
token. A service can use a [named API key](/api/authentication/) with API
access enabled, even on a site without built-in login.

Omit `cursor` for the initial download. Each response includes these fields.

- `items`: complete current item text, status, timestamps, tag IDs, web URL,
  and saved metadata. Published, unlisted, and unpublished items are included.
- `tags`: current names, slugs, descriptions, and timestamps, including unused
  tags. Counts can be calculated locally.
- `deleted_items` and `deleted_tags`: IDs to remove, including their local
  memberships.
- `cursor` and `has_more`: opaque paging state and whether to continue.

Keep local `items`, `tags`, and `item_tags` tables. Each returned entity replaces
its old local representation; replace an item's entire membership set from
`tag_ids`. Tag and item pages may arrive in either order, so stage membership
references until their tag exists. Commit each page and its cursor in one
SQLite transaction. Retry an interrupted page using the last committed cursor.

While `has_more` is true, request the next page with that `cursor`. When false,
keep the completed cursor and use it on the next refresh. No-change refreshes
return empty arrays. Separate databases or namespaces and cursor records for
each instance prevent content or credentials from crossing sites.

Page counts are bounded at 100 entities. The server also budgets source text
size before returning bodies; large records may occupy a page alone. Media
references remain metadata. No cover images, inline images, attachments,
Pages, or static files are downloaded. Suppress automatic network resources
when rendering item HTML offline.

## How incremental reads stay small

Database triggers update one latest-state record per changed item or tag using
a global increasing version. Membership changes mark their owning item.
Deletion markers remain available for devices returning after a long absence.

Each paging run captures an upper version. An index seeks to states beyond
the saved position, then the server loads only selected bodies and memberships.
A record edited again during paging arrives in the next run. This converges to
current content; it does not promise a global point-in-time snapshot.

The first download reads the full collection. Later refreshes use an index
to find changes. Maintaining the index adds writes when content changes.
Browsing the local copy uses no additional D1 reads.

## Handle saves and schema changes

Use the existing item/tag mutation endpoints for online saves. After confirmed
success, apply the canonical result locally or refetch it. If the response is
lost, the server may have committed: reconcile before retrying; use item-create
idempotency when applicable. Do not queue failed writes for later submission.
Serialize sync pages and write-driven cache updates so an older in-flight page
cannot overwrite a confirmed save. Running sync after each confirmed mutation
fetches its full current representation and version through the same contract.

The sync format version, D1 migration history, and the app's own SQLite schema
version are independent. Ignore unknown optional fields and migrate the local
schema in the app. If a new required value was never cached, perform an explicit
backfill or rebuild; an old client may have consumed a server change without
keeping that field.

| Response | Client action |
| --- | --- |
| `400`, `invalid_sync_cursor` | Correct the malformed cursor or query. |
| `409`, `sync_reset_required` | Bootstrap a replacement content cache; retain the old readable cache until success. |
| `426`, `sync_upgrade_required` | Preserve the cache and upgrade to a supported client/protocol. |
| `401` | Refresh credentials or reconnect. |
| `403` | Request the needed permission within the owner's policy. |
| `404` | Check that the site supports sync and API access is enabled. App discovery also requires built-in login. |

Portable restore preserves custom backend configuration and uses the current
server-managed connection details for official apps, while clearing
tokens and consents. It creates new sync history, so clients reconnect and
bootstrap again. Keep device-owned review progress separate from replaceable
content caches. The read-only MCP tool `sync_content` exposes the same sync
operation; native apps can use HTTP with MCP disabled.
