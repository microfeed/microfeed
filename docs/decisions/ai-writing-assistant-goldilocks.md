---
title: Goldilocks review — AI writing assistant
description: Design comparison for the AI writing assistant, choosing the simplest architecture that preserves required behaviour before implementation tickets.
---

# Goldilocks review: AI writing assistant

Status: approved

## Problem and constraints

**Problem.** An author needs mechanical and structural problems in a post
surfaced before publishing, and text corrections offered as proposals he
accepts — reliably, whether he wrote the post in the browser editor or it
arrived through the CLI — without the assistant ever writing his prose.

**Constraints that cannot change.**

- Publishing is not a distinct operation. It is the same save that runs on every
  autosave, with the status field changed. A gate placed on that path blocks
  ordinary editing.
- Items are written from three places: the admin editor, the content-management
  CLI, and the in-browser WebMCP tools. All three converge on one write path, and
  a requirement that only covers the first is not a requirement met.
- The editor is a rich-text surface over stored HTML, with a raw HTML mode
  alongside it. The stored value is HTML, not a document model.
- The model is remote, slow (tens of seconds), rate-limited, and metered. The
  API key is server-only and must never reach the browser.
- The runtime is Cloudflare Workers with D1 and R2. There is no queue, cron, or
  background-job facility in this repository, and adding one is not free.
- The public feed and API contract must not change.
- The assistant must never produce body prose. This is a product constraint, not
  a style preference.

## Required complexity

Complexity the design cannot remove:

- **Asynchrony.** The model is remote and slow. Every capability that calls it is
  asynchronous, fallible, and worth caching.
- **Proposal validation.** Models invent corrections and misreport offsets. Any
  proposed replacement must be checked against the exact source text before it is
  applied. This is irreducible.
- **Two execution contexts.** Interactive feedback must feel immediate in the
  browser; correctness for out-of-editor writes must hold on the server. Both
  exist because the product requires both.
- **The publish/save coupling.** The gate has to live above the write, not inside
  it, because the write is shared with autosave.
- **Vision.** Alt text needs a model that can see an image. Nothing local to this
  repository can supply that.

## Candidates

### A. Editor-owned checks

All rules live in a browser module. Each capability calls its own AI endpoint.
Findings sit in component state, the publish button runs a client-side check, and
an override is appended to a database row from the browser.

- **Coupling.** One module knows the rules, the AI transport, and the storage —
  three reasons to change behind one name.
- **State.** Findings are ephemeral. Nothing survives a reload, nothing is
  visible to another writer, nothing is auditable after the fact.
- **Operational.** Cheapest to deploy: no server surface beyond the AI endpoints.
- **Change cost.** A new rule is one function. The second time any rule is needed
  on the server, it is written twice and the copies drift.

This is the smallest plausible shape, and it fails a hard constraint: it cannot
hold items written outside the browser to the same standard.

### B. Server-adjudicated review

One review endpoint accepts an item and returns findings. The editor debounces
and displays them. Publishing moves server-side so the verdict and the write are
atomic, and each review is persisted against a content hash.

- **Coupling.** Genuinely deep: the editor knows only an endpoint and a display
  shape; rules, model calls, and storage sit behind one interface.
- **State.** Explicit and immutable — a review record per content hash, auditable
  and visible to the CLI.
- **Operational.** One endpoint to deploy, observe, and roll back.
- **Change cost.** High where nothing needed to change. Deterministic rules are
  pure functions; behind an endpoint they acquire latency, a Worker invocation,
  and a failure mode on every debounce window. Publishing must be redesigned
  because it is currently a save, and moving it server-side changes the editor's
  entire write model.

Correct depth, wrong seam: it puts a network boundary between two contexts that
can share code.

### C. Pure rule core, one finding shape, thin AI adapters

Rules are a pure function in the runtime-neutral layer: item in, findings out, no
I/O. AI capabilities are separate server modules that return the same finding
shape. The editor runs the rules synchronously and merges AI findings when asked.
The publish gate is rule severity plus an override. The server runs the same rules
for out-of-editor writes.

- **Coupling.** Three modules with three independent reasons to change. The rule
  core knows item fields, HTML structure, and style conventions; it knows nothing
  of Ollama, D1, HTTP, or React. AI adapters know the model, the prompt, and the
  validation contract; they know nothing of the editor or the database. The editor
  knows rendering and application.
- **State.** Findings are derived and immutable, never stored. The only persisted
  state is a disposable cache, the author's ignore list, and an audit of overrides
  — none of which is a source of truth for item content.
- **Operational.** No new runtime, no queue, no scheduler, no review records to
  keep fresh. Deploy is a migration plus code.
- **Change cost.** A new rule is one function; a new convention is one enumerator;
  a new AI capability is one adapter that must produce a shape that already exists.

## Decision

**Candidate C.** It is the only shape that satisfies the out-of-editor constraint
without paying for it twice. It takes B's single result contract — the thing that
makes the system comprehensible — while keeping the rule evaluation where it
belongs: in-process, on both sides, as a value.

Two refinements over what the PRD implied, both of which remove complexity:

1. **No provider registry and no mode flag.** The PRD gestured at a shared engine
   consumed by both sides and at AI modules with an injectable fetcher. The
   simpler form is a pure function that never calls out, plus adapters that call
   out and return its output type. A single function that sometimes performs I/O
   depending on a parameter is a hidden state machine; two things that share a
   value type are not.
2. **One finding shape, not five.** The checklist, proofreading, and house style
   are the same observation — something about this item needs attention, here is
   where and what kind. Giving each its own result contract would create five
   renderers, five endpoint shapes, and five places to add a severity. Questions
   for the second reader stay a separate type precisely because they must not be
   applicable as a fix.

