# Index theme

A complete, versioned microfeed theme package (`local.index`) for a written
archive: a front page of specimen rows, a poster-scale head, duotone covers, and
category and series parts printed as small type.

Coding agents should edit only the paths declared in `microfeed-theme.json`,
declared assets, and optional fixtures. Do not edit files under
`.microfeed/schemas/`. The bundled `develop-microfeed-theme` skill gives coding
agents the same safe workflow. Read
[the public-site reference](../../.agents/skills/develop-microfeed-theme/references/public-site.md)
before changing public layout, Pages, navigation, or search behavior.

## Design

- **Type**: Radio Canada Big for display, Radio Canada for body, both bundled
  as Latin-subset variable WOFF2 in `assets/fonts/` under the SIL Open Font
  License (see `LICENSE-Radio-Canada*.txt`). Fallbacks are the system grotesks.
  Labels, dates, categories, and nav links are the body face a step smaller,
  sentence case, untracked.
- **Palette**: the six `--mf-*` contract tokens plus one ultramarine field. Paper
  is warm-white, ink is blue-black; the ultramarine fills the footer and tints
  every cover, and Swiss red marks an invalid field. A dark token set follows
  `prefers-color-scheme`.
- **Layout**: one capped 1520px container with growing gutters; the feed is
  full-width rows on a 2fr / 7fr / 3fr grid of cover, title, and meta, parted by
  hairlines. The newest item is set a step larger.
- **Images**: every cover prints as a duotone (grayscale plus a low-opacity
  ultramarine multiply), so the writing leads and the pictures stay in the
  sheet's ink.

## Edit and test loop

1. Read `microfeed-theme.json`, `.microfeed/schemas/manifest.schema.json`, and
   `.microfeed/schemas/theme-context.schema.json`.
2. Edit the eight declared Mustache/XSL files. Mustache is logicless.
3. Run `yarn validate`.
4. Run `yarn test`.
5. Run `yarn preview` and inspect Feed, Item, Page, Search, RSS, the contact
   form, and mobile and desktop widths.
6. Increment the immutable semantic version before installation.

The render context is the public JSON Feed plus `current_year`,
`_theme.package_id`, `_theme.version`, `_theme.asset_base_url`, ordered
`navigation_pages`, the current `page`, and Search state. Items expose
`categories` and `series` (`name`, `url`, optional `series_number`). On item
pages, use `items.0`.

The theme declares `fixtures/posts.json` as its preview fixture: eight real
entries from the owner's site, used by Admin previews and `yarn preview`.

microfeed injects and controls the public search dialog. The theme only adds
`data-microfeed-search-open` triggers and styles the documented hooks; it does
not duplicate the dialog or its controller.
