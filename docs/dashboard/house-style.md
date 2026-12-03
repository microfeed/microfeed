---
title: Keep your house style consistent
description: Store your mechanical writing conventions once and have the item editor check every post against them, without letting a model rewrite your prose.
---

House style is the set of mechanical conventions that make a post sound like it
came from the same author as the two hundred before it: spelling variant, quote
style, dash style, serial comma, number style, heading capitalization, and date
format.

You choose those conventions once under **Settings → House style**. The item
editor then checks the post against them and reports each departure with the
convention that produced it.

The rules are deterministic. They make no network request, cost nothing to run,
and work whether or not an AI assistant is configured.

## Configure your conventions

Open **Settings → House style** and choose a value for each convention you want
enforced.

- **Spelling variant** — US English or UK English. The same choice sets the
  dictionary variant used while proofreading.
- **Quote style** — curly (“ ”) or straight (" ").
- **Dash style** — em dash (—), en dash (–), or hyphen (-).
- **Serial comma** — always (*a, b, and c*) or never (*a, b and c*).
- **Number style** — words (*one* to *nine*) or digits (*1* to *9*).
- **Heading capitalization** — title case or sentence case.
- **Date format** — month day, year; day month year; or ISO 8601.

A convention set to **Not set** is not checked at all. That is what keeps an
existing archive unchanged until you opt in. Quote style is the exception:
curly quotes are the default and the pre-publish checklist already reported
straight quotes before this setting existed.

Each choice saves immediately. The item is re-checked against the saved
convention the next time the editor loads it.

## Review house-style findings

House-style findings appear in their own **House style** group in the
pre-publish checklist, separate from the grammar and spelling suggestions in the
proofreading panel. Each finding names its convention so you can tell a
departure from your own convention apart from a mechanical error.

The rules that have an unambiguous replacement offer **Fix all**, which corrects
every occurrence in the item at once:

- quotes
- dashes used as punctuation
- number words and digits
- dates
- spelling variants

**Heading capitalization** and **serial comma** only report. Deciding whether a
heading needs a capital letter, or whether a list is really a list, needs
judgement, so the editor does not guess.

## Allow a deliberate departure

Select **Allow exception** on a finding to stop that exact occurrence being
reported for that item. The same text elsewhere in the post is still checked,
and the same text in another post is still checked. An exception is not a
site-wide ignore list.

If you edit the text around an allowed occurrence, the exception stops matching
and the finding appears again. That is deliberate: it is better to see a finding
twice than to silence the wrong span.

## What is left alone

The rules under-report rather than over-report. They skip code, links, URLs, and
quoted material where a change would be unsafe or would alter someone else's
words. Numeric ranges, years, times, versions, compound words, and partial dates
are not treated as style violations.

The model is never asked to decide a convention, and no house-style rule can
rewrite a sentence. Every fix is a verbatim text substitution you approved.