## Rejected alternatives

- **A, editor-owned checks.** Cheapest to build and the fastest to demo, but it
  guarantees a second implementation the moment the CLI writes an item. Duplicated
  rules drift silently, and the drift is invisible because nothing compares them.
  The constraint it violates is the reason the feature exists.
- **B, server-adjudicated review.** The most elegant interface and the wrong
  boundary. It converts pure computation into network traffic, adds a failure mode
  to every keystroke debounce, and forces a redesign of the publish path that the
  PRD explicitly did not want. Its genuine strength — an auditable review record —
  is served by the far smaller override log in C.
- **A single generic AI endpoint with a task discriminator.** Tempting to avoid
  endpoint proliferation, rejected because the tasks take materially different
  inputs (full item, paragraph, image, draft) and a discriminator buys one route
  at the cost of per-task validation and type safety. Proliferation is a
  presentation concern, solved by the shared result shape, not by a union input.

## Interfaces and seams

**Finding** — an immutable value. It carries the rule that produced it, a severity
of block or warn, the field it targets, a short message, and optionally a proposed
replacement. The proposed replacement is always a verbatim text substitution; a
finding that cannot be expressed that way carries no fix and is presented for
manual correction. A finding can never carry free prose.

**Question** — deliberately not a finding. It carries a kind, a paragraph anchor,
and interrogative text. Keeping it a distinct type is what makes "the assistant
cannot write for him" a property of the system rather than a promise in a prompt:
there is no field in a question that could be applied to the document.

**Rules** — one pure function over an item and the style conventions. It may know
item fields, HTML structure, and conventions. It must not know HTTP, D1, the
model, or React. It has no async signature, so it can never be made to depend on
the network by accident.

**AI adapters** — one per capability, server-side, each owning its prompt and its
input validation. Each returns findings or questions. Each must express a
correction as a verbatim substitution or not at all.

**Validation boundary** — the conversion from a model response to accepted
findings happens once, in one place, adjacent to the adapters. A finding whose
original text is not present exactly once is discarded, never repaired. This
boundary is the single defence against a model rewriting something it was not
asked to touch.

**Application seam** — the editor applies a fix only through one function that
returns applied or not-applied. An unvalidated replacement cannot reach the
document because there is no other route to it.

**Storage seams** — cache, ignore list, and override audit. All three are
disposable: deleting every row costs money and patience, never correctness.

## Operational path

- **Deploy** — one additive migration plus code. No new service, no queue, no
  scheduler, no second deploy target.
- **Configure** — the existing AI settings plus a style section. Nothing new to
  provision.
- **Observe** — existing request logging, plus cache hits and rule counts if
  wanted. There is no asynchronous work to trace, because there is no asynchronous
  work beyond the request itself.
- **Recover** — a poisoned cache is cleared by deleting rows; a distrustful
  capability is switched off without affecting the others; a bad model is changed
  in settings without a deploy.
- **Rollback** — revert code; the additive columns stay and are ignored. No data
  migration runs backwards, which is the reason all schema changes are additive.
- **Migrate** — existing items are untouched. Findings are derived when asked for,
  so there is no backfill and no moment where the archive is half-checked.
- **Support** — a report of "the assistant changed my post" resolves to one
  question: which fix was applied, and its original text matched once. The
  override log and the ignore list answer both.

## Ticket boundaries

The published issues map onto this design with one correction:

- The foundation issue is pure transport, settings, cache, and budget. It touches
  no rules.
- The checklist issue owns the pure rule core. It depends on no AI work, which is
  why it has no blocking edge — this review confirms that independence rather than
  inheriting it from the PRD's prose.
- The proofreading issue adds the first AI adapter and the validation boundary.
- The alt text issue adds the only capability that changes stored data.
- The house style issue extends the rule core, so it is blocked by the checklist,
  not merely ordered after it.
- The second reader issue adds the question type and its adapter.

The issues were published before this gate ran, and this approval ratifies them:
the shapes above are the shapes they describe. Any later change of shape here
supersedes them rather than editing them in place.

## Resolved questions

Both were settled at approval and now bind the design.

1. **Alt text appears in the rendered document only.** It is stored on the media
   record and rendered by the theme. The public feed and API contract are
   unchanged; images inside a description keep whatever alternative text their
   own markup already carries. The alt text slice therefore stays small and needs
   no compatibility work.
2. **Style conventions are site-wide.** One configuration, read by the rule core.
   The core signature stays stable, no per-item default is required, and changing
   a convention re-checks the whole archive against a single source of truth.
   Per-item override is out of scope until a post actually needs to break a rule.

## Superseding decision: per-item alt text override

Status: supersedes resolved question 1 in part. Recorded while implementing
issue #51, as this document requires for a later shape change.

The resolved question said alt text is stored on the media record and needs no
compatibility work. Issue #51 adds one requirement it did not anticipate: an
individual item can override the asset description for that item alone. Storing
only the asset value cannot satisfy that without copying text into posts.

The change of shape is deliberately small:

- the asset description still lives on the media record and is still rendered by
  the theme;
- one item's override lives in its own additive table, keyed by item and media
  object key, so no item field is introduced;
- the public feed and API contract are unchanged, because resolution happens on
  a render-only copy of the feed;
- the precedence rule stays one pure function in the runtime-neutral layer:
  item override, then the asset's decorative marker, then the asset description,
  then the existing title fallback.

The alternative — a new item field — was rejected because it would have changed
the feed contract and the webhook payload for a value that only rendering reads.
