<div align="center">
  <a href="https://www.microfeed.org/" target="_blank">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://user-images.githubusercontent.com/1719237/210119945-50e1d444-2d12-43d2-a96d-65bdbccecb70.png">
    <img src="https://user-images.githubusercontent.com/1719237/207514210-99ddbd03-f8f0-410a-96c8-80da1afb804d.png" width="280" alt="microfeed"/>
  </picture>
  </a>
</div>

<h1 align="center">microfeed · An agentic CMS self-hosted on Cloudflare</h1>

<p align="center">
  <a href="https://docs.microfeed.org"><b>Docs</b></a>
  ·
  <a href="https://www.microfeed.org/api/v1/"><b>API</b></a>
  ·
  <a href="https://docs.microfeed.org/automation/mcp/"><b>MCP</b></a>
  ·
  <a href="https://www.npmjs.com/package/@microfeed/cli"><b>CLI</b></a>
  ·
  <a href="https://github.com/microfeed/microfeed/issues/new?assignees=&labels=bug"><b>Report Bug</b></a>
  ·
  <a href="https://github.com/microfeed/microfeed/discussions/new?category=ideas"><b>Request Feature</b></a>
  ·
  <a href="mailto:support@microfeed.org"><b>Email Us Privately</b></a>
</p>

Publish once to a website, RSS feed, and [JSON Feed](https://www.jsonfeed.org/).
microfeed runs in your Cloudflare account. Use the
[iOS app](https://apps.apple.com/us/app/microfeed/id6848315513) to publish on
the go and read your posts offline. You can also write in the browser, publish
from a terminal, or connect an AI assistant to help prepare drafts.

See the same photo collection as a [website](https://llamacorn.listennotes.com/),
[RSS feed](https://llamacorn.listennotes.com/rss/), and
[JSON Feed](https://llamacorn.listennotes.com/json/).

[Install microfeed](#-installation) · [Start publishing](#%EF%B8%8F-start-publishing) · [Explore the features](#-features)

Built by [Listen Notes](https://www.listennotes.com/).

## 📚 Table of contents
[![CI](https://github.com/microfeed/microfeed/actions/workflows/ci.yml/badge.svg)](https://github.com/microfeed/microfeed/actions/workflows/ci.yml)
[![Email us](https://img.shields.io/badge/Email-support%40microfeed.org-blue)](mailto:support@microfeed.org)

* [🚀 Installation](#-installation)
  * [Quickstarts](#quickstarts)
  * [Different ways to deploy](#different-ways-to-deploy)
  * [Advanced](#advanced)
* [✍️ Start publishing](#%EF%B8%8F-start-publishing)
  * [Publish and read on iPhone and iPad](#publish-and-read-on-iphone-and-ipad)
  * [Connect an AI app with MCP](#connect-an-ai-app-with-mcp)
  * [Change the public theme](#change-the-public-theme)
* [⭐️ How it works](#%EF%B8%8F-how-it-works)
* [✨ Features](#-features)
* [💻 FAQs](#-faqs)
* [💪 Contributions](#-contributions)
* [🛡️ License](#%EF%B8%8F-license)

## 🚀 Installation

### Quickstarts

To deploy from your computer, you need [Node.js 22.12 or newer](https://nodejs.org/) with
npm, a [Cloudflare account](https://dash.cloudflare.com/sign-up), and an email
address for the dashboard login. You can start on a free
[`workers.dev` address](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
and add a custom domain later.

**With a local AI agent**, paste this prompt into Codex, Claude Code, Cursor, or another coding assistant.

```text
Deploy microfeed to Cloudflare. Start by running `npx @microfeed/cli manage`,
then follow its instructions until deployment is verified.
```

https://github.com/user-attachments/assets/96c73a94-2068-4172-9003-8bf3a262121d

Stay nearby to sign in to Cloudflare and create your dashboard password in
the browser. Keep passwords and private setup links out of the chat.
[Follow the guided walkthrough](https://docs.microfeed.org/start-here/ai-agent/).

**From a terminal**, run these commands one at a time from any folder to
create a new site using the published release.

```console
npx @microfeed/cli manage accounts
npx @microfeed/cli manage init
```

Choose the Cloudflare account and site name when prompted. With built-in
login, open the private one-time setup link and choose your password in the
browser. Then run the status check and confirm the site address, storage, and
dashboard protection.

```console
npx @microfeed/cli manage status
```

Already have a site? [Update your existing installation](https://docs.microfeed.org/manage/update/).

### Different ways to deploy

- [Use a local AI agent](https://docs.microfeed.org/start-here/ai-agent/) to guide setup and verification.
- [Use GitHub Actions](https://docs.microfeed.org/start-here/github-actions/) to deploy a branch from your fork without installing Node.js locally.
- [Use the CLI manually](https://docs.microfeed.org/start-here/manual/) to deploy the published release with `npx @microfeed/cli manage` or your current source checkout with `yarn manage`.

[Compare installation methods](https://docs.microfeed.org/start-here/install/).

[Back to 📚TOC](#-table-of-contents)

### Advanced

* [Manage your site](https://docs.microfeed.org/manage/)
* [Update microfeed](https://docs.microfeed.org/manage/update/)
* [Add a custom domain and manage authentication](https://docs.microfeed.org/manage/domains-and-access/)
* [Manage multiple local, production, and preview instances](https://docs.microfeed.org/manage/multiple-instances/)
* [Create snapshots and migrate older Pages installations](https://docs.microfeed.org/manage/backups-and-migrations/)
* [Check status and troubleshoot problems](https://docs.microfeed.org/manage/troubleshooting/)
* [Remove a deployment safely](https://docs.microfeed.org/manage/remove/)

For exact CLI behavior and safeguards, use the [management CLI
reference](https://docs.microfeed.org/manage-cli/).

[Back to 📚TOC](#-table-of-contents)

## ✍️ Start publishing

1. Open the dashboard address from the status report and sign in.
2. Choose **Edit channel** to set the title and description.
3. Select **Add new item**. Enter a title and some text. Wait for **All changes saved** and review the **Unpublished** draft.
4. When you're ready, select **Published**. On a public site, check the item on the website, in `/rss/`, and in `/json/`.

[Learn about drafts, media, and visibility](https://docs.microfeed.org/dashboard/publish/).

<img width="3400" height="2358" alt="Dashboard home" src="https://github.com/user-attachments/assets/faedf9e4-59aa-4802-847d-41f2c2ba9581" />

| Workflow | Use it for |
| --- | --- |
| **[Admin UI](https://docs.microfeed.org/dashboard/)** | Create, edit, upload media, review drafts, and publish in the visual dashboard. |
| **[iOS app](https://docs.microfeed.org/content-management/ios/)** | Write drafts, publish links from Safari, and browse your collection offline. |
| **[CLI](https://docs.microfeed.org/automation/cli/)** | Run content commands yourself or give a local coding agent a task through `@microfeed/cli`. Requires built-in login, browser authorization, and API access. |
| **[WebMCP](https://docs.microfeed.org/content-management/webmcp/)** | Let a compatible browser agent read content and edit the visible new or unpublished draft in a protected dashboard. Experimental and draft-only. |
| **[MCP server](https://docs.microfeed.org/automation/mcp/)** | Connect an AI assistant to your instance's remote `/mcp/` endpoint over Streamable HTTP with OAuth read/write permissions. Requires built-in login and a separate MCP switch. |

See [Choose how to manage content](https://docs.microfeed.org/content-management/)
for requirements and setup links.

Use `npx @microfeed/cli` from any folder. If the agent is already working in a
Git-cloned microfeed source repository whose dependencies are installed, it
can use `yarn microfeed` as a shortcut to the repository's local CLI version.
Never paste an API key or CLI credential into an agent conversation.

### Publish and read on iPhone and iPad

<a href="https://apps.apple.com/us/app/microfeed/id6848315513"><img src="docs/public/images/app-store-badge.png" alt="Download microfeed on the App Store" width="152" /></a>

Enable built-in login and API access on your site, then
[connect the iOS app](https://docs.microfeed.org/content-management/ios/).
Start a draft on your phone and finish it in the dashboard, or publish a link
directly from Safari. Sync before going offline to read your posts, search
their text, and browse by tag.

### Connect an AI app with MCP

1. Sign in to your dashboard using built-in administrator login.
2. Open **MCP Server**, turn on **Enable MCP server**, and copy the URL,
   such as `https://feed.example.com/mcp/`.
3. Add that URL to your app as an OAuth MCP server using **Streamable HTTP**,
   then sign in and approve the requested permissions.

Select the connected integration in your app and try this prompt.

```text
Create an unpublished draft titled "My next post" from the notes below.
Return its item ID so I can review it in microfeed. Ask before publishing.
```

MCP starts disabled and has its own switch. See the
[MCP connection guide](https://docs.microfeed.org/automation/mcp/) for client
setup, refresh access, media uploads, troubleshooting, and revocation.

### Change the public theme

Open **Settings → Themes** to preview the seven [built-in themes](themes/).
New sites start with **Default** active. Try Podcast, Editorial Blog, Photo
Grid, Video Channel, Link Digest, or Product Changelog. Preview a version and
select **Activate** when you're ready to change the public site.

Create a draft to customize an installed theme. Installing a new version
leaves it inactive until you activate it. You can roll back to the previous
version. See [Themes and website code](https://docs.microfeed.org/dashboard/themes/).

Developers can [build a theme](https://docs.microfeed.org/themes/) with
[`@microfeed/theme-kit`](https://www.npmjs.com/package/@microfeed/theme-kit)
and [install it from GitHub](https://docs.microfeed.org/manage-cli/#npx-microfeedcli-manage-theme)
using `npx @microfeed/cli manage theme install`.

[Back to 📚TOC](#-table-of-contents)

## ⭐️ How it works

[Cloudflare Workers](https://workers.cloudflare.com/) runs the site, dashboard,
and API. [D1](https://developers.cloudflare.com/d1/) stores content, settings,
and theme versions. Enable [R2](https://www.cloudflare.com/products/r2/) for
uploads and packaged theme assets. You can publish text and link to media
hosted elsewhere without R2. Costs depend on usage and enabled services.
Check [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
and [R2 pricing](https://developers.cloudflare.com/r2/pricing/).

Choose [Public, Headless, or Offline](https://docs.microfeed.org/dashboard/customize/)
for your site. Public and Headless both serve RSS and JSON Feed. Offline
turns off the public website and feeds. Dashboard protection and authenticated
API access have separate settings.

See how people use microfeed for a [changelog](https://changelog.listennotes.com/),
[brand library](https://brand-assets.listennotes.com/), [domain catalog](https://www.listenhost.com/),
[book](https://the-art-of-war.microfeed.org/), and [project website](https://www.microfeed.org/).

[Back to 📚TOC](#-table-of-contents)

## ✨ Features

| Feature | What it gives you |
| --- | --- |
| [Publish many content types](https://docs.microfeed.org/dashboard/publish/#upload-media) | Share text, audio, photos, documents, external links, and MP4, WebM, or MOV videos. |
| Website, RSS, and JSON Feed | Reach browsers, podcast and feed readers, developer tools, and AI agents without publishing the same item repeatedly. |
| [Podcast-specific fields](https://docs.microfeed.org/dashboard/media-and-feeds/#podcast-fields-in-feeds) | Add transcripts, chapters with JSON import, hosts and guests, support links, content licenses, and advisory feed import locks, with Podcasting 2.0 RSS tags and JSON Feed fields. |
| [SEO / GEO](https://docs.microfeed.org/dashboard/publish/#customize-metadata-and-the-item-url) | Customize search titles, descriptions, social images, publisher and author identities, and stable item URLs, with search and social previews and structured data. |
| [Admin UI](https://docs.microfeed.org/dashboard/) | Create and edit posts, upload media, control visibility, manage settings, and preview changes in the browser. |
| [iOS app](https://docs.microfeed.org/content-management/ios/) | Publish from iPhone or iPad, search synced text offline, and rediscover older posts with Random. |
| [Content CLI](https://docs.microfeed.org/automation/cli/) | Run task-oriented content commands from a terminal or local coding agent with browser-authorized access. |
| [Experimental WebMCP](https://docs.microfeed.org/content-management/webmcp/) | Let a compatible browser agent discover read and draft-only editing tools in the signed-in dashboard. |
| [Remote MCP server](https://docs.microfeed.org/automation/mcp/) | Connect AI assistants over Streamable HTTP with OAuth read/write access to items, Pages, tags, channel details, media preparation, and Site Files. |
| [Pages and public search](https://docs.microfeed.org/dashboard/pages-search-and-site-files/) | Publish standalone pages, search content, and customize root files such as `robots.txt`. |
| [Public tags](https://docs.microfeed.org/dashboard/tags/) | Group items by topic and let readers follow individual tags via RSS or JSON Feed. |
| [API and content sync](https://docs.microfeed.org/api/local-clients/) | Use a named API key or an approved app's OAuth access token to sync items and tags. Fetch changes and deletions with a saved cursor. |
| [Webhooks](https://docs.microfeed.org/webhooks/) | Enable signed notifications for changes your integration needs to know about. |
| Versioned themes | Edit safely in Admin or install community themes from GitHub, preview inactive versions, and activate or roll back explicitly. |
| Your data on your Cloudflare account | Keep content metadata in D1 and optional media and theme assets in R2 under infrastructure you control. |
| [Portable backups](https://docs.microfeed.org/manage/backups-and-migrations/) | Export durable data, media, theme versions, and migration history from a site with R2 enabled. |
| Custom domains and access controls | Use your own web address and choose public, headless, or offline delivery while protecting the dashboard separately. |
| Serverless operation | Run on Cloudflare Workers without maintaining a traditional application server. |

For developers, the public demo has [interactive API docs](https://www.microfeed.org/api/v1/),
an OpenAPI contract in [JSON](https://www.microfeed.org/api/v1/openapi.json) and
[YAML](https://www.microfeed.org/api/v1/openapi.yaml), and agent references in
[llms.txt](https://www.microfeed.org/api/v1/llms.txt) and
[llms-full.txt](https://www.microfeed.org/api/v1/llms-full.txt).

[Back to 📚TOC](#-table-of-contents)

## 💻 FAQs

<details>
<summary><b>How can I track media downloads?</b></summary>

Open **Settings → Tracking URLs** and enter one tracking prefix per line
from a provider such as [OP3](https://op3.dev/). Check the example URL in
Settings, select **Update**, then verify the enclosure URL in your RSS feed. Tracking applies
to an item's main attachment. A cover image or an image embedded in a post
is a separate field.

</details>

<details>
<summary><b>Do I need my own domain or media storage?</b></summary>

You can start on the included Cloudflare address and link to existing media.
[Add a custom domain](https://docs.microfeed.org/manage/domains-and-access/)
when you want an address you control. [Enable R2](https://docs.microfeed.org/manage/troubleshooting/#media-upload-is-unavailable)
to upload media, use themes with packaged assets, or create a site snapshot.

</details>

<details>
<summary><b>How can I download or back up my microfeed data?</b></summary>

Cloudflare snapshots require a production site with R2 enabled. From the
computer where you manage the site, create a private archive of the database,
uploaded files, installed themes, migration history, and checksums.

```console
# Replace <instance-name> with a saved instance name.
npx @microfeed/cli manage snapshot create --instance <instance-name> --output backup.tar.gz
```

To test a copy on your computer, use `snapshot pull` with a new local name.

```console
# Replace both placeholders with saved or new instance names.
npx @microfeed/cli manage snapshot pull \
  --instance <instance-name> \
  --local-instance <local-instance-name>
```

Keep the backup private. The archive is unencrypted and can contain
administrator password hashes, unpublished content, and private media.
Encrypt it before moving it to shared storage.

Restore to a new local instance or a freshly initialized Cloudflare site
with its own unused D1 database and R2 bucket. For a Cloudflare restore,
run the dry run first and confirm the exact target name. Sign in and
reconnect apps after restoring.

See the [snapshot reference](https://docs.microfeed.org/manage-cli/#npx-microfeedcli-manage-snapshot)
for compatibility, storage requirements, and recovery steps.

</details>

[Back to 📚TOC](#-table-of-contents)

## 💪 Contributions

We welcome bug fixes, features, tests, documentation, and other improvements.
Read [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, architecture rules,
branch naming, validation, and pull request expectations. For substantial
features or architectural changes, please open an
[issue](https://github.com/microfeed/microfeed/issues/new) before starting.

[Back to 📚TOC](#-table-of-contents)

## 🛡️ License

microfeed is licensed under the [GNU Affero General Public License v3.0](LICENSE).

[Back to 📚TOC](#-table-of-contents)
