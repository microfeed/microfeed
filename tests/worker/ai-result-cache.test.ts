import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {cachedAiResult} from "@/server/ai/cache";
import {AiUnavailableError} from "@/server/ai/errors";
import {generateProofreadingProposals} from "@/server/ai/proofread";
import {generateSeoDescription} from "@/server/ai/seo-description";
import {saveAiSettings, type AiConnection} from "@/server/ai/settings";
import {generateAdminSeoDescription} from "@/server/admin/ai-handlers";
import {generateAdminProofreading} from "@/server/admin/proofreading-handlers";
import FeedDb from "@/server/feed/FeedDb";
import {jsonFeedResponse} from "@/server/feed/responses";
import {
  proposalFingerprint,
  type ProofreadingProposal,
} from "@/shared/Proofreading";

const ITEM_A = "cacheitema1";
const ITEM_B = "cacheitemb1";
const HTML = "<p>Their going to the store.</p>";
const EDITED_HTML = "<p>Their going to the market.</p>";
const SEO_INPUT = {
  content: "A short note about keeping a personal website.",
  title: "A note",
};
const DESCRIPTION =
  "A practical look at how small teams plan, publish, and maintain a personal website without extra tools or recurring costs.";
const CONNECTION: AiConnection = {
  apiKey: "ollama-test-key-abcd1234",
  baseUrl: "https://ollama.com",
  consumeRequest: async () => {},
  extraInstructions: "",
  model: "m",
  taskModels: {},
};
const GRAMMAR: ProofreadingProposal = {
  category: "grammar",
  original: "Their going",
  reason: "Use the contraction of “they are”.",
  replacement: "They’re going",
};

beforeEach(async () => {
  await env.FEED_DB.batch([
    env.FEED_DB.prepare("DELETE FROM ai_result_cache"),
    env.FEED_DB.prepare("DELETE FROM ai_settings"),
  ]);
});

function scope(itemId: string) {
  return {database: env.FEED_DB, itemId};
}

/** Fail the test if a request reaches the model. */
function failIfCalled(): typeof fetch {
  return (async () => {
    throw new Error("The cached result should have prevented this request.");
  }) as unknown as typeof fetch;
}

function model(options: {
  description?: string;
  proposals?: unknown[];
} = {}) {
  const requests: any[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push(body);
    const content = body.format === "json"
      ? JSON.stringify({proposals: options.proposals ?? []})
      : options.description ?? DESCRIPTION;
    return Response.json({message: {content}});
  }) as unknown as typeof fetch;
  return {fetcher, requests};
}

