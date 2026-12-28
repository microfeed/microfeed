---
title: After deployment
description: Verify, secure, customize, and publish from a new microfeed site.
---

Use this checklist after deployment completes.

## Confirm the site is healthy

Run `npx @microfeed/cli manage status`. Confirm the displayed hosted
application, database, media-storage state, and dashboard protection match what
you expected. If you deployed from a Git-cloned microfeed source repository,
`yarn manage status` runs its local version of the same check.

Open these public addresses:

- `/` for the website.
- `/rss/` for RSS.
- `/json/` for JSON.

An empty new feed is normal.

## Sign in and personalize the channel

Open the dashboard URL printed by the CLI. Then:

1. Add a channel title, description, image, and publisher details.
2. Review the **Site access** mode: Public, Headless, or Offline.
3. Choose a public theme and inspect the website, RSS, and JSON links.
4. If R2 is enabled, upload a small image to test media storage.

## Publish a test item

Create a clearly labeled test item in the Admin dashboard or
[publish from your iPhone or iPad](/content-management/ios/). Check its public
page and the RSS and JSON feeds. If you use the iOS app, pull down in **Feed**
to sync the item for offline reading.

You can also [connect an AI app with MCP](/automation/mcp/) and ask it to
save an unpublished draft for review before publishing.

For a terminal-based coding agent, first [enable API access and connect the
CLI](/automation/cli/), then ask the agent to use the official
[`@microfeed/cli`](https://www.npmjs.com/package/@microfeed/cli). Inside a
Git-cloned microfeed source repository with installed dependencies, the agent
may use `yarn microfeed` as a shortcut; otherwise it should run the published
`npx @microfeed/cli` command. You remain responsible for browser authorization
and approval of destructive actions. Delete or unpublish the test when finished.

[Compare ways to manage content](/content-management/).

## Save the local connection

The published launcher stores instance connections in the platform microfeed
configuration directory, separately from its replaceable source cache. A
Git-cloned microfeed source repository instead uses its ignored `.microfeed/`
directory. Keep either workspace on a trusted computer; the read-only
`connect` workflow can reconnect to an existing compatible microfeed Worker
when local state is unavailable.

## Optional next steps

- [Set up optional two-factor authentication](/manage/domains-and-access/#optional-two-factor-authentication) for password sign-in.
- [Add a custom domain or Cloudflare Access](/manage/domains-and-access/).
- [Learn the dashboard](/dashboard/).
- [Enable the authenticated API](/api/authentication/) for an integration.
- [Connect an AI app to your MCP server](/automation/mcp/).
- [Choose an MCP, API, webhook, or CLI automation workflow](/automation/).
- [Create a portable snapshot](/manage/backups-and-migrations/).
