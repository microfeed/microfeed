import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it} from "vitest";

import {AiRequestError} from "@/server/ai/errors";
import {generateProofreadingProposals} from "@/server/ai/proofread";
import {
  getAiSettingsView,
  getProofreadingSettings,
  saveAiSettings,
} from "@/server/ai/settings";
import {
  generateAdminProofreading,
  recordAdminProofreadingRejection,
} from "@/server/admin/proofreading-handlers";
import {updateAdminAiSettings} from "@/server/admin/ai-handlers";
import {
  listRejectionFingerprints,
  recordRejection,
} from "@/server/proofreading/rejections";
import {
  proposalFingerprint,
  type ProofreadingProposal,
} from "@/shared/Proofreading";

const KEY = "ollama-test-key-abcd1234";
const ITEM_ID = "proofitem01";
const OTHER_ITEM_ID = "proofitem02";
const CONNECTION = {
  apiKey: KEY,
  baseUrl: "https://ollama.com",
  consumeRequest: async () => {},
  extraInstructions: "",
  model: "m",
  taskModels: {},
};

beforeEach(async () => {
  await env.FEED_DB.batch([
    env.FEED_DB.prepare("DELETE FROM ai_settings"),
    env.FEED_DB.prepare("DELETE FROM spelling_dictionary"),
    env.FEED_DB.prepare(
      "DELETE FROM proofreading_rejections WHERE item_id IN (?, ?)",
    ).bind(ITEM_ID, OTHER_ITEM_ID),
  ]);
});

function replies(proposals: unknown[]) {
  const requests: {body: any; url: string}[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    requests.push({body: JSON.parse(String(init.body)), url});
    return Response.json({
      message: {content: JSON.stringify({proposals})},
    });
  }) as unknown as typeof fetch;
  return {fetcher, requests};
}

const grammarProposal: ProofreadingProposal = {
  category: "grammar",
  original: "Their going",
  reason: "Use the contraction of “they are”.",
  replacement: "They’re going",
};

describe("proofreading settings", () => {
  it("round-trips the spelling variant and the personal dictionary", async () => {
    const view = await saveAiSettings(env, {
      personalWords: ["Microfeed", "kiran", "microfeed", "  Brahma  "],
      spellingVariant: "uk",
    });
    expect(view.spellingVariant).toBe("uk");
    // The view is alphabetical so the settings page list stays stable.
    expect(view.personalWords).toEqual(["Brahma", "kiran", "Microfeed"]);
    const stored = await getProofreadingSettings(env.FEED_DB);
    expect(stored).toEqual({
      personalWords: ["Brahma", "kiran", "Microfeed"],
      spellingVariant: "uk",
    });
    expect((await getAiSettingsView(env)).personalWords).toEqual(stored.personalWords);
  });

  it("rejects an unknown variant and a multi-word dictionary entry", async () => {
    await expect(saveAiSettings(env, {spellingVariant: "au"}))
      .rejects.toBeInstanceOf(AiRequestError);
    await expect(saveAiSettings(env, {personalWords: ["two words"]}))
      .rejects.toBeInstanceOf(AiRequestError);
    await expect(saveAiSettings(env, {personalWords: ["word!"]}))
      .rejects.toBeInstanceOf(AiRequestError);
  });

  it("keeps the key and model while changing proofreading settings", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "keep:1b"});
    await saveAiSettings(env, {spellingVariant: "uk", personalWords: ["Note"]});
    expect(await getAiSettingsView(env)).toMatchObject({
      apiKeyConfigured: true,
      model: "keep:1b",
      spellingVariant: "uk",
    });
  });
});

describe("rejected suggestions", () => {
  it("stores one rejection per item and returns it as a fingerprint", async () => {
    await recordRejection(env.FEED_DB, ITEM_ID, grammarProposal);
    await recordRejection(env.FEED_DB, ITEM_ID, grammarProposal);
    expect(await listRejectionFingerprints(env.FEED_DB, ITEM_ID))
      .toEqual([proposalFingerprint(grammarProposal)]);
    expect(await listRejectionFingerprints(env.FEED_DB, OTHER_ITEM_ID))
      .toEqual([]);
  });
});

