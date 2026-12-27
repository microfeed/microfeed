---
title: Pages, search, and Site Files
description: Publish standalone Pages, help visitors search the public site, and customize root-level text files.
---

microfeed separates website-only content from feed items. Use **Pages** for
documents such as About, Contact, or Resources. Use **Site Files** for raw
root-level text such as `robots.txt`, `llms.txt`, `sitemap.xml`, or a custom
`security.txt`.

## Create a Page

New installations include a Published **About** Page at `/about/`, with
**Show in navigation** enabled. Edit this starter Page to introduce your site,
publication, or project, or delete it when you no longer need it. When an
existing site updates, microfeed creates the same starter only if `/about/` is
still available; an existing or previously used About path is never replaced.

Open **Pages → Add Page** in Admin. The editor deliberately resembles the item
editor: it has the same visual/HTML content editor, plus website-specific
controls for the URL path, visibility, navigation label, and meta description.

Pages use one top-level path such as `/about/`. Enter the path separately
from the Page title. Use up to 100 lowercase letters, digits, and single
hyphens between words.

Microfeed reserves the configured Admin path (usually `admin`) and the
slugs `404`, `api`, `assets`, `cdn-cgi`, `i`, `json`, `mcp`, `media`,
`media-upload`, `rss`, `search`, `tags`, and `wp-admin`. The built-in
paths `.well-known`, `_astro`, `llms.txt`, `robots.txt`, and `sitemap.xml`
also contain characters that Page slugs cannot use.

When a published Page slug changes, microfeed keeps the old path and redirects
it permanently to the new one. Deleted Page paths also remain reserved so
they cannot silently point at unrelated content later.

The search and social description is plain text of up to 155 characters. It is
published in the Page's HTML `meta name="description"` tag; if left blank,
microfeed uses plain text extracted from the Page content.

Page visibility follows the familiar Published, Unlisted, and Draft model.
Published Pages may appear in theme navigation; Unlisted Pages have a public
URL but are omitted from navigation and public search.

Navigation is website-only theme data and does not add Pages to RSS or the
public JSON Feed. When **Show in navigation** is enabled, enter the navigation
label explicitly; it is not copied from the Page title. Return to the Pages
screen and drag Pages within **Website navigation** to choose their link order.
The drag handles also support Arrow Up and Arrow Down for keyboard ordering.

Every site also has a protected **Default 404 Page**. Edit its title,
description, and rich content like any other Page. Open `/404/` to preview it.
Missing public pages show the same themed Page with a `404` response.
The `/404/` path, Published visibility, navigation exclusion, and Page itself
are protected, so they cannot be changed or deleted. The 404 Page is also
omitted from public search, generated `llms.txt`, and generated `sitemap.xml`.

Cloudflare Assets returns an empty `404` for common security probes such as
`/.env`, `/.git/config`, `/wp-admin`, `/wp-admin/`, and paths under
`/wp-admin/`. A dashboard configured at `/wp-admin/` keeps that route.
If an older site has a Page at `/wp-admin/`, change its slug before upgrading.
The reserved path will no longer serve the Page or redirect visitors.

## Use public search

Format v2 themes can expose a search control on every public HTML page and a
complete results page at `/search/`. Visitors can also press
<kbd>Command</kbd>+<kbd>K</kbd> on macOS or <kbd>Ctrl</kbd>+<kbd>K</kbd>
elsewhere to open microfeed's accessible search dialog.

Public search includes Published items, Published Pages, and public tag names
and descriptions as separate results. Tag names do not make their assigned
items match. It excludes item
drafts, Unlisted and Draft Pages, and the protected 404 Page. The typeahead
route returns safe highlighted segments and is never cached. Submitting the
search form opens `/search/?q=...` for complete results.

Enter at least two characters. Chinese, Japanese, Korean, Thai, Lao, Khmer,
and Myanmar text can match inside a longer sentence without spaces. For
example, `中文` finds `我喜欢学习中文`. Separate terms with spaces to require
all of them, and use quotes for a phrase. These searches match literal text;
they do not translate, convert simplified and traditional Chinese, or search
by pinyin. Queries using this matching do not add typo-tolerant results.
Word searches in other scripts keep their existing prefix and title-typo
matching. Search waits until Chinese or Japanese input composition finishes.

