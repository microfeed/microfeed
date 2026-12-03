---
title: Proofread an item
description: Catch spelling mistakes locally and review grammar and usage suggestions one at a time in the item editor.
---

Proofreading in the item editor finds mechanical mistakes without rewriting your
prose. Spelling is checked in your browser against a bundled dictionary.
Grammar and usage suggestions come from the AI assistant you configured in
**Settings**, and every suggestion waits for your decision.

The goal is a second pair of eyes, not a ghostwriter. Nothing is applied to the
item until you accept that specific suggestion.

## What the checker covers

- **Spelling and typos** are checked locally with a dictionary plus your
  personal word list. A word you add to the dictionary is accepted in every
  item.
- **Grammar and usage** are offered as separate suggestions. Each one shows the
  original text, the replacement, its category, and a short reason.
- **Code, links, URLs, email addresses, and quoted material** are never offered
  for change.

Misspellings are underlined as you type. The proofreading panel in the item
editor lists the suggestions and the number that remain.

## Set up the checker

1. Open **Settings → AI assistant**. The connection, daily budget, and
   per-task switches are covered in
   [Configure the AI assistant](/dashboard/ai-assistant/).
2. Under **Proofreading**, choose **US English** or **UK English**.
3. Add names, product names, and jargon to the **Personal dictionary**. A word
   added here is not flagged anywhere on the site.
4. Add an API key if you want grammar and usage suggestions. Spelling works
   without one.

Select **Update** to save the variant and the personal dictionary.

## Choose a model per task

**Settings → AI assistant** has a **Models per task** field for each AI task, so
a fast mechanical check need not wait on the largest model you configured. Leave
a task blank to use the model above it. An override is used the next time that
task sends a request; nothing needs to be redeployed, and the API key is
unchanged.

## Review suggestions

1. Open an item and write in the description field. Misspellings appear with a
   wavy underline after a short pause.
2. In the **Proofreading** panel, select **Check paragraph** for a fast pass on
   the paragraph where your cursor is, or **Check document** for the whole
   body.
3. Read each suggestion. Select **Accept** to change only that span, or
   **Reject** to keep your text.
4. A rejected suggestion is remembered for that item and is not offered again.
5. If a spelling suggestion is a name or product you will use again, select
   **Add “word” to dictionary** to accept it everywhere.
6. Continue until the panel reports no suggestions.

A suggestion that spans inline formatting cannot be applied safely. The panel
labels it as a manual fix and offers **Fix in editor** instead of applying it.

## What leaves your browser

Spelling never leaves the browser: the dictionary and your personal word list
run locally. When you choose a grammar pass, the current paragraph or item body
is sent to the AI service configured in **Settings → AI assistant**. The whole
archive is never sent, and no other item is included.

## Honest limits

Language models miss real errors and occasionally propose a correction you do
not want. The local dictionary and the deterministic checks are the dependable
part; treat grammar suggestions as a supplement. It is better for the checker to
stay quiet than to push a change you did not mean.

Very long items are checked up to the first 12,000 characters in one pass. Split
long posts into sections, or use **Check paragraph** while writing, if the end
of a very long draft is not reached.
