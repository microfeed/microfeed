---
title: AI writing assistant for cms.kiranbrahma.com
description: PRD for an advisory-only AI writing assistant in the admin item editor — pre-publish checklist, proofreading, alt text, house style, and second-reader questions — on a shared AI foundation.
---

# PRD: AI writing assistant for cms.kiranbrahma.com

Status: Draft
Owner: kiran-brahma
Triage: ready-for-agent
Branch: `feature/ai-writing-assistant`
Target: fork `kiran-brahma/microfeed` (personal features; not upstream microfeed)
Tracking: [#47](https://github.com/kiran-brahma/microfeed/issues/47), with phase issues #48–#53 as sub-issues

## Problem Statement

Kiran writes. That is the part of running a personal website he wants to keep
doing himself, and it is the reason the site exists. Everything around the
writing — re-reading a finished post for typos, checking that it has a
description and a category and an image, keeping capitalization and quote style
consistent with the two hundred posts before it, writing alt text, deciding
whether a draft is actually finished — costs attention that should be going into
the next paragraph.

Today Admin has exactly one AI action: drafting a 120–140 character SEO
description. That is the right shape — it proposes text, Kiran approves it, and
it never touches the body. But it leaves the repetitive work untouched.

Generic writing assistants solve the wrong problem. They rewrite sentences,
"improve" phrasing, and flatten the specific voice that makes a personal site
worth reading. For a writer whose explicit goal is that the writing remains his,
most available AI writing tools are a liability rather than a convenience.

Three concrete failures follow from this today:

- Mechanical errors reach published posts, because proofreading a fifth time is
  the least appealing task in the workflow and the easiest to skip.
- Posts publish missing something structural — no description, no category, a
  series post with no number, an image with no alt text — because "is this
  ready?" is answered from memory.
- Conventions drift across the archive, because nothing enforces them and each
  post is written months apart.

## Solution

A writing assistant that is structurally unable to write for him. It proposes;
he decides. No capability in this PRD can produce, replace, or "improve" a
sentence without an explicit click on a specific suggestion, and none of them
can publish anything.

Six capabilities, delivered in six phases so each can ship and be judged on its
own:

1. **Foundation** — one shared AI client, per-task models, result caching, a
   personal dictionary and ignore list, and a request budget. No user-visible
   feature except reliability.
2. **Pre-publish checklist** — deterministic rules that run live in the editor
   and gate the publish action.
3. **Proofreading** — spelling from a dictionary checker (not a model), then
   grammar and usage as reviewable suggestions.
4. **Alt text** — drafted from the image, edited before saving, stored on the
   media asset so reuse carries it.
5. **House style** — his conventions enforced as a typed rule set rather than a
   prompt.
6. **Second reader** — questions about the draft, never rewrites.

The governing constraint: a false positive costs one click; a false rewrite
costs the voice the site is built on. Every default under-reports rather than
over-reports.

## User Stories

### Foundation

1. As the site owner, I want every AI feature to use the connection I configured
   once, so that I do not re-enter an API key for each new feature.
2. As the site owner, I want to choose a different model per task, so that cheap
   mechanical checks stay fast and expensive analysis is only used where it
   earns its cost.
3. As the site owner, I want an unchanged draft to reuse its previous result, so
   that reopening a post does not re-bill me or make me wait.
4. As the site owner, I want a clear, specific message when the AI service is
   unreachable, so that I know whether to fix the key, the address, or simply
   retry.
5. As the site owner, I want to see which AI features are ready and which need
   setup, so that I do not discover a missing key mid-edit.
6. As the site owner, I want a daily request budget, so that a runaway loop
   cannot exhaust my Ollama quota silently.
7. As the site owner, I want the assistant to receive only the item I am
   editing, so that my archive never leaves the server.
8. As the site owner, I want to switch an individual feature off, so that I can
   stop using one I do not trust without losing the rest.
9. As the site owner, I want my saved author preferences to apply to every AI
   feature, so that I state my tone once instead of per prompt.
10. As the site owner, I want the existing SEO description button to keep
    working exactly as it does now, so that adding features does not regress the
    one AI action I already rely on.

### Pre-publish checklist

11. As the author, I want a checklist that runs before publishing, so that
    mechanical omissions never reach readers.
12. As the author, I want the checklist to flag a missing SEO description, so
    that search results do not show a truncated fallback.
13. As the author, I want the checklist to flag a missing or empty title, so that
    no post publishes as "Untitled".
14. As the author, I want the checklist to flag a post with no category, so that
    my archive stays navigable.
15. As the author, I want the checklist to flag a series post with no series
    number, so that sequences render in the intended order.
16. As the author, I want the checklist to flag a missing cover image where the
    theme will render an empty slot, so that the post does not look broken.
17. As the author, I want the checklist to flag heading levels that skip a step,
    so that the document outline stays valid for assistive technology.
18. As the author, I want the checklist to flag duplicated words, so that the
    commonest editing slip is caught for free.
19. As the author, I want the checklist to flag stray double spaces and trailing
    whitespace, so that the HTML source stays clean.
20. As the author, I want the checklist to flag straight quotes where my style
    calls for curly ones, so that typography stays consistent.
21. As the author, I want the checklist to flag a slug that collides with another
    item, so that I do not silently break a link.
22. As the author, I want the checklist to flag a broken internal link, so that
    readers do not hit a 404 from my own navigation.
23. As the author, I want the checklist to flag an image with no alt text, so
    that accessibility is not an afterthought.
24. As the author, I want the checklist to flag placeholder text left in the
    body, so that a draft fragment never publishes.
25. As the author, I want the checklist to flag a future publish date that will
    not appear on the site, so that I am not confused by a post that seems
    missing.
26. As the author, I want blocking problems separated from advisory warnings, so
    that I know what must be fixed and what is merely worth a look.
27. As the author, I want to jump from a checklist finding to the exact field it
    concerns, so that fixing it is one click rather than a hunt.
28. As the author, I want the checklist to update as I edit, so that I do not
    discover five problems at the moment I try to publish.
29. As the author, I want to publish anyway with an explicit override, so that a
    rule I disagree with cannot lock me out of my own site.
30. As the author, I want both blocking and advisory findings to be recorded when
    I override them, so that I can see later what I chose to ignore.
31. As the author, I want the deterministic checks to be free and instant, so
    that I never hesitate to run them.
32. As the site owner, I want the same rules available to content written outside
    the browser editor, so that the guarantee is not limited to how I happened to
    create the item.

### Proofreading

33. As the author, I want misspellings underlined as I type, so that I fix them
    without invoking a model.
34. As the author, I want a personal dictionary, so that names, jargon, and
    product names are not flagged every single time.
35. As the author, I want to choose US or UK spelling, so that the checker agrees
    with the variant I actually write in.
36. As the author, I want grammar and usage problems offered as a list of
    suggestions, so that I decide what changes rather than receiving a rewritten
    paragraph.
37. As the author, I want each suggestion to show the original text and the
    proposed replacement, so that I can judge it in context.
38. As the author, I want each suggestion to say what kind of problem it is, so
    that I can tell a typo from a judgement call.
39. As the author, I want to accept or reject suggestions one at a time, so that
    one bad suggestion does not force a decision on thirty.
40. As the author, I want a rejected suggestion to stay rejected, so that it does
    not reappear on every pass.
41. As the author, I want corrections limited to mechanical errors, so that
    phrasing I chose deliberately is not "fixed".
42. As the author, I want quoted material left alone, so that I never silently
    alter another person's words.
43. As the author, I want code, URLs, and structured values excluded, so that the
    checker cannot corrupt markup.
44. As the author, I want a fast pass on the current paragraph while writing and a
    full-document pass on demand, so that latency matches the moment.
45. As the author, I want a suggestion that cannot be applied safely to be shown
    for manual fixing instead of applied blindly, so that nothing is corrupted
    quietly.
46. As the author, I want to see how many issues remain, so that I know when I am
    finished.
47. As the author, I want proofreading to under-report rather than over-report,
    so that the tool never makes me doubt my own sentences.

### Alt text

48. As the author, I want alt text drafted from an image, so that accessibility is
    not the first thing I skip on a busy day.
49. As the author, I want to edit the draft before it is saved, so that the
    description is accurate rather than plausible.
50. As the author, I want alt text stored on the media asset, so that reusing an
    image carries its description into every post.
51. As the author, I want to mark an image as decorative, so that I do not have to
    invent filler text for something purely ornamental.
52. As the author, I want alt text written in the item's language, so that it
    matches the surrounding page for screen readers.
53. As the author, I want a clear message when no vision-capable model is
    configured, so that the feature fails visibly rather than silently.

### House style

54. As the author, I want my style conventions stored once, so that every post
    follows the same rules.
55. As the author, I want those conventions to cover spelling variant, quote
    style, dash style, serial comma, number style, date format, and heading
    capitalization, so that the mechanical parts of my voice are consistent.
56. As the author, I want style violations reported separately from grammar
    errors, so that I can tell "this is wrong" from "this is not my convention".
57. As the author, I want a one-click fix for the unambiguous rules, so that the
    boring corrections do not cost individual decisions.
58. As the author, I want to allow explicit exceptions, so that a deliberate
    departure is not treated as a mistake.

### Second reader

59. As the author, I want the assistant to ask questions about my draft instead of
    rewriting it, so that I do the thinking and the writing.
60. As the author, I want questions that point at unsupported claims, undefined
    terms, repetition, and structural gaps, so that I catch what a fifth read
    misses.
61. As the author, I want each question anchored to a paragraph, so that I can
    navigate straight to what it is about.
62. As the author, I want to dismiss a question, so that it is not raised again
    for that draft.
63. As the author, I want to see that the draft has changed since the questions
    were produced, so that I do not act on stale observations.
64. As the author, I want the second reader to be incapable of producing prose, so
    that there is no path by which it could write for me.

### Across all phases

65. As a reader, I want everything I read on the site to have been written by its
    author, so that the site remains worth reading.
66. As the site owner, I want an audit log of accepted and rejected suggestions,
    so that I can judge whether the assistant is actually helping.
67. As the site owner, I want a feature I cannot use to degrade to a clear
    explanation rather than a broken button, so that the editor never feels
    unreliable.

## Implementation Decisions

**Phasing and delivery.** Each phase ships as its own branch and draft pull
request against the fork, in the order listed. Later phases depend on the
foundation; no phase depends on a later one. Existing personal-site features
(categories, series, contact form, media manager, AI assistant, personal theme)
are preserved untouched.

**Advisory-only is an invariant, not a guideline.** No code path applies an AI
result without an explicit user action naming the specific change. No capability
generates, rewrites, or extends body copy. This is enforced by contract shape:
every AI module returns a list of discrete proposals or a list of questions —
never a replacement document.

**One shared AI client.** The existing single-purpose request code becomes one
client used by every capability. It owns the timeout, the refusal to follow
redirects with the key attached, the mapping from service status to a specific
human message, and a JSON-response mode. The SEO description feature migrates
onto it with no behaviour change and must keep passing its existing tests.

**Per-task model configuration.** Settings gain optional per-task model
overrides that fall back to the single configured model. This is the main cost
and latency lever: mechanical proofreading and the checklist should never wait
on the largest configured model.

**Result caching by content hash.** Results are keyed by task, item, and a hash
of the text the task saw. Editing the draft invalidates; reopening without
editing does not. The cache is private to the admin and never appears in the
public feed.

**Personal dictionary and ignore list.** Two related stores: words the spelling
checker must accept, and suggestions the author has permanently rejected. Both
are edited in Settings, both apply across all items, and neither is per-post
memory that the author has to re-teach.

**Request budget.** A daily counter per deployment, surfaced in Settings, with a
clear message when exhausted. This exists because a retry loop against a
25-second upstream timeout can burn a monthly quota in an afternoon.

**Proofreading contract.** A proofread result is a list of proposals, each
carrying the original text, the replacement, a reason, and a category. The
server validates every proposal against the text it sent: a proposal whose
original does not appear exactly once is discarded rather than repaired.
Typo and spelling categories additionally reject replacements whose edit
distance exceeds a small threshold, so a "typo fix" cannot rewrite a clause.

**Deterministic first, model second.** Repeated words, stray double spaces,
straight quotes, and missing space after punctuation are handled without any
network call. These are cheap, exact, and cover a large share of real slips. The
model is reserved for what a rule cannot decide.

**Spelling is not a model task.** A dictionary checker with the personal word
list runs locally and instantly. It never leaves the browser and never costs
anything. A language model is a poor speller in comparison and adds latency for
no benefit.

**Application strategy for text edits.** A proposal is applied against the item's
stored HTML only when its original text appears verbatim in that HTML. When the
match fails — typically because the difference spans inline formatting — the
proposal is surfaced as a located, manual fix rather than applied. The reason is
concrete: a rich text editor's internal index space and the extracted plain text
diverge once embedded media and formatting exist, so offset-based application is
not trustworthy.

**Checklist rule engine.** The rules are pure functions over an item payload,
living in the runtime-neutral shared layer, with no network access and no
database access. That single rule set is consumed by the editor for live
feedback and by the server when validating items written outside the editor.
Each rule declares a severity, the field it concerns, and a short message.

**Publishing gate.** The editor runs the checklist before the status transition
to published. Blocking findings require an explicit override, which is recorded
in a small local audit table with the item, the findings, and the timestamp. The
gate is deliberately not enforced on save, because publishing and autosaving
share the same write path; blocking the shared path would break ordinary
editing. The public feed contract is unchanged — the override is not a new item
field.

**Content-management CLI parity.** The CLI surfaces checklist findings for the
items it writes, but does not block. Blocking an automation on a style rule is
how a well-meant guardrail becomes an outage.

**Alt text storage.** The media library records gain an optional alt-text value
and an optional decorative marker. Existing rows are unaffected. Item rendering
prefers an item-specific override, then the asset's value. Alt text drafted by
the model is always presented in an editable field before it is saved.

**Vision dependency.** Alt text requires a vision-capable model on the same
Ollama connection. If none is configured, the capability reports itself
unavailable with an explanation rather than failing at the moment of use.

**House style as typed configuration.** Style rules are stored as an enumerated
configuration — spelling variant, quote style, dash style, serial comma, number
style, heading case, date format — not as free-text instructions to a model.
Deterministic rules produce deterministic findings; the model is only consulted
for the residue that genuinely needs judgement. Free-text author preferences
remain available and apply to the generative tasks.

**Second reader returns questions only.** The result type has no field capable of
holding prose, so the constraint is enforced by the shape rather than by a
request in a prompt. Questions carry a paragraph anchor and a kind. A question
is dismissed per draft, not globally.

**One assistant surface.** New capabilities live in a single panel in the item
editor rather than as scattered per-field buttons. The existing SEO panel keeps
its own button, because it is scoped to one field and already established.

**Error taxonomy.** Invalid input stays a client error with a specific message;
an unreachable, unauthorised, or rate-limited service stays a bad-gateway error.
Draft text never appears in an error message or a log line.

**Schema changes.** AI settings gain per-task model overrides, a daily budget
counter, and per-feature toggles. New tables hold the suggestion cache, the
ignore list, the personal dictionary, and the publish-override audit. The media
library gains optional alt-text and decorative columns. All are additive and
migration-tested.

**Admin API shape.** Each capability exposes one admin-authenticated,
non-cached endpoint in the existing AI namespace, accepting a JSON body and
returning either a structured result or an error message with the existing
status mapping. The checklist does not need an endpoint from the editor, because
its rules are shared code; the server uses the same rules directly when
validating non-editor writes.

## Testing Decisions

**What makes a good test here.** Assert what a caller can observe: the structured
result, the discarded proposal, the blocked publish, the persisted alt text.
Asserting prompt wording is forbidden — prompt text is prose that will churn, and
it describes an implementation rather than a contract. The question a test must
answer is "given this model response, what does the feature do", not "what words
were sent".

**Preferred seams.** Two already exist and should carry most of the weight:

- The AI task module boundary: a function that receives text and an injected
  fetcher and returns a structured result. The existing AI settings tests
  already establish this pattern with a fake fetcher that captures requests and
  replays canned responses.
- The admin AJAX boundary: one endpoint per capability, tested for
  authentication, body validation, and the mapping from failure to status and
  message.

**One new seam, proposed at the highest point available.** The checklist rule
engine is a pure function over an item payload in the runtime-neutral shared
layer. It is a single seam covering every rule, needs no network or database,
and is exhaustively unit-testable. The editor consumes it and the server consumes
it, so a rule can only exist in one place. This is the seam to build the
checklist tests around.

**No browser-automation seam.** Editor behaviour is asserted through the rule
engine and the endpoint contracts rather than by driving the UI, consistent with
how admin behaviour is currently covered.

**Modules to be tested.**

- Shared checklist engine: one test per rule family, plus a clean item that
  produces no findings, plus the blocking-versus-warning classification.
- Publish gate: a blocking finding prevents the transition without an override,
  and the override is recorded with the findings that were suppressed.
- Each AI task module: valid proposals parsed and returned; a proposal whose
  original text is absent discarded; an over-large typo replacement rejected; a
  model failure mapped to the documented message.
- Admin AI endpoints: unknown body keys rejected, wrong types rejected, service
  failure mapped to a bad-gateway response, unauthenticated access rejected.
- Settings and persistence: per-task model fallback, budget counter, encrypted
  key never exposed, cache invalidation on a changed hash.
- Media alt text: value persists on the asset, is editable, and is preferred by
  rendering when an item has no override.
- Migrations: additive columns and new tables apply cleanly to the existing
  snapshot, and existing rows keep working.

**Prior art to follow.** The existing AI settings tests for fake-fetcher and
request-capture style; the contact message tests for validation and persistence;
the categories and series tests for admin contract plus schema coverage; the
existing migration tests for additive schema changes.

**Deliberately untested.** Prompt wording, suggestion phrasing, the specific
model used, and the exact text of a generated alt description.

## Out of Scope

- Any capability that writes, rewrites, or generates body copy.
- Automatic publishing, scheduled auto-publishing, or any path where AI changes
  publication state.
- Podcast transcription, show notes, chapters, and audio generation. These need a
  different provider and belong in their own PRD.
- Embedding-based related posts, internal-link suggestions, and semantic search.
  Separate PRD; they need a vector strategy.
- Contact inbox triage and reply drafting. Separate PRD.
- Translation, social post generation, newsletters, and digests.
- A second AI vendor. Vision must work through the existing Ollama connection or
  the capability stays unavailable.
- Local or offline models.
- Storing raw model requests and responses for debugging.
- Any change to the public feed contract.

## Further Notes

**Sequencing rationale.** The foundation goes first because every later phase
depends on the shared client, the caching, and the error taxonomy; building it
once is cheaper than retrofitting it five times. The checklist goes second
because it is deterministic, carries no authorship risk, and delivers immediate
value on the very next post. Proofreading goes third despite being the originally
requested feature, because it is the most dangerous one and benefits from the
interaction pattern the checklist establishes. Alt text, house style, and the
second reader follow in increasing order of difficulty.

**The proofread risk is asymmetric.** A missed typo is a small embarrassment; a
confident rewrite that gets accepted is a permanent change to the author's voice.
Every default therefore under-reports, and the model is explicitly instructed to
stay silent about sentences that are merely not to its taste.

**Honest limits of the model layer.** Language models are mediocre proofreaders
over long documents: they miss real errors, invent corrections, and lose track of
context past a few thousand tokens. The deterministic layer and the dictionary
checker are what make the feature trustworthy; the model is a supplement, not the
foundation. This should be stated in the user-facing documentation rather than
discovered.

**The second reader is the point.** For a writer who wants to remain the writer,
questions about the draft are worth more than corrections to it. That capability
is also the hardest to get right and the easiest to make annoying, which is why
it is scheduled last, on a foundation where the interaction pattern is already
proven.

**Documentation gap.** The built-in AI assistant is currently undocumented in the
public docs; only the "AI agents using the API" material exists. Each phase
should add its own page, and the docs should state the advisory-only guarantee
plainly, so a reader knows what the assistant will and will not do to a post.

**Cost control is a product feature.** Per-task model routing, content-hash
caching, and the daily budget are not plumbing details; they are what make the
assistant affordable to leave switched on.