microfeed supplies the search dialog, keyboard behavior, request cancellation,
and safe result rendering. The active theme supplies a button that opens the
dialog and the surrounding Search page layout. Theme authors can follow the
[theme contract and rendering guide](/themes/contract/#connect-public-search)
for the stable hooks and render context.

## Theme compatibility

Format v1 themes remain valid and continue rendering feed and item pages
unchanged. They do not expose Pages or public search. Admin allows Page drafts
under a v1 theme but requires an active format v2 theme before a Page can be
Published or Unlisted.

Format v2 adds two required slots:

| Slot | Context | Responsibility |
| --- | --- | --- |
| `webPage` | `page` and `navigation_pages` | Render one standalone Page, including the editable default 404 Page. `page.content_html` is trusted owner-authored rich text. |
| `webSearch` | `search` and `navigation_pages` | Render the dedicated `/search/` page and its search input/results container. |

The 404 uses the ordinary `webPage` slot, so existing format v2 themes work
without another template file. A theme can check `page.is_not_found_page` when
it wants distinct styling or structure for the 404 experience.

Older installed six-slot themes remain self-contained in D1 and continue to
render feed and item pages. The bundled Default theme is the current eight-slot
reference implementation for Pages and Search.

## Edit Site Files

Open **Site Files** in Admin. Every file has a private draft, a Draft or
Published visibility setting, a validated text content type, and a 256 KiB
template limit. Site Files use Mustache but never pass through the active theme,
so they work the same with format v1 and v2 themes.

The editor offers **Source** and **Preview** tabs. JSON, XML, RSS, Markdown,
YAML, CSS, and CSV templates use syntax highlighting; plain text uses a normal
text area. Preview renders the current unsaved source with live public data and
shows the exact response bytes instead of interpreting HTML or Markdown.

Templates receive JSON Feed fields at the top level, plus `pages`, `items`, `tags`, and
`_site`. For example, use `{{title}}`, loop through
`{{#pages}}...{{/pages}}`, or reference `_site.json_feed_url`. Every Site File
receives up to 100 newest Published items and up to 100 most recently
updated Published Pages, plus up to 100 public tags in alphabetical order.
Tag records include names, descriptions, archive/feed URLs, and published-item
counts; `_site.tags_url` links to the full paginated directory.
The special 404 Page is excluded before the Page limit
is applied. Mustache escapes values by default; triple braces opt into unescaped
output.

microfeed creates three generated defaults:

- `robots.txt` advertises the generated sitemap. Offline or headless sites
  always return a crawler-wide disallow rule.
- `llms.txt` identifies microfeed and its documentation, summarizes the site,
  Published Pages, and recent Published items, and links to the instance API
  guide when API access and public API docs are enabled.
- `sitemap.xml` contains the home page, Published Pages, Published items, the
  All tags page and tag pages, and
  supported image/video metadata.

Saving a generated file with Published visibility switches it to an override.
**Restore default file** returns it to the current microfeed default. Generated
files cannot be deleted, but they can be saved as Draft. Custom supported root
files can be created and deleted.

Saving with Published visibility validates both the Mustache source and its
rendered format. JSON and XML templates must render as valid JSON or XML.
microfeed also stores the last valid rendered result at publish time. If later
channel, Page, or item data would make an override invalid, the public route
logs the failure and serves that snapshot instead.

Successful Page, search, and Site File responses keep the standard public cache
policy: browsers revalidate while the edge may cache for five minutes and use
stale content for one day on origin errors. Site Files are invalidated after a
relevant channel, item, Page, or Site File change. Admin and API previews are
private and never cached; typeahead and 404 responses remain uncached.

## API and backups

Authenticated Page operations live under `/api/v1/pages/`. Site File draft,
publish, and reset operations live under `/api/v1/site-files/`. The generated
OpenAPI reference is the source of truth for request and response fields. Use
`POST /api/v1/site-files/preview/` to render unsaved template source without
publishing it.

Portable snapshots treat Pages, Page path history, Site File drafts, and
published overrides as durable data. The unified search corpus is derived and
is rebuilt during deployment or restore.
