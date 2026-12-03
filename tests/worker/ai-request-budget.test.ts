import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it} from "vitest";

import {generateProofreadingProposals} from "@/server/ai/proofread";
import {generateSeoDescription} from "@/server/ai/seo-description";
import {
  getAiSettingsView,
  loadAiConnection,
  saveAiSettings,
} from "@/server/ai/settings";
import {AI_DAILY_REQUEST_LIMIT} from "@/shared/AiSettings";

const KEY = "ollama-test-key-abcd1234";
const DESCRIPTION =
  "A practical look at how small teams plan, publish, and maintain a personal website without extra tools or recurring costs.";
const SEO_INPUT = {
  content: "A short note about keeping a personal website.",
  title: "A note",
};

beforeEach(async () => {
  await env.FEED_DB.prepare("DELETE FROM ai_settings").run();
});

function model() {
  const requests: any[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push(body);
    const content = body.format === "json"
      ? JSON.stringify({proposals: []})
      : DESCRIPTION;
    return Response.json({message: {content}});
  }) as unknown as typeof fetch;
  return {fetcher, requests};
}

/** Fail the test if a request reaches the model. */
function failIfCalled(): typeof fetch {
  return (async () => {
    throw new Error("The budget should have prevented this request.");
  }) as unknown as typeof fetch;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function yesterday(): string {
  return new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
}

async function setBudget(day: string, count: number): Promise<void> {
  await env.FEED_DB.prepare(
    "UPDATE ai_settings SET budget_day = ?, budget_count = ? WHERE id = 1",
  ).bind(day, count).run();
}

describe("daily request budget", () => {
  it("counts every outbound request and reports the count in Settings", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    expect((await getAiSettingsView(env)).budget).toEqual({
      exhausted: false,
      limit: AI_DAILY_REQUEST_LIMIT,
      remaining: AI_DAILY_REQUEST_LIMIT,
      used: 0,
    });

    const seo = model();
    await generateSeoDescription(
      await loadAiConnection(env, "seoDescription"),
      SEO_INPUT,
      {fetcher: seo.fetcher},
    );
    const proofreading = model();
    await generateProofreadingProposals(
      await loadAiConnection(env, "proofreading"),
      {html: "<p>Their going to the store.</p>"},
      {fetcher: proofreading.fetcher},
    );
    // Two adapters ran, so exactly two outbound requests were counted.
    expect(seo.requests).toHaveLength(1);
    expect(proofreading.requests).toHaveLength(1);

    expect((await getAiSettingsView(env)).budget).toEqual({
      exhausted: false,
      limit: AI_DAILY_REQUEST_LIMIT,
      remaining: AI_DAILY_REQUEST_LIMIT - 2,
      used: 2,
    });
  });

  it("counts a request that fails, so a retry loop cannot evade the budget", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    const failing = (async () => {
      throw new TypeError("connection reset");
    }) as unknown as typeof fetch;

    await expect(generateSeoDescription(
      await loadAiConnection(env, "seoDescription"),
      SEO_INPUT,
      {fetcher: failing},
    )).rejects.toThrow(/connection reset/u);

    expect((await getAiSettingsView(env)).budget).toMatchObject({
      used: 1,
      remaining: AI_DAILY_REQUEST_LIMIT - 1,
    });
  });

  it("does not count a cached result, because no request is sent", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    const cache = {database: env.FEED_DB, itemId: "budgetitem01"};
    await generateSeoDescription(
      await loadAiConnection(env, "seoDescription"),
      SEO_INPUT,
      {cache, fetcher: model().fetcher},
    );
    await generateSeoDescription(
      await loadAiConnection(env, "seoDescription"),
      SEO_INPUT,
      {cache, fetcher: failIfCalled()},
    );
    expect((await getAiSettingsView(env)).budget.used).toBe(1);
  });

  it("refuses at the limit with a message naming the limit and the reset", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    await setBudget(today(), AI_DAILY_REQUEST_LIMIT);

    await expect(generateSeoDescription(
      await loadAiConnection(env, "seoDescription"),
      SEO_INPUT,
      {fetcher: failIfCalled()},
    )).rejects.toThrow(
      new RegExp(`${AI_DAILY_REQUEST_LIMIT} requests.*00:00 UTC`, "u"),
    );
    expect((await getAiSettingsView(env)).budget).toMatchObject({
      exhausted: true,
      remaining: 0,
      used: AI_DAILY_REQUEST_LIMIT,
    });
  });

  it("keeps today's count when an unrelated setting is saved", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    await generateSeoDescription(
      await loadAiConnection(env, "seoDescription"),
      SEO_INPUT,
      {fetcher: model().fetcher},
    );
    await saveAiSettings(env, {spellingVariant: "uk"});
    expect((await getAiSettingsView(env)).budget).toMatchObject({
      used: 1,
      remaining: AI_DAILY_REQUEST_LIMIT - 1,
    });
  });

  it("starts a fresh count when the stored day is no longer today", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    await setBudget(yesterday(), AI_DAILY_REQUEST_LIMIT);

    const result = await generateSeoDescription(
      await loadAiConnection(env, "seoDescription"),
      SEO_INPUT,
      {fetcher: model().fetcher},
    );
    expect(result.description).toBe(DESCRIPTION);
    expect((await getAiSettingsView(env)).budget).toEqual({
      exhausted: false,
      limit: AI_DAILY_REQUEST_LIMIT,
      remaining: AI_DAILY_REQUEST_LIMIT - 1,
      used: 1,
    });
  });

  it("shows a clean zero in Settings when the stored day has passed", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    await setBudget(yesterday(), 42);
    expect((await getAiSettingsView(env)).budget).toEqual({
      exhausted: false,
      limit: AI_DAILY_REQUEST_LIMIT,
      remaining: AI_DAILY_REQUEST_LIMIT,
      used: 0,
    });
  });


});
