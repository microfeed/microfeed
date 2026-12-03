---
title: Theme contract and rendering
description: Understand the manifest, eight render slots, Mustache context, Pages, navigation, search hooks, schemas, fixtures, and package limits.
---

The generated schemas in each theme repository are the exact contract for its
manifest and render context. Read them before editing templates or generating
theme code.

## Format versions and slots

Format v1 themes have six slots and remain compatible with feed and item
pages. Format v2 adds standalone Pages and public Search, for eight slots total:

| Slot | Purpose |
| --- | --- |
| `webFeed` | Render the public feed home page. |
| `webItem` | Render one item page. |
| `webPage` | Render a standalone Page, including the editable default 404 Page. |
| `webSearch` | Render the complete `/search/` results page. |
| `webHeader` | Insert markup before `</head>`. |
| `webBodyStart` | Insert markup immediately after `<body>`. |
| `webBodyEnd` | Insert markup immediately before `</body>`. |
| `rssStylesheet` | Provide the complete RSS XSL stylesheet. |

An active format v1 theme prevents a Page from becoming Published or Unlisted.
It does not block Page drafts. Use format v2 for Pages, navigation, and public
search.

## Manifest and render context

`microfeed-theme.json` declares package identity, semantic version, compatible
microfeed versions, the theme file paths, and optional assets. Its optional
`description` is a short, public summary of what the theme is good for and is
limited to 280 characters. One package ID and version identifies one immutable
set of content.

A theme may also declare one `previewFixture`, such as
`fixtures/editorial.json`. The value must be a safe relative path to a UTF-8
JSON object no larger than 128 KiB. Admin uses this theme-specific fixture as
the default demo dataset while still allowing the owner to switch to the
current site's published content. A declared fixture is stored independently
from templates and assets, participates in the immutable package checksum, and
survives installation, Admin-derived drafts, publication, `theme init`, and
`theme export`. Admin drafts inherit it but cannot edit it. Themes without a
declared fixture continue previewing current-site data.

A format v2 manifest may also declare `searchItemDestination` to control where
item results open in both the popup and `/search/`:

| Value | Item destination and feed field |
| --- | --- |
| `web` | The local microfeed item page from JSON Feed `items[]._microfeed.web_url`. RSS uses it as `<item><link>` only when Item URL is empty. |
| `url` | The custom Item URL from JSON Feed `items[].url` and RSS `<item><link>`. |
| `attachment` | The media attachment from JSON Feed `items[].attachments[0].url` and RSS `<item><enclosure url="…">`. |

Omission is equivalent to `web`. When the selected custom value is missing,
microfeed falls back to the local item page; Page results always keep their
local Page URL.

The render context begins with the public JSON Feed and adds:

