---
title: Describe images for screen readers
description: Draft, edit, and save alternative text for media library images so every post that reuses them reads aloud correctly.
---

Alternative text is what a screen reader announces in place of an image. This
page shows you how to write one once on the media library image, how a post can
override it, and how to mark a purely ornamental image as decorative.

The assistant can draft a description from the image itself, but a draft is only
a starting point. Nothing is saved until you edit it and select **Save
description**, and a draft you discard leaves no trace.

## How descriptions are chosen

Each image can carry one description in the media library, and each post can
carry its own description for the same image. When a page renders the image, the
first value that exists wins:

1. the description written for that post;
2. the description stored on the media library image;
3. the post title, when neither exists.

That order means a shared image reads one way across your archive, and a single
post can describe the same photo differently without changing the others.

This description replaces the title fallback for a post's **cover image**. An
image placed inside the body keeps whatever alternative text its own markup
carries, and the pre-publish checklist flags one that has none. Feed lists keep
thumbnails at `alt=""` on purpose, because the post title sits next to them and
repeating it would make a screen reader announce it twice.

## Draft and save a description

1. Open **Media library** in the admin sidebar.
2. Select **Describe** on an image.
3. Select **Draft with AI** to describe the image, or type the description
   yourself. The draft appears in the field and can be edited like any text.
4. Read it against the image. Add the detail a reader cannot see, and remove
   anything the model guessed.
5. Select **Save description**.

The saved description is stored on the image, so a post that reuses it from the
library as its cover carries the description automatically. Reusing an image
never copies text into a post: the library value is read when the page renders.

## Describe one image differently in one post

1. Open the item and add or choose its cover image.
2. Fill in **Image description** under the image. The field shows the library
   description as its placeholder so you can see what it replaces.
3. Select **Save description**.

Select **Use library description** to remove the post's own text and fall back to
the library value. A post description never changes the library image, so other
posts keep their current wording.

The same field offers **Decorative in the media library**, which marks the asset
without leaving the post. Use it when the image is ornamental in every post that
shows it.

## Mark an image decorative

A visual used only for rhythm or texture has nothing worth announcing. In the
media library, open the image and switch on **Decorative image**, then select
**Save description**.

A decorative image renders an empty alternative text, so a screen reader skips
it instead of hearing filler. A post can still describe a decorative image for
that post alone, which is the right choice when the image carries meaning in one
context and none in the others.

## Which language the draft uses

A draft is written in the item's language when you draft from the item editor.
When you draft from the media library, it uses the channel language. The
description appears next to the image in the page, so it should read in the same
language as the surrounding text.

## Choose a vision model

Image descriptions are the one AI task that needs a model able to see an image.
There is no reliable way to ask a provider which models can see, so you name one:
in **Settings → AI assistant**, set a model for **Image descriptions**. That model
is used only for this task, and it must be able to accept images.

Until you set one, **Draft with AI** is disabled and says which setting is
missing, instead of failing after a request you did not need to make. The other AI tasks keep working with the model
you already configured. See
[Configure the AI assistant](/dashboard/ai-assistant/) for the connection, the
daily budget, and the per-task switches.

## What leaves your server

Only the one image you asked about is sent, and only when you select **Draft with
AI**. The image is sent inside the request to the AI service you configured; it
is never exposed through a new public address. Drafting counts once against the
daily request budget, and saving a description you wrote yourself uses no
requests at all.

## Length and limits

One sentence is the goal, and a description is capped at 280 characters. A
longer answer from the model is shortened at a word boundary so it still fits;
edit anything the shortening loses.

## Honest limits

A generated description is a guess about a picture. It can miss the subject that
matters, misread text inside the image, or invent a name. Treat it as a first
draft: the value is only as good as your edit. An empty description is better
than a wrong one, which is why a decorative marker exists and why nothing is
saved without your confirmation.
