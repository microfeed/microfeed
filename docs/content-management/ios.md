---
title: Publish and read on iPhone and iPad
description: Connect the microfeed iOS app to your site, save drafts, publish links from Safari, and read and search synced posts offline.
---

Use the microfeed iOS app to write posts, share links, and read your own
collection offline. You'll need iOS or iPadOS 18 or later and administrator
access to a [microfeed site](/start-here/).

<a href="https://apps.apple.com/us/app/microfeed/id6848315513"><img src="/images/app-store-badge.png" alt="Download microfeed on the App Store" width="152" data-docs-image-lightbox-ignore /></a>

To follow someone else's public site, visit their website or subscribe to
their [RSS or JSON feed](/start-here/concepts/#one-item-three-outputs) in a
feed reader.

## Connect your site

1. Sign in to your dashboard with [built-in login](/manage/domains-and-access/#enable-built-in-login).
   Cloudflare Access alone cannot authorize the app.
2. Open **API → API Settings** and turn on [**Enable API access**](/api/authentication/#enable-the-api).
   You can leave **Publish API docs** off. You don't need an API key.
3. In the app, enter your site's HTTPS address, such as `https://feed.example.com`,
   under **Instance address**. Tap **Connect to microfeed**.
4. Sign in through the browser and approve the requested permissions. Return
   to **Feed** and let the first sync finish.

You can review or revoke the connection in the dashboard under
**Account settings → App access**.

## Read and search offline

Before going offline, tap **Settings → Sync now** to get the latest items.
The app stores item text and tags on your device, including unpublished
drafts. Opening linked pages and media still requires an internet connection.

- In **Feed**, tap an item to read it or tap a tag to filter the list.
- In **Search**, look for words in titles and descriptions. Type `#` to
  choose a tag, such as `reading`, and search within that collection.
- Open **Random** to revisit older items. Swipe up at the end of an item
  to see another, or down at the top to go back.

## Save a draft or publish a post

1. In **Feed**, tap **+** and enter a title and description.
2. Optionally select **Tags** or paste a URL under **Attachment**. To
   [upload a file](/dashboard/publish/#upload-media), use the dashboard.
3. Leave **Status** set to **Unpublished** and tap **Save** to keep a draft.
   You can continue editing it in the dashboard or tap **… → Edit** on the
   item in **Feed**.
4. Tap **Publish** when you're ready. On a public site, check the post on
   the website and in the RSS and JSON feeds.

Editing, saving, and publishing require an internet connection. The app
doesn't queue changes for later.

## Share a link from Safari

In Safari or another app, tap **Share → microfeed**. Check the destination
under **Instance** and edit the title, description, or tags. Review the
full URL and remove any private details, especially after `?` or `#`.

**Publish** posts the link immediately. To review it as a draft first,
copy the URL into **Attachment** in a new item and save it as **Unpublished**.
