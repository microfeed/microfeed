import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it} from "vitest";

import {updateAdminAiSettings} from "@/server/admin/ai-handlers";
import {AiRequestError} from "@/server/ai/errors";
import {generateProofreadingProposals} from "@/server/ai/proofread";
import {generateSeoDescription} from "@/server/ai/seo-description";
import {
  getAiSettingsView,
  loadAiConnection,
  saveAiSettings,
} from "@/server/ai/settings";

const KEY = "ollama-test-key-abcd1234";
const CONFIGURED_MODEL = "configured:70b";
const DESCRIPTION =
  "A practical look at how small teams plan, publish, and maintain a personal website without extra tools or recurring costs.";

beforeEach(async () => {
  await env.FEED_DB.prepare("DELETE FROM ai_settings").run();
});

/** Replay one valid answer per task while recording every request body. */
function replies() {
  const requests: {body: any; url: string}[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push({body, url});
    const content = body.format === "json"
      ? JSON.stringify({proposals: []})
      : DESCRIPTION;
    return Response.json({message: {content}});
  }) as unknown as typeof fetch;
  return {fetcher, requests};
}

describe("per-task model settings", () => {
  it("round-trips overrides through the settings view", async () => {
    const saved = await saveAiSettings(env, {
      apiKey: KEY,
      model: CONFIGURED_MODEL,
      taskModels: {
        proofreading: "quick:3b",
        seoDescription: "fast:8b",
      },
    });
    expect(saved.taskModels).toEqual({
      proofreading: "quick:3b",
      seoDescription: "fast:8b",
    });
    expect(await getAiSettingsView(env)).toMatchObject({
      taskModels: {proofreading: "quick:3b", seoDescription: "fast:8b"},
    });
  });

  it("treats a blank override as no override", async () => {
    await saveAiSettings(env, {
      taskModels: {seoDescription: "fast:8b", proofreading: "quick:3b"},
    });
    const cleared = await saveAiSettings(env, {
      taskModels: {seoDescription: "", proofreading: "quick:3b"},
    });
    expect(cleared.taskModels).toEqual({proofreading: "quick:3b"});
    const allCleared = await saveAiSettings(env, {
      taskModels: {proofreading: "  "},
    });
    expect(allCleared.taskModels).toEqual({});
  });

  it("keeps overrides when an unrelated setting is saved", async () => {
    await saveAiSettings(env, {taskModels: {seoDescription: "fast:8b"}});
    await saveAiSettings(env, {spellingVariant: "uk"});
    expect((await getAiSettingsView(env)).taskModels).toEqual({
      seoDescription: "fast:8b",
    });
  });

  it("ignores a stored override that could not have passed validation", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: CONFIGURED_MODEL});
    await env.FEED_DB.prepare("UPDATE ai_settings SET task_models = ? WHERE id = 1")
      .bind(JSON.stringify({
        madeUpTask: "x:1b",
        proofreading: "quick:3b",
        seoDescription: "two words",
      })).run();
    expect((await getAiSettingsView(env)).taskModels).toEqual({
      proofreading: "quick:3b",
    });
    const {fetcher, requests} = replies();
    await generateSeoDescription(await loadAiConnection(env, "seoDescription"), {
      content: "body",
      title: "title",
    }, {fetcher});
    expect(requests[0]?.body.model).toBe(CONFIGURED_MODEL);
  });

  it("rejects an unknown task key and an invalid model name", async () => {
    await expect(saveAiSettings(env, {
      taskModels: {madeUpTask: "m:1b"},
    })).rejects.toBeInstanceOf(AiRequestError);
    await expect(saveAiSettings(env, {
      taskModels: {seoDescription: "two words"},
    })).rejects.toBeInstanceOf(AiRequestError);
    await expect(saveAiSettings(env, {
      taskModels: {proofreading: "x".repeat(201)},
    })).rejects.toBeInstanceOf(AiRequestError);
    // A rejected save leaves the previous configuration readable.
    await saveAiSettings(env, {taskModels: {seoDescription: "fast:8b"}});
    await expect(saveAiSettings(env, {
      taskModels: {seoDescription: "fast:8b", nope: "m"},
    })).rejects.toBeInstanceOf(AiRequestError);
    expect((await getAiSettingsView(env)).taskModels).toEqual({
      seoDescription: "fast:8b",
    });
  });
});