describe("model proofreading", () => {
  it("sends the item text and returns only validated proposals", async () => {
    const {fetcher, requests} = replies([grammarProposal]);
    const result = await generateProofreadingProposals(CONNECTION, {
      html: "<p>Their going to the store.</p>",
    }, {fetcher});
    expect(result.proposals).toEqual([grammarProposal]);
    expect(requests[0]?.url).toBe("https://ollama.com/api/chat");
    expect(requests[0]?.body.stream).toBe(false);
    const sent = requests[0]?.body.messages.at(-1)?.content ?? "";
    expect(sent).toContain("Their going");
  });

  it("never sends code, links, URLs, or quoted material to the model", async () => {
    const {fetcher, requests} = replies([]);
    await generateProofreadingProposals(CONNECTION, {
      html: [
        "<p>Their going to <code>theirCode</code> and <a href=\"https://their.example\">their link</a>.</p>",
        "<p>“their quoted words” and https://their.example/path.</p>",
      ].join(""),
    }, {fetcher});
    const sent = requests[0]?.body.messages.at(-1)?.content ?? "";
    expect(sent).toContain("Their going");
    for (const hidden of [
      "theirCode",
      "their link",
      "their quoted words",
      "https://their.example",
    ]) {
      expect(sent).not.toContain(hidden);
    }
  });

  it("discards an absent, excluded, misspelled, or over-large proposal", async () => {
    const {fetcher} = replies([
      grammarProposal,
      {...grammarProposal, original: "not in the source"},
      {
        category: "spelling",
        original: "store",
        replacement: "a completely different phrase",
        reason: "Spelling.",
      },
      {
        category: "typo",
        original: "Their",
        replacement: "A completely different clause",
        reason: "Typo.",
      },
    ]);
    const result = await generateProofreadingProposals(CONNECTION, {
      html: "<p>Their going to the store.</p>",
    }, {fetcher});
    expect(result.proposals).toEqual([grammarProposal]);
    expect(result.discarded).toBe(3);
  });

  it("accepts a within-threshold typo and rejects an over-distance one", async () => {
    const accepted = replies([{
      category: "typo",
      original: "teh",
      replacement: "the",
      reason: "Transposed letters.",
    }]);
    const acceptedResult = await generateProofreadingProposals(CONNECTION, {
      html: "<p>teh cat</p>",
    }, {fetcher: accepted.fetcher});
    expect(acceptedResult.proposals).toHaveLength(1);

    const rejected = replies([{
      category: "typo",
      original: "teh",
      replacement: "a different clause entirely",
      reason: "Typo.",
    }]);
    const rejectedResult = await generateProofreadingProposals(CONNECTION, {
      html: "<p>teh cat</p>",
    }, {fetcher: rejected.fetcher});
    expect(rejectedResult.proposals).toEqual([]);
    expect(rejectedResult.discarded).toBe(1);
  });

  it("bounds a long draft and reports that it was truncated", async () => {
    const {fetcher, requests} = replies([]);
    const result = await generateProofreadingProposals(CONNECTION, {
      html: `<p>${"word ".repeat(3_000)}</p>`,
    }, {fetcher});
    expect(result.truncated).toBe(true);
    const sent = requests[0]?.body.messages.at(-1)?.content ?? "";
    expect(sent.length).toBeLessThan(13_000);
  });

  it("discards a duplicated original and one that only exists in a quotation", async () => {
    const duplicated = replies([{
      ...grammarProposal,
      original: "the store",
      replacement: "a shop",
    }]);
    const duplicateResult = await generateProofreadingProposals(CONNECTION, {
      html: "<p>the store and the store</p>",
    }, {fetcher: duplicated.fetcher});
    expect(duplicateResult.proposals).toEqual([]);
    expect(duplicateResult.discarded).toBe(1);

    const quoted = replies([{
      ...grammarProposal,
      original: "the store",
      replacement: "a shop",
    }]);
    const quotedResult = await generateProofreadingProposals(CONNECTION, {
      html: "<p>Plain text.</p><p>“the store”</p>",
    }, {fetcher: quoted.fetcher});
    expect(quotedResult.proposals).toEqual([]);
    expect(quotedResult.discarded).toBe(1);
  });

  it("withholds a proposal the author already rejected for this item", async () => {
    await recordRejection(env.FEED_DB, ITEM_ID, grammarProposal);
    const rejected = new Set(
      await listRejectionFingerprints(env.FEED_DB, ITEM_ID),
    );
    const {fetcher} = replies([grammarProposal]);
    const result = await generateProofreadingProposals(CONNECTION, {
      html: "<p>Their going to the store.</p>",
    }, {fetcher, rejected});
    expect(result.proposals).toEqual([]);
    expect(result.discarded).toBe(1);
  });

  it("refuses to send an empty body", async () => {
    const {fetcher} = replies([]);
    await expect(generateProofreadingProposals(CONNECTION, {
      html: "<p> </p>",
    }, {fetcher})).rejects.toBeInstanceOf(AiRequestError);
  });
});