describe("AI result cache", () => {
  it("reuses a proofreading result for an unchanged draft without a request", async () => {
    const first = model({proposals: [GRAMMAR]});
    const firstResult = await generateProofreadingProposals(CONNECTION, {
      html: HTML,
    }, {cache: scope(ITEM_A), fetcher: first.fetcher});
    expect(first.requests).toHaveLength(1);

    const cached = await generateProofreadingProposals(CONNECTION, {
      html: HTML,
    }, {cache: scope(ITEM_A), fetcher: failIfCalled()});
    expect(cached).toEqual(firstResult);
  });

  it("reuses a description for unchanged title and content without a request", async () => {
    const first = model();
    const firstResult = await generateSeoDescription(
      CONNECTION,
      SEO_INPUT,
      {cache: scope(ITEM_A), fetcher: first.fetcher},
    );
    expect(first.requests).toHaveLength(1);

    const cached = await generateSeoDescription(
      CONNECTION,
      SEO_INPUT,
      {cache: scope(ITEM_A), fetcher: failIfCalled()},
    );
    expect(cached).toEqual(firstResult);
  });

  it("invalidates only the edited task's entry for that item", async () => {
    const seo = model();
    await generateSeoDescription(CONNECTION, SEO_INPUT, {
      cache: scope(ITEM_A),
      fetcher: seo.fetcher,
    });

    const first = model({proposals: [GRAMMAR]});
    await generateProofreadingProposals(CONNECTION, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher: first.fetcher,
    });

    const second = model({
      proposals: [{...GRAMMAR, replacement: "They are going"}],
    });
    await generateProofreadingProposals(CONNECTION, {html: EDITED_HTML}, {
      cache: scope(ITEM_A),
      fetcher: second.fetcher,
    });
    expect(second.requests).toHaveLength(1);

    const edited = await generateProofreadingProposals(CONNECTION, {
      html: EDITED_HTML,
    }, {cache: scope(ITEM_A), fetcher: failIfCalled()});
    expect(edited.proposals[0]?.replacement).toBe("They are going");

    // The same item's SEO entry still describes the unchanged input.
    const seoAgain = await generateSeoDescription(CONNECTION, SEO_INPUT, {
      cache: scope(ITEM_A),
      fetcher: failIfCalled(),
    });
    expect(seoAgain.description).toBe(DESCRIPTION);
  });

  it("keeps identical text on two items in separate entries", async () => {
    let calls = 0;
    const fetcher = (async (_url: string, init: RequestInit) => {
      calls += 1;
      const body = JSON.parse(String(init.body));
      const proposal = body.format === "json"
        ? {...GRAMMAR, replacement: calls === 1 ? "They’re going" : "They are going"}
        : null;
      return Response.json({
        message: {content: JSON.stringify({proposals: [proposal]})},
      });
    }) as unknown as typeof fetch;

    const first = await generateProofreadingProposals(CONNECTION, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher,
    });
    const second = await generateProofreadingProposals(CONNECTION, {html: HTML}, {
      cache: scope(ITEM_B),
      fetcher,
    });

    expect(calls).toBe(2);
    expect(first.proposals[0]?.replacement).toBe("They’re going");
    expect(second.proposals[0]?.replacement).toBe("They are going");
  });

  it("treats a cleared or corrupted entry as a miss, not an error", async () => {
    const first = model({proposals: [GRAMMAR]});
    await generateProofreadingProposals(CONNECTION, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher: first.fetcher,
    });

    await env.FEED_DB.prepare(
      "DELETE FROM ai_result_cache WHERE item_id = ?",
    ).bind(ITEM_A).run();
    const afterClear = model({proposals: []});
    const cleared = await generateProofreadingProposals(CONNECTION, {
      html: HTML,
    }, {cache: scope(ITEM_A), fetcher: afterClear.fetcher});
    expect(afterClear.requests).toHaveLength(1);
    expect(cleared.proposals).toEqual([]);

    await env.FEED_DB.prepare(
      `UPDATE ai_result_cache SET result = 'not json'
       WHERE task = 'proofreading' AND item_id = ?`,
    ).bind(ITEM_A).run();
    const afterCorruption = model({proposals: [GRAMMAR]});
    const repaired = await generateProofreadingProposals(CONNECTION, {
      html: HTML,
    }, {cache: scope(ITEM_A), fetcher: afterCorruption.fetcher});
    expect(afterCorruption.requests).toHaveLength(1);
    expect(repaired.proposals).toEqual([GRAMMAR]);
  });

  it("reuses the cache through the admin proofreading endpoint", async () => {
    await saveAiSettings(env, {apiKey: CONNECTION.apiKey, model: CONNECTION.model});
    const fetcher = vi.fn(async () => Response.json({
      message: {content: JSON.stringify({proposals: [GRAMMAR]})},
    }));
    vi.stubGlobal("fetch", fetcher);
    try {
      const body = JSON.stringify({html: HTML, itemId: ITEM_A});
      const request = () => new Request(
        "https://feed.example.com/admin/ajax/ai/proofread",
        {body, headers: {"content-type": "application/json"}, method: "POST"},
      );
      expect((await generateAdminProofreading({request: request()} as never)).status)
        .toBe(200);
      expect((await generateAdminProofreading({request: request()} as never)).status)
        .toBe(200);
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reuses the cache through the admin SEO endpoint", async () => {
    await saveAiSettings(env, {apiKey: CONNECTION.apiKey, model: CONNECTION.model});
    const fetcher = vi.fn(async () => Response.json({
      message: {content: DESCRIPTION},
    }));
    vi.stubGlobal("fetch", fetcher);
    try {
      const body = JSON.stringify({
        content: SEO_INPUT.content,
        itemId: ITEM_A,
        title: SEO_INPUT.title,
      });
      const request = () => new Request(
        "https://feed.example.com/admin/ajax/ai/seo-description",
        {body, headers: {"content-type": "application/json"}, method: "POST"},
      );
      expect((await generateAdminSeoDescription({request: request()} as never)).status)
        .toBe(200);
      expect((await generateAdminSeoDescription({request: request()} as never)).status)
        .toBe(200);
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("removes a rejected proposal from a cached result without a request", async () => {
    const first = model({proposals: [GRAMMAR]});
    await generateProofreadingProposals(CONNECTION, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher: first.fetcher,
    });

    const filtered = await generateProofreadingProposals(CONNECTION, {
      html: HTML,
    }, {
      cache: scope(ITEM_A),
      fetcher: failIfCalled(),
      rejected: new Set([proposalFingerprint(GRAMMAR)]),
    });
    expect(filtered.proposals).toEqual([]);
    expect(filtered.discarded).toBe(1);
  });

  it("does not cache a failed model call", async () => {
    const failing = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(generateProofreadingProposals(CONNECTION, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher: failing,
    })).rejects.toBeInstanceOf(AiUnavailableError);

    const retry = model({proposals: [GRAMMAR]});
    const result = await generateProofreadingProposals(CONNECTION, {
      html: HTML,
    }, {cache: scope(ITEM_A), fetcher: retry.fetcher});
    expect(retry.requests).toHaveLength(1);
    expect(result.proposals).toEqual([GRAMMAR]);
  });

  it("keeps distinct paragraph results for the same item", async () => {
    const first = model({proposals: [GRAMMAR]});
    await generateProofreadingProposals(CONNECTION, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher: first.fetcher,
    });

    const otherParagraph = model({proposals: []});
    await generateProofreadingProposals(CONNECTION, {
      html: "<p>A different paragraph.</p>",
    }, {cache: scope(ITEM_A), fetcher: otherParagraph.fetcher});

    const firstAgain = await generateProofreadingProposals(CONNECTION, {
      html: HTML,
    }, {cache: scope(ITEM_A), fetcher: failIfCalled()});
    expect(firstAgain.proposals).toEqual([GRAMMAR]);
  });

  it("invalidates an entry when the model or author preferences change", async () => {
    const first = model({proposals: [GRAMMAR]});
    await generateProofreadingProposals(CONNECTION, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher: first.fetcher,
    });

    const changedInstructions = model({proposals: [GRAMMAR]});
    await generateProofreadingProposals({
      ...CONNECTION,
      extraInstructions: "Prefer a calmer tone.",
    }, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher: changedInstructions.fetcher,
    });
    expect(changedInstructions.requests).toHaveLength(1);

    const changedModel = model({proposals: [GRAMMAR]});
    await generateProofreadingProposals({
      ...CONNECTION,
      taskModels: {proofreading: "different:3b"},
    }, {html: HTML}, {
      cache: scope(ITEM_A),
      fetcher: changedModel.fetcher,
    });
    expect(changedModel.requests).toHaveLength(1);
  });

  it("is not reachable from the public JSON feed", async () => {
    const marker = "private cached description that must never be public";
    const request = new Request("https://feed.example.com/json/");
    const database = new FeedDb(env, request);
    await database.getContent();
    await database.putContent({
      item: {
        id: "cachepublic1",
        pubDateMs: Date.now(),
        status: 1,
        title: "Public item",
      },
      settings: {access: {currentPolicy: "headless"}},
    });
    await cachedAiResult(
      {...scope("cachepublic1"), task: "seoDescription"},
      "private source",
      () => null,
      async () => ({description: marker, length: marker.length}),
    );

    const response = await jsonFeedResponse(request);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain(marker);
  });
});
