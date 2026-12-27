---
title: Status and troubleshooting
description: Diagnose account, deployment, media, login, and public-feed problems without risking content.
---

Start with the read-only status report:

```console
npx @microfeed/cli manage status
```

When several sites are saved, add the exact `--instance <name>`.

Read the final recovery message before trying a different command. The
management CLI is designed to resume interrupted work; creating or deleting a
similarly named resource by hand can make recovery harder.

## The wrong Cloudflare account appears

Run `npx @microfeed/cli manage accounts`. If you intentionally need another named Wrangler
login, select or create it with `--profile <name>`; use `--reauthorize` only
when you deliberately want fresh browser authorization. If several accounts
are listed, choose by name and full ID rather than position.

## A Worker already uses the requested name

Initialization will not overwrite an unknown Worker. If it is an existing
microfeed site, use the printed `npx @microfeed/cli manage connect --worker ... --instance ...`
command. Otherwise choose a different, distinctive project name.

## A new Cloudflare account cannot serve workers.dev yet

Cloudflare may take a few minutes to prepare the first Workers subdomain. Wait,
then rerun the same `npx @microfeed/cli manage init` command. Saved progress resumes the
unfinished work.

## Media upload is unavailable

Check whether the status report says R2 is ready, pending, or deliberately
disabled. Cloudflare may require R2 activation in the correct account. Once it
is available, use `npx @microfeed/cli manage deploy --enable-r2`; do not create an unrelated
bucket by hand.

## The dashboard login does not work

Confirm the dashboard path and authentication state in the status report.

- **Forgotten password.** [Reset the password](/manage/domains-and-access/#recover-a-forgotten-password).
  This preserves your two-factor setting.
- **Code rejected.** Check that your device’s time is correct and use the
  next code for this site. If the sign-in expired, start again.
- **Lost authenticator.** Choose **Use a recovery code** at the code prompt.
  If you lost all the codes, follow [emergency recovery](/manage-cli/#emergency-two-factor-reset).
  This signs out dashboard sessions and disconnects authorized apps.
- **Restored site.** If the original owner enabled 2FA, follow the
  [restore instructions](/manage/backups-and-migrations/#sign-in-after-a-restore)
  for the new copy.
- **Cloudflare Access.** Test each layer and logout flow in a private browser window.

## A dashboard page takes a long time to load

When you switch sections, the new page title and a spinner appear while the
server loads the data. If a list shows **Retry**, try it once. Before
reloading an editor, make sure it says **All changes saved**.

If the delay keeps happening, open your browser's developer tools and select
**Network**. Switch sections again, select the request for the destination
page, and look for `Server-Timing` in the response headers. Each `dur` value
is in milliseconds.

| Metric | What microfeed measured |
| --- | --- |
| `mf_auth` | Checking the built-in login session |
| `mf_feed` | Loading the channel, settings, and any feed data the page needs |
| `mf_collection` | Loading the initial list of items, Pages, tags, or Site Files |
| `mf_route` | Preparing the page or request handler's response |
| `mf_total` | Elapsed server time across the measured steps |

Only the steps used by that request appear. Some run together, so avoid adding
the numbers. If `mf_total` is close to the browser's request time, look for
the longest server step. If it is much shorter, check the browser's network
timings for delays connecting or downloading the response.

If you report the delay, include the two section names and the timing values.
Keep cookies, full headers, and network logs private.

## The dashboard saves, but public content is missing

Check the channel’s **Site access** setting, the item’s visibility, and the exact
public hostname. Then inspect `/`, `/rss/`, and `/json/`. An offline channel
intentionally returns not-found responses for all non-admin routes.

## API routes return 404 or 401

For a **404**, check **API → API Settings**. API access must be enabled.
Documentation URLs also require **Publish API docs**. If an approved app
cannot discover the site at `/.well-known/microfeed`, check that
[built-in login](/manage/domains-and-access/#enable-built-in-login) is active.

For a **401**, check the [Bearer credential](/api/authentication/). Update
the integration if its named key was rotated or revoked. For an approved
app, refresh its access token or [reconnect in the browser](/api/local-clients/).

## Webhook deliveries fail or stop

Open **Admin → Webhooks → Deliveries** to inspect the status, attempts,
response diagnostics, and suppression reason. Then run `npx @microfeed/cli manage status` to
check the saved infrastructure state. Enabled webhooks require the exact Queue,
producer binding, Worker consumer, resumed delivery, and hourly Cron. Disabled
webhooks require the retained Queue to be paused and empty with no binding,
consumer, or Cron. Do not rotate a signing secret or redeliver an event until
you know which receiver configuration and deployed environment are active.

If disabling or re-enabling was interrupted, rerun the same `npx @microfeed/cli manage
deploy --disable-webhooks` or `--enable-webhooks` command for the exact instance
and environment. The operation resumes from saved progress. Do not create,
rename, resume, purge, or delete a similarly named Queue by hand; an unexpected
Queue ID fails closed to protect another resource.

Use [Operate and troubleshoot webhooks](/webhooks/operations/) for response
handling, retries, budget suppression, auto-pause recovery, signing-secret
rotation, and safe manual redelivery.

## Before reporting a bug

Include the failing command, non-secret error text, operating system, and
microfeed source commit. Say what you expected and what happened instead.
Remove emails, account IDs, private dashboard URLs, tokens, and content that
should not be public.
