---
title: Configure the AI assistant
description: Connect Ollama Cloud, choose a model per task, set a daily request budget, and see which AI features are ready to use.
---

The AI assistant in the admin proposes text for you to review. It never publishes
an item and never rewrites your prose on its own. Four features use it today:

- **SEO description** drafts a 120–140 character description for an item.
- **Grammar and usage** offers suggestions in the proofreading panel, with each
  change waiting for your decision. See [Proofread an item](/dashboard/proofreading/).
- **Second reader** asks questions about a draft instead of changing it. See
  [Ask the second reader about a draft](/dashboard/second-reader/).
- **Image descriptions** drafts alternative text for a media library image. See
  [Describe images for screen readers](/dashboard/image-descriptions/).

Spelling is checked in your browser and does not use the assistant. The whole
archive is never sent to the service: a request carries only the item or
paragraph you are working on.

## Connect Ollama Cloud

1. Open **Settings → AI assistant**.
2. Paste an API key from ollama.com/settings/keys.
3. Keep the address as `https://ollama.com` unless you use a compatible service.
4. Select **Update**.

The key is encrypted before it is stored, is never shown again, and is never sent
back to your browser. Changing the address requires re-entering the key, so it
cannot be forwarded to a new host by accident. If the deployment has no
encryption secret, the page says so and no key can be saved until one is set.

## Choose a model per task

**Models per task (optional)** pins a task to a faster or stronger model. Leave a
task blank to use the model above it. An override applies to the next request
that task sends; nothing needs to be redeployed and the API key is unchanged.

## Daily request budget

Every request sent to the model counts once against a deployment-wide budget of
200 requests per day. The budget exists so a retry loop against a slow service
cannot spend a monthly quota in an afternoon.

- **Settings** shows the count for today under **Budget and availability**.
- A request that is **refused** says the limit and when the count resets: at
  00:00 UTC.
- The count **resets by itself** when the UTC date changes. No scheduler or
  background job is involved.
- **Cached results are free.** Reopening an item that has not changed reuses its
  previous result without sending anything.
- **Failed and timed-out requests still count**, because the service may already
  have done the work.
- One **Generate** click can use more than one request when the model's answer
  misses the description length target and is asked again.

The budget is a safety limit, not a billing statement. Use your Ollama account
for usage and cost reporting.

## Turn a task off and check availability

The same section has a switch for each task. After **Update**:

- A **switched-off task** refuses the request with an explanation and sends
  nothing to the model. Its cached results are not served either.
- A task that cannot run says why: no API key, no encryption secret, a saved key
  that can no longer be read, or a saved model name that is not usable.
- In the item editor, the matching **Generate with AI** button, the grammar
  check buttons, and the second reader's **Ask for questions** button are
  disabled while the task is unavailable, and the reason appears beside them.
  Spelling still works because it never uses the service.
- A task that is ready says **Ready**. If the day's budget is used up, it says
  the configuration is ready but the budget is spent.

Until you select **Update**, a changed switch shows **Save to apply** — the
server keeps using the saved setting in the meantime.

## Troubleshoot a refused request

The item editor shows the reason the request could not be made:

- **Add your Ollama Cloud API key** — connect the account above.
- **The AI service rejected the API key** — replace the key in Settings.
- **The AI service does not know that model** — check the model name or the
  task override against ollama.com/api/tags.
- **The AI service is rate limiting requests** — wait and try again.
- **Could not reach the service** — check the address, the network, or retry.
- **The daily AI request budget is used up** — wait until 00:00 UTC.
- **This task is turned off** — switch it back on in Settings.

A model answer that cannot be applied safely is shown as a manual fix instead of
being applied automatically.
