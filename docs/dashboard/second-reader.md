---
title: Ask the second reader about a draft
description: Get questions about unsupported claims, undefined terms, repetition, and structural gaps — never a rewrite of your prose.
---

The second reader reads an item you are editing and asks questions about it. It
does not suggest wording, correct sentences, or replace text. Every question is
either something you can act on or something you dismiss, and the writing stays
yours.

This is the assistant capability built for an author who intends to remain the
author. The result has no field that could hold a better sentence.

## What it asks about

- **Unsupported claim** — a statement that needs a source, an example, or a
  reason to believe it.
- **Undefined term** — a term introduced for the first time and never explained.
- **Repetition** — a paragraph that says something an earlier paragraph already
  said.
- **Structural gap** — the draft promises something, such as a list, a
  conclusion, or a section, and does not deliver it.

## Ask for a read

1. Open an item and write or paste a draft into the description field.
2. In the **Second reader** panel, select **Ask for questions**.
3. Read each question. Select the question itself to move to the paragraph it
   concerns.
4. Select **Dismiss** for a question you do not want to act on. It stays hidden
   for that exact draft and does not come back when you reopen the item.

A question is anchored to a paragraph, not to a character offset, so moving to
it works in both the visual editor and HTML source mode.

## Stale questions and cached reads

An unchanged draft reuses its previous questions without sending another
request, so reopening an item does not cost you a model call.

If you edit the draft after a read, the panel labels the questions **Stale** and
says the draft has changed. Ask again to read the current version. A dismissed
question applies to the draft it was raised for, so editing the item makes that
observation new again.

## What leaves your browser

One request carries this item's readable text, numbered by paragraph. No other
item and no part of the archive is sent. Code blocks and scripts are left out.
The API key stays on the server and is never sent to your browser.

A very long draft is read up to the first 12,000 characters. Split a long post
into sections if you want the end read too; the panel says when a read was
limited.

## Availability and limits

The second reader uses the connection in **Settings → AI assistant** and can be
pinned to its own model under **Models per task**. If no key is configured, the
saved key cannot be read, or the task is switched off, the panel says why and
the button stays disabled. See
[Configure the AI assistant](/dashboard/ai-assistant/).

A language model is a reader, not an editor: it can miss a weak paragraph and
occasionally ask a question you consider pedantic. Dismissing a question is
cheap, and the reader is designed to stay quiet rather than push an observation
you did not ask for.
