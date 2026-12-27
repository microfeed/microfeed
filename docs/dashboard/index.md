---
title: Dashboard tour
description: Learn where to publish content, edit channel details, configure settings, and reach public feeds.
---

Use the Admin dashboard to manage one microfeed channel. Choose a section in
the sidebar, or open the menu on a small screen. The address and heading
change as soon as you switch sections. A spinner shows which page is loading.
You can choose another section while you wait or use your browser's Back
button to return to the previous page. If the wait is unusually long,
[check what took time to load](/manage/troubleshooting/#a-dashboard-page-takes-a-long-time-to-load).

<img width="3400" height="2358" alt="Screenshot 2026-11-23 at 4 18 22 PM" src="https://github.com/user-attachments/assets/5e88430a-0da1-46c7-a5e3-996022311dea" />

## Main areas

**Home** shows the setup checklist and links to your public feeds.

**[Add new item](/dashboard/publish/)** opens the publishing form for a post,
external URL, image, audio, video, or document.

**[Edit channel](/dashboard/edit-channel/)** manages the channel image, title,
publisher, website, categories, language, and description.

**See all items** lets you filter by publication status, sort the list, open
a public page, or edit an existing item.

**[Pages](/dashboard/pages-search-and-site-files/#create-a-page)** manages
standalone pages such as About and their order in the website navigation.

**[Tags](/dashboard/tags/)** groups items by topic. Tag names and descriptions
are public even when no published items use them.

**[Site files](/dashboard/pages-search-and-site-files/#edit-site-files)** lets
you edit and publish files such as `/robots.txt` at the root of your site.

**[API](/api/)** lets you enable integrations, manage API keys, test requests
in API Explorer, and publish the API reference.

**MCP Server** enables OAuth access for compatible AI apps and provides your
site's `/mcp/` connection URL. It has its own switch and requires built-in
administrator sign-in. Follow [Connect an AI app with MCP](/automation/mcp/)
to approve read and write access and try an unpublished draft.

**Webhooks** opens Overview, Endpoints, Event explorer, and Deliveries. It shows
whether infrastructure was never provisioned, is enabled, or is disabled with
its Queue preserved. It summarizes configured endpoints, daily
delivery usage, Queue operations, and failures. Endpoints manages destination
URLs, subscriptions, status, and signing secrets. Event explorer previews exact
payloads and sends signed tests. Deliveries shows attempts, response
diagnostics, suppression reasons, and redelivery controls. Start with
[Webhooks and integrations](/webhooks/) before connecting an endpoint, and use
[webhook operations](/webhooks/operations/) for retries, budgets, recovery, and
cost accounting.

**Settings** manages website themes and shared code, tracking URLs, subscribe
methods, site access, media storage, feed ordering, and favicon. It does not
contain the **Edit channel** form. See [Themes and website code](/dashboard/themes/)
and [Site access](/dashboard/customize/) for the two appearance and availability
workflows.

The channel control at the top of the sidebar links directly to the public
website, RSS feed, and JSON feed. The top bar also contains item search, theme,
and user menus. Select **Search** or press <kbd>Command</kbd>+<kbd>K</kbd> on a
Mac or <kbd>Ctrl</kbd>+<kbd>K</kbd> elsewhere. The dialog first shows the five
most recently updated items. Type at least two characters to search titles.

Open [**Account settings**](/manage/domains-and-access/#review-account-security)
in the user menu to manage your login, passkeys, and sessions. You can
[add an authenticator app](/manage/domains-and-access/#optional-two-factor-authentication)
to password sign-in at any time. With built-in
login, use **App access** to review or revoke connections from approved apps,
MCP clients, and the microfeed CLI.

## Light and dark dashboard themes

The theme menu offers Light, Dark, and System. This changes only the Admin,
login, and password-setup experience; the public website uses the public theme
chosen under **Settings**.

Every procedure in these docs names the control to use and the result to
expect, so you can follow it without needing a screenshot.