describe("proofreading settings endpoint", () => {
  function settingsRequest(body: unknown): Request {
    return new Request("https://feed.example.com/admin/ajax/ai/settings", {
      body: JSON.stringify(body),
      headers: {"content-type": "application/json"},
      method: "PATCH",
    });
  }

  it("round-trips the variant and personal words through the admin endpoint", async () => {
    const response = await updateAdminAiSettings({
      request: settingsRequest({
        personalWords: ["Microfeed", "microfeed", "Kiran"],
        spellingVariant: "uk",
      }),
    } as never);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      personalWords: ["Kiran", "Microfeed"],
      spellingVariant: "uk",
    });
  });

  it("rejects an invalid personal word list and an unknown setting", async () => {
    for (const body of [
      {personalWords: "microfeed"},
      {personalWords: ["two words"]},
      {spellingVariant: "au"},
      {unknownSetting: true},
    ]) {
      const response = await updateAdminAiSettings({
        request: settingsRequest(body),
      } as never);
      expect(response.status).toBe(400);
    }
  });
});

describe("proofreading endpoints", () => {
  function proofreadRequest(body: unknown): Request {
    return new Request("https://feed.example.com/admin/ajax/ai/proofread", {
      body: JSON.stringify(body),
      headers: {"content-type": "application/json"},
      method: "POST",
    });
  }

  function rejectionRequest(body: unknown): Request {
    return new Request(
      "https://feed.example.com/admin/ajax/ai/proofreading/rejection",
      {
        body: JSON.stringify(body),
        headers: {"content-type": "application/json"},
        method: "POST",
      },
    );
  }

  it("rejects an invalid body before reading settings", async () => {
    for (const body of [
      null,
      {},
      {html: "", itemId: ITEM_ID},
      {html: "<p>x</p>", itemId: ""},
      {html: "<p>x</p>", itemId: ITEM_ID, extra: true},
    ]) {
      const response = await generateAdminProofreading({
        request: proofreadRequest(body),
      } as never);
      expect(response.status).toBe(400);
    }
  });

  it("reports a missing key as a bad gateway with an actionable message", async () => {
    const response = await generateAdminProofreading({
      request: proofreadRequest({html: "<p>Their going.</p>", itemId: ITEM_ID}),
    } as never);
    expect(response.status).toBe(502);
    expect((await response.json() as {error: string}).error)
      .toMatch(/Settings → AI assistant/u);
  });

  it("records a rejection and refuses an unknown proposal shape", async () => {
    const invalid = await recordAdminProofreadingRejection({
      request: rejectionRequest({
        itemId: ITEM_ID,
        proposal: {...grammarProposal, category: "style"},
      }),
    } as never);
    expect(invalid.status).toBe(400);

    const valid = await recordAdminProofreadingRejection({
      request: rejectionRequest({itemId: ITEM_ID, proposal: grammarProposal}),
    } as never);
    expect(valid.status).toBe(200);
    expect(await listRejectionFingerprints(env.FEED_DB, ITEM_ID))
      .toEqual([proposalFingerprint(grammarProposal)]);
  });
});
