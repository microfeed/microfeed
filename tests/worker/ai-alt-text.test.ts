import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {draftAdminAltText} from "@/server/admin/alt-text-handlers";
import {draftAltText} from "@/server/ai/alt-text";
import {AiRequestError, AiUnavailableError} from "@/server/ai/errors";
import {loadAiConnection, saveAiSettings} from "@/server/ai/settings";
import {
  getMediaLibraryEntry,
  recordUploadedMedia,
} from "@/server/media/library";
import {MEDIA_ALT_TEXT_MAX_LENGTH} from "@/shared/MediaAltText";

const KEY = "ollama-test-key-abcd1234";
const OBJECT_KEY = "production/images/bicycle.avif";

function visionModel(answer: unknown) {
  const requests: any[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push(body);
    return Response.json({
      message: {content: JSON.stringify(answer)},
    });
  }) as unknown as typeof fetch;
  return {fetcher, requests};
}

async function describedAsset() {
  return recordUploadedMedia(env.FEED_DB, {
    content_type: "image/avif",
    filename: "bicycle.avif",
    object_key: OBJECT_KEY,
    url: `/media/${OBJECT_KEY}`,
  });
}

function draftRequest(body: unknown): Request {
  return new Request("https://feed.example.com/admin/ajax/ai/alt-text", {
    body: JSON.stringify(body),
    headers: {"content-type": "application/json"},
    method: "POST",
  });
}

beforeEach(async () => {
  await env.FEED_DB.prepare("DELETE FROM ai_settings").run();
  await env.FEED_DB.prepare("DELETE FROM media_library").run();
  await env.FEED_DB.prepare("DELETE FROM item_image_alt_text").run();
});

describe("draftAltText", () => {
  it("sends the image to the pinned vision model and returns the draft", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
    const {fetcher, requests} = visionModel({
      alt_text: "A red bicycle leaning on a brick wall",
    });
    const result = await draftAltText(
      await loadAiConnection(env, "altText"),
      {
        contentType: "image/avif",
        imageBytes: new Uint8Array([1, 2, 3]).buffer,
      },
      {fetcher},
    );

    expect(result).toEqual({alt_text: "A red bicycle leaning on a brick wall"});
    expect(requests).toHaveLength(1);
    expect(requests[0].model).toBe("vision:7b");
    expect(requests[0].messages.flatMap((message: any) => message.images ?? []))
      .toEqual(["AQID"]);
  });

  it("fits an over-long answer instead of failing", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
    const {fetcher} = visionModel({
      alt_text: "bicycle ".repeat(MEDIA_ALT_TEXT_MAX_LENGTH),
    });
    const result = await draftAltText(
      await loadAiConnection(env, "altText"),
      {contentType: "image/png", imageBytes: new ArrayBuffer(1)},
      {fetcher},
    );
    expect(Array.from(result.alt_text).length)
      .toBeLessThanOrEqual(MEDIA_ALT_TEXT_MAX_LENGTH);
    expect(result.alt_text.length).toBeGreaterThan(0);
  });

  it("returns an empty draft when the service judges the image ornamental", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
    const {fetcher} = visionModel({alt_text: "   "});
    await expect(draftAltText(
      await loadAiConnection(env, "altText"),
      {contentType: "image/png", imageBytes: new ArrayBuffer(1)},
      {fetcher},
    )).resolves.toEqual({alt_text: ""});
  });

  it("refuses an answer without a description field", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
    const {fetcher} = visionModel({description: "A red bicycle"});
    await expect(draftAltText(
      await loadAiConnection(env, "altText"),
      {contentType: "image/png", imageBytes: new ArrayBuffer(1)},
      {fetcher},
    )).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it("refuses a file that is not an image", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
    const {fetcher, requests} = visionModel({alt_text: "x"});
    await expect(draftAltText(
      await loadAiConnection(env, "altText"),
      {contentType: "audio/mpeg", imageBytes: new ArrayBuffer(1)},
      {fetcher},
    )).rejects.toBeInstanceOf(AiRequestError);
    expect(requests).toHaveLength(0);
  });
});

describe("alt text draft endpoint", () => {
  it("rejects unknown body keys", async () => {
    const response = await draftAdminAltText({
      request: draftRequest({media_url: `/media/${OBJECT_KEY}`, nope: 1}),
    } as never);
    expect(response.status).toBe(400);
  });

  it("rejects an over-long language value", async () => {
    const response = await draftAdminAltText({
      request: draftRequest({
        language: "x".repeat(40),
        media_url: `/media/${OBJECT_KEY}`,
      }),
    } as never);
    expect(response.status).toBe(400);
  });

  it("rejects an image that is not in the media library", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
    const response = await draftAdminAltText({
      request: draftRequest({media_url: "/media/production/images/missing.avif"}),
    } as never);
    expect(response.status).toBe(400);
    expect((await response.json() as {error?: string}).error)
      .toMatch(/media library/u);
  });

  it("explains a missing vision model without sending a request", async () => {
    await describedAsset();
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const response = await draftAdminAltText({
        request: draftRequest({media_url: `/media/${OBJECT_KEY}`}),
      } as never);
      expect(response.status).toBe(502);
      expect((await response.json() as {error?: string}).error)
        .toMatch(/vision/u);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("returns the draft without saving it", async () => {
    const asset = await describedAsset();
    await saveAiSettings(env, {
      apiKey: KEY,
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
    const bucket = env.MEDIA_BUCKET;
    await bucket.put(OBJECT_KEY, new Uint8Array([1, 2, 3]));
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValue(Response.json({
      message: {content: JSON.stringify({alt_text: "A red bicycle"})},
    }));
    try {
      const response = await draftAdminAltText({
        request: draftRequest({
          language: "en",
          media_url: `/media/${OBJECT_KEY}`,
        }),
      } as never);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({alt_text: "A red bicycle"});
      expect((await getMediaLibraryEntry(env.FEED_DB, asset.id))?.alt_text)
        .toBeNull();
    } finally {
      fetchSpy.mockRestore();
      await bucket.delete(OBJECT_KEY);
    }
  });
});