- `current_year`;
- `_theme.package_id`;
- `_theme.version`;
- `_theme.asset_base_url`;
- `navigation_pages` on public HTML views;
- `page` on the Page slot;
- `search` on the Search slot; and
- the optional contact-form keys described in [Render the contact Page](#render-the-contact-page).

On item pages, use `items.0`. The `item` alias remains available only for
compatibility with older themes.

Microfeed marks the first item in a rendered list that has an image with
`_microfeed.is_first_image`. Load that image eagerly with
`loading="eager" fetchpriority="high"` and keep every later image on
`loading="lazy"`, so the first meaningful image starts immediately without
spending a visitor's data on images they never reach. An item's `image` is the
cover or thumbnail; it is not guaranteed to have known dimensions, so reserve
space with a CSS `aspect-ratio` box or a capped `max-height` rather than
inventing `width` and `height` numbers.

When an item's image has an author-supplied description, the render context adds
`image_alt` (the text) and `image_alt_specified` (true when the author set it,
including an empty value for a decorative image). Use the pair so a missing
description still falls back to the item title rather than to an empty alt:

```mustache
alt="{{#image_alt_specified}}{{image_alt}}{{/image_alt_specified}}{{^image_alt_specified}}{{title}}{{/image_alt_specified}}"
```

An `image_alt_specified` with an empty `image_alt` is deliberate: the image is
decorative and should render `alt=""`. The values appear only in the render
context; the JSON Feed keeps its existing fields.

Mustache remains logicless: variables, escaped and unescaped values, sections,
inverted sections, and iteration are supported. Owner-authored rich HTML such
as item or Page `content_html` is sanitised against a fixed allowlist when it
is saved, then rendered as trusted HTML with triple braces. Escape ordinary
text and attributes by default.

## Render Pages and navigation

`navigation_pages` contains Published Pages whose **Show in navigation**
setting is enabled, in the order selected in Admin. Draft, Unlisted, and the
special 404 Page are excluded. Navigation is website-only and never adds a
Page to RSS or JSON Feed.

Render the same navigation in feed, item, Page, and Search templates:

```html
<nav aria-label="Site navigation">
  {{#navigation_pages}}
    <a href="{{url}}">{{navigation_label}}</a>
  {{/navigation_pages}}
</nav>
```

The `webPage` slot also renders the protected default 404 Page. Check
`page.is_not_found_page` only when the theme needs distinct 404 styling; the
ordinary Page structure should otherwise work unchanged.

## Render the contact Page

The Page whose slug is `contact` also receives contact-form state. Post the
form back to `/contact/` so a rejected submission can be rendered again with
an explanation instead of a blank form. The keys are optional and empty on a
fresh form, so a theme that ignores them still renders a working form.

| Key | Meaning |
| --- | --- |
| `is_contact_page` | `true` only on the contact Page. |
| `contact_sent` | `true` after a stored submission; show the success message. |
| `contact_error` | Summary of a rejected submission; empty otherwise. It also explains a discarded submission that has no invalid field. |
| `contact_field_errors` | Non-empty when at least one field is invalid, so render the field list only when there is something to list. |
| `contact_name`, `contact_email`, `contact_message` | Values from the rejected submission, ready to repopulate the fields. |
| `contact_name_error`, `contact_email_error`, `contact_message_error` | Why that field is invalid; empty when the field is acceptable. |

Render the summary in an alert region, mark each affected field
`aria-invalid="true"`, and point `aria-describedby` at the field's error text.
A live region that is already in the document on load is not reliably
announced, so give the summary an `id` and `tabindex="-1"` and move focus to it
once it renders:

```html
{{#contact_error}}
<div id="contact-error" role="alert" tabindex="-1">
  <p>{{contact_error}}</p>
  {{#contact_field_errors}}
  <ul>
    {{#contact_name_error}}<li>{{contact_name_error}}</li>{{/contact_name_error}}
    {{#contact_email_error}}<li>{{contact_email_error}}</li>{{/contact_email_error}}
    {{#contact_message_error}}<li>{{contact_message_error}}</li>{{/contact_message_error}}
  </ul>
  {{/contact_field_errors}}
</div>
<script>
  document.getElementById("contact-error")?.focus();
</script>
{{/contact_error}}
<form action="/contact/" method="post">
  <label for="contact-name">Name</label>
  <input{{#contact_name_error}} aria-describedby="contact-name-error" aria-invalid="true"{{/contact_name_error}} id="contact-name" name="name" type="text" value="{{contact_name}}">
  {{#contact_name_error}}<p id="contact-name-error">{{contact_name_error}}</p>{{/contact_name_error}}
  <div aria-hidden="true" class="contact-honeypot">
    <label for="contact-extra">Leave this field empty</label>
    <input autocomplete="off" id="contact-extra" name="mf_contact_extra" tabindex="-1" type="text">
  </div>
  <button type="submit">Send</button>
</form>
```

The hidden `mf_contact_extra` field is a trap for automated submissions. Keep
it out of sight, out of the tab order, and hidden from assistive technology;
microfeed discards a submission that fills it and reports a generic failure
without explaining the trap. Installed themes that omit the field keep working.

Mustache escapes these values, so the visitor's text cannot inject markup.

## Connect public search

microfeed injects one accessible search dialog into every public HTML page and
owns its keyboard handling, request cancellation, safe result rendering, and
typeahead behavior. Do not copy that dialog or script into the theme. Add
`data-microfeed-search-open` to a theme control that should open it:

```html
<button
  type="button"
  aria-haspopup="dialog"
  aria-controls="microfeed-search-dialog"
  data-microfeed-search-open
>
  Search
</button>
```

The `webSearch` slot owns the surrounding layout for `/search/`. Wrap a normal
GET form in the native `<search>` element and use `search.query` and the stable
input and results hooks:

```html
<search>
  <form action="/search/" method="get">
    <label for="site-search">Search this site</label>
    <input
      id="site-search"
      name="q"
      type="search"
      value="{{search.query}}"
      data-microfeed-search-input
    >
    <button type="submit">Search</button>
    <div
      aria-live="polite"
      data-microfeed-search-results
      data-microfeed-search-details
    ></div>
  </form>
</search>
```

The optional details hook adds a short date and excerpt to each result. The
dialog and results use stable `data-microfeed-search-*` hooks and
`mf-public-search*` classes for targeted styling.

The dialog keeps scrolling inside itself: its results list scrolls, and a
wheel or touch gesture that no region inside the dialog can use leaves the page
behind it where it was. Do not add body or root scroll locking around it.
Escape, the close button, and a press on the backdrop all dismiss it; the
dialog declares `closedby="any"` and microfeed supplies a pointer fallback for
browsers that do not support declarative light dismiss.

Every rendered result exposes title, type, destination hostname, and optional
details elements. The hostname comes from the resolved link destination and is
hidden by default. Enable it for Item results and customize the two result
surfaces independently in the Web header:

```css
[data-microfeed-search-result-type="item"] {
  --mf-search-result-domain-display: inline;
}

[data-microfeed-search-results-context="popup"] .mf-public-search-result {
  padding: 0.6rem;
}

[data-microfeed-search-results-context="page"] .mf-public-search-result {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
}

.mf-public-search-result__domain {
  color: var(--mf-muted);
}
```

Use `.mf-public-search-result__title`, `__type`, `__domain`, and `__details`
for individual parts. The result link also has
`data-microfeed-search-result-type="item|page"`; its container has
`data-microfeed-search-results-context="popup|page"`. Keep the supplied link
and text nodes instead of reconstructing untrusted result HTML.

Define `--mf-accent`, `--mf-background`, `--mf-surface`, `--mf-text`,
`--mf-muted`, and `--mf-border` color tokens so the injected dialog follows the
theme. Search preview uses representative results because live search is not
available inside the isolated preview.

## Schemas, fixtures, and package limits

A generated repository includes JSON Schemas under `.microfeed/schemas/`, a
representative package fixture, and built-in test fixtures for empty, minimal,
rich, paginated, media-heavy, missing-optional, multi-author, and hostile-rich-
HTML content.

Package limits are:

- 128 KiB per text slot;
- 512 KiB total theme text;
- 128 KiB for the optional declared preview fixture;
- 100 declared assets;
- 5 MiB per asset; and
- 20 MiB total assets.

Validation rejects absolute paths, traversal, symlinks, missing or malformed
declared preview fixtures, undeclared files, malformed Mustache, invalid
semantic versions, incompatible microfeed ranges, and unsupported asset types.
Tests check deterministic rendering, HTML structure, and valid RSS XSL; themes
are trusted code, so they do not sanitize intentional HTML or JavaScript.

Continue with [Bundle CSS, JavaScript, and assets](/themes/assets/) or return to
[Build and release a theme](/themes/).

## SEO metadata and attribution

Channel and item `_microfeed.seo` contain configured title, description, and
`social_image` overrides. Social image
metadata includes `url`, `width`, `height`, `mime_type`, and optional `alt`.
`_microfeed.slug` is present for clean item URLs. Always link to
`items[]._microfeed.web_url` rather than rebuilding a URL from the title or ID.

Channel `_microfeed.publisher` contains the existing publisher name and optional
`type` (`Person` or `Organization`), `url`, and `same_as` profile links.
Channel `_microfeed.authors` contains defaults; an item's extension contains
only its own author override. Standard item `authors` supplies effective names
and profile URLs, suitable for visible attribution:

```html
{{#items.0.authors}}
  {{#url}}<a href="{{url}}" rel="author">{{name}}</a>{{/url}}
  {{^url}}<span>{{name}}</span>{{/url}}
{{/items.0.authors}}
```

The platform generates title, description, canonical, Open Graph, Twitter card,
and JSON-LD metadata for the homepage and item pages. Explicit SEO settings
override matching custom head tags. Otherwise custom/theme tags take precedence
over generated defaults. An item's HTTP(S) `url` (Link) supplies its canonical,
Open Graph, and structured-data URL, overriding matching custom head tags.
An empty Link falls back to `_microfeed.web_url`; it does not redirect the local
page. Managed tags are deduplicated; unrelated markup and
custom structured data remain. Do not infer authorship from a publisher name.

New immutable Default theme versions include visible attribution. Existing
installed versions and custom themes remain unchanged; installing and activating
a new version is a separate choice.
