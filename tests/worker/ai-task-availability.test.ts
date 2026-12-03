import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {
  generateAdminSeoDescription,
  updateAdminAiSettings,
} from "@/server/admin/ai-handlers";
import {AiRequestError, AiUnavailableError} from "@/server/ai/errors";
import {generateProofreadingProposals} from "@/server/ai/proofread";
import {
  getAiSettingsView,
  getAiTaskState,
  loadAiConnection,
  saveAiSettings,
} from "@/server/ai/settings";

const KEY = "ollama-test-key-abcd1234";

beforeEach(async () => {
  await env.FEED_DB.prepare("DELETE FROM ai_settings").run();
});

function model() {
  const requests: any[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push(body);
    return Response.json({
      message: {
        content: body.format === "json"
          ? JSON.stringify({proposals: []})
          : "done",
      },
    });
  }) as unknown as typeof fetch;
  return {fetcher, requests};
}

function taskState(view: Awaited<ReturnType<typeof getAiSettingsView>>, task: string) {
  return view.taskAvailability.find((entry) => entry.task === task)!;
}

function seoRequest(): Request {
  return new Request("https://feed.example.com/admin/ajax/ai/seo-description", {
    body: JSON.stringify({content: "body", itemId: "item0000001", title: "T"}),
    headers: {"content-type": "application/json"},
    method: "POST",
  });
}

/** Run the SEO endpoint and prove the model was never called. */
async function expectNoModelRequest(): Promise<Response> {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  try {
    const response = await generateAdminSeoDescription({
      request: seoRequest(),
    } as never);
    expect(response.status).toBe(502);
    expect(fetchSpy).not.toHaveBeenCalled();
    return response;
  } finally {
    fetchSpy.mockRestore();
  }
}