describe("per-task model routing", () => {
  it("uses the configured model for every task without an override", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: CONFIGURED_MODEL});
    const {fetcher, requests} = replies();
    await generateSeoDescription(await loadAiConnection(env, "seoDescription"), {
      content: "body",
      title: "title",
    }, {fetcher});
    await generateProofreadingProposals(await loadAiConnection(env, "proofreading"), {
      html: "<p>Their going to the store.</p>",
    }, {fetcher});
    expect(requests.map((request) => request.body.model)).toEqual([
      CONFIGURED_MODEL,
      CONFIGURED_MODEL,
    ]);
  });

  it("routes each task to its own model", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: CONFIGURED_MODEL,
      taskModels: {
        proofreading: "quick:3b",
        seoDescription: "fast:8b",
      },
    });
    const {fetcher, requests} = replies();
    await generateSeoDescription(await loadAiConnection(env, "seoDescription"), {
      content: "body",
      title: "title",
    }, {fetcher});
    await generateProofreadingProposals(await loadAiConnection(env, "proofreading"), {
      html: "<p>Their going to the store.</p>",
    }, {fetcher});
    expect(requests.map((request) => request.body.model)).toEqual([
      "fast:8b",
      "quick:3b",
    ]);
  });

  it("falls back per task when only one task is pinned", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: CONFIGURED_MODEL,
      taskModels: {seoDescription: "fast:8b"},
    });
    const {fetcher, requests} = replies();
    await generateSeoDescription(await loadAiConnection(env, "seoDescription"), {
      content: "body",
      title: "title",
    }, {fetcher});
    await generateProofreadingProposals(await loadAiConnection(env, "proofreading"), {
      html: "<p>Their going to the store.</p>",
    }, {fetcher});
    expect(requests.map((request) => request.body.model)).toEqual([
      "fast:8b",
      CONFIGURED_MODEL,
    ]);
  });

  it("applies a changed override to the next request", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: CONFIGURED_MODEL,
      taskModels: {seoDescription: "fast:8b"},
    });
    const first = replies();
    await generateSeoDescription(await loadAiConnection(env, "seoDescription"), {
      content: "body",
      title: "title",
    }, {fetcher: first.fetcher});
    await saveAiSettings(env, {
      taskModels: {seoDescription: "stronger:32b"},
    });
    const second = replies();
    await generateSeoDescription(await loadAiConnection(env, "seoDescription"), {
      content: "body",
      title: "title",
    }, {fetcher: second.fetcher});
    expect(first.requests[0]?.body.model).toBe("fast:8b");
    expect(second.requests[0]?.body.model).toBe("stronger:32b");
  });
});

describe("per-task model settings endpoint", () => {
  function settingsRequest(body: unknown): Request {
    return new Request("https://feed.example.com/admin/ajax/ai/settings", {
      body: JSON.stringify(body),
      headers: {"content-type": "application/json"},
      method: "PATCH",
    });
  }

  it("round-trips overrides and rejects an unknown task or a non-text model", async () => {
    const saved = await updateAdminAiSettings({
      request: settingsRequest({
        taskModels: {seoDescription: "fast:8b"},
      }),
    } as never);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      taskModels: {seoDescription: "fast:8b"},
    });

    for (const body of [
      {taskModels: {madeUpTask: "m:1b"}},
      {taskModels: {seoDescription: 5}},
      {taskModels: "fast:8b"},
      {taskModels: [["seoDescription", "fast:8b"]]},
    ]) {
      const response = await updateAdminAiSettings({
        request: settingsRequest(body),
      } as never);
      expect(response.status).toBe(400);
    }
  });
});