describe("per-task availability", () => {
  it("reports the text tasks ready once a key and model are saved", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    const view = await getAiSettingsView(env);
    expect(taskState(view, "proofreading")).toEqual({
      enabled: true,
      status: "ready",
      task: "proofreading",
    });
    expect(taskState(view, "seoDescription")).toEqual({
      enabled: true,
      status: "ready",
      task: "seoDescription",
    });
  });

  it("reports alt text unavailable until a vision model is chosen", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    const view = await getAiSettingsView(env);
    expect(taskState(view, "altText")).toMatchObject({
      enabled: true,
      reason: expect.stringMatching(/vision/u),
      status: "unavailable",
    });
    await expect(loadAiConnection(env, "altText"))
      .rejects.toThrow(/vision/u);
  });

  it("reports one task's state to the surface that shows its action", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    expect(await getAiTaskState(env, "altText")).toMatchObject({
      reason: expect.stringMatching(/vision/u),
      status: "unavailable",
    });

    await saveAiSettings(env, {taskModels: {altText: "vision:7b"}});
    expect(await getAiTaskState(env, "altText")).toEqual({
      enabled: true,
      status: "ready",
      task: "altText",
    });
  });

  it("reports alt text ready when its own vision model is pinned", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
    const view = await getAiSettingsView(env);
    expect(taskState(view, "altText")).toEqual({
      enabled: true,
      status: "ready",
      task: "altText",
    });
    await expect(loadAiConnection(env, "altText")).resolves.toMatchObject({
      model: "m",
      taskModels: {altText: "vision:7b"},
    });
  });

  it("turns one task off without affecting the other", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      disabledTasks: ["seoDescription"],
      model: "m",
    });
    const view = await getAiSettingsView(env);
    expect(taskState(view, "seoDescription")).toMatchObject({
      enabled: false,
      reason: expect.stringMatching(/turned off/u),
      status: "off",
    });
    expect(taskState(view, "proofreading")).toMatchObject({
      enabled: true,
      status: "ready",
    });

    await expect(loadAiConnection(env, "seoDescription"))
      .rejects.toThrow(/turned off/u);
    await expect(loadAiConnection(env, "seoDescription"))
      .rejects.toBeInstanceOf(AiUnavailableError);

    const {fetcher, requests} = model();
    await generateProofreadingProposals(
      await loadAiConnection(env, "proofreading"),
      {html: "<p>Their going to the store.</p>"},
      {fetcher},
    );
    expect(requests).toHaveLength(1);
  });

  it("keeps a task switched off when an unrelated setting is saved", async () => {
    await saveAiSettings(env, {disabledTasks: ["proofreading"]});
    await saveAiSettings(env, {spellingVariant: "uk"});
    expect((await getAiSettingsView(env)).taskAvailability[0]).toMatchObject({
      enabled: false,
      status: "off",
      task: "proofreading",
    });
  });

  it("ignores a stored toggle list that could not have passed validation", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    await env.FEED_DB.prepare("UPDATE ai_settings SET disabled_tasks = ? WHERE id = 1")
      .bind(JSON.stringify(["proofreading", 5]))
      .run();
    const view = await getAiSettingsView(env);
    expect(view.taskAvailability.every((task) => task.enabled)).toBe(true);
    await expect(loadAiConnection(env, "seoDescription")).resolves.toBeDefined();
  });

  it("explains a missing connection instead of failing at the moment of use", async () => {
    const view = await getAiSettingsView(env);
    for (const task of view.taskAvailability) {
      expect(task).toMatchObject({
        enabled: true,
        reason: expect.stringMatching(/API key/u),
        status: "unavailable",
      });
    }
    await expect(loadAiConnection(env, "proofreading"))
      .rejects.toThrow(/API key/u);
    const response = await expectNoModelRequest();
    expect((await response.json() as {error?: string}).error).toMatch(/API key/u);
  });

  it("reports an unusable model as unavailable with a reason", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    await env.FEED_DB.prepare("UPDATE ai_settings SET model = '' WHERE id = 1").run();
    expect(taskState(await getAiSettingsView(env), "seoDescription")).toMatchObject({
      reason: expect.stringMatching(/model/u),
      status: "unavailable",
    });
    await expect(loadAiConnection(env, "seoDescription"))
      .rejects.toThrow(/model/u);
    const response = await expectNoModelRequest();
    expect((await response.json() as {error?: string}).error).toMatch(/model/u);
  });

  it("reports a saved key that cannot be decrypted as unavailable", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    await env.FEED_DB.prepare(
      "UPDATE ai_settings SET api_key_ciphertext = 'not-a-ciphertext' WHERE id = 1",
    ).run();
    expect(taskState(await getAiSettingsView(env), "seoDescription")).toMatchObject({
      reason: expect.stringMatching(/could not be read/u),
      status: "unavailable",
    });
    await expect(loadAiConnection(env, "seoDescription"))
      .rejects.toThrow(/could not be read/u);
    const response = await expectNoModelRequest();
    expect((await response.json() as {error?: string}).error)
      .toMatch(/could not be read/u);
  });

  it("validates the toggle list and stores it through the settings endpoint", async () => {
    const patch = (body: unknown) => new Request(
      "https://feed.example.com/admin/ajax/ai/settings",
      {
        body: JSON.stringify(body),
        headers: {"content-type": "application/json"},
        method: "PATCH",
      },
    );

    const saved = await updateAdminAiSettings({
      request: patch({disabledTasks: ["proofreading"]}),
    } as never);
    expect(saved.status).toBe(200);
    const savedBody = await saved.json() as {
      taskAvailability: Array<{enabled: boolean; task: string}>;
    };
    expect(savedBody.taskAvailability.find((task) => task.task === "proofreading"))
      .toMatchObject({enabled: false});
    expect(savedBody.taskAvailability.find((task) => task.task === "seoDescription"))
      .toMatchObject({enabled: true});

    for (const body of [
      {disabledTasks: ["madeUpTask"]},
      {disabledTasks: "proofreading"},
      {disabledTasks: [5]},
      {taskEnabled: true},
    ]) {
      const response = await updateAdminAiSettings({
        request: patch(body),
      } as never);
      expect(response.status).toBe(400);
    }
    await expect(saveAiSettings(env, {
      disabledTasks: ["madeUpTask"],
    })).rejects.toBeInstanceOf(AiRequestError);
  });

  it("refuses a disabled task at the endpoint without sending a request", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      disabledTasks: ["seoDescription"],
      model: "m",
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const response = await generateAdminSeoDescription({
        request: seoRequest(),
      } as never);
      expect(response.status).toBe(502);
      expect((await response.json() as {error?: string}).error).toMatch(/turned off/u);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
