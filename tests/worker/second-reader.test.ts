import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {
  dismissAdminSecondReaderQuestion,
  generateAdminSecondReader,
} from "@/server/admin/second-reader-handlers";
import {AiRequestError} from "@/server/ai/errors";
import {generateSecondReaderQuestions} from "@/server/ai/second-reader";
import {getAiTaskState, saveAiSettings} from "@/server/ai/settings";
import {
  listDismissedQuestionFingerprints,
  recordDismissedQuestion,
} from "@/server/second-reader/dismissals";
import {applyQuestionDismissals} from "@/shared/SecondReader";

const KEY = "ollama-test-key-abcd1234";
const ITEM_ID = "secondrd01";
const OTHER_ITEM_ID = "secondrd02";
const HTML = "<p>First paragraph.</p><p>Second paragraph.</p>";
const CONNECTION = {
  apiKey: KEY,
  baseUrl: "https://ollama.com",
  consumeRequest: async () => {},
  extraInstructions: "",
  model: "m",
  taskModels: {},
};
const QUESTION = {
  kind: "undefined-term" as const,
  paragraph: 2,
  question: "What does “it” refer to?",
};

beforeEach(async () => {
  await env.FEED_DB.batch([
    env.FEED_DB.prepare("DELETE FROM ai_settings"),
    env.FEED_DB.prepare(
      "DELETE FROM ai_result_cache WHERE item_id IN (?, ?)",
    ).bind(ITEM_ID, OTHER_ITEM_ID),
    env.FEED_DB.prepare(
      "DELETE FROM second_reader_dismissals WHERE item_id IN (?, ?)",
    ).bind(ITEM_ID, OTHER_ITEM_ID),
  ]);
});

function replies(questions: unknown[]) {
  const requests: {body: any; url: string}[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    requests.push({body: JSON.parse(String(init.body)), url});
    return Response.json({
      message: {content: JSON.stringify({questions})},
    });
  }) as unknown as typeof fetch;
  return {fetcher, requests};
}

function generate(
  html: string,
  options: {
    cache?: {database: D1Database; itemId: string};
    fetcher: typeof fetch;
  },
) {
  return generateSecondReaderQuestions(CONNECTION, {html}, options);
}

/**
 * The composition the admin handler performs: ask, then withhold the questions
 * the author dismissed for this exact draft.
 */
async function read(
  html: string,
  options: {
    cache?: {database: D1Database; itemId: string};
    fetcher: typeof fetch;
    itemId?: string;
  },
) {
  const result = await generate(html, options);
  const dismissed = new Set(
    await listDismissedQuestionFingerprints(
      env.FEED_DB,
      options.itemId ?? ITEM_ID,
      result.draftHash,
    ),
  );
  return {...result, ...applyQuestionDismissals(result.questions, dismissed)};
}

describe("model second reader", () => {
  it("returns questions anchored to a paragraph of the draft", async () => {
    const {fetcher, requests} = replies([QUESTION]);
    const result = await generate(HTML, {fetcher});
    expect(result.questions).toEqual([
      {...QUESTION, excerpt: "Second paragraph."},
    ]);
    expect(result.draftHash).toMatch(/^[0-9a-f]{64}$/u);
    // The result shape itself is the guarantee: no field can hold a rewrite.
    expect(Object.keys(result.questions[0]!).sort()).toEqual([
      "excerpt",
      "kind",
      "paragraph",
      "question",
    ]);
    expect(requests[0]?.url).toBe("https://ollama.com/api/chat");
    expect(requests[0]?.body.format).toBe("json");
    expect(requests[0]?.body.messages.at(-1)?.content)
      .toContain("Paragraph 2: Second paragraph.");
  });

  it("discards anything that could rewrite the draft or point outside it", async () => {
    const {fetcher} = replies([
      QUESTION,
      {...QUESTION, replacement: "A clearer sentence."},
      {...QUESTION, original: "Second paragraph."},
      {...QUESTION, paragraph: 9},
      {...QUESTION, question: "This is a statement."},
      {...QUESTION, kind: "style"},
    ]);
    const result = await generate(HTML, {fetcher});
    expect(result.questions).toHaveLength(1);
    expect(result.discarded).toBe(5);
  });

  it("serves an unchanged draft from cache and re-asks after an edit", async () => {
    const cache = {database: env.FEED_DB, itemId: ITEM_ID};
    const {fetcher, requests} = replies([QUESTION]);
    const first = await generate(HTML, {cache, fetcher});
    const second = await generate(HTML, {cache, fetcher});
    expect(requests).toHaveLength(1);
    expect(second.questions).toEqual(first.questions);

    const edited = await generate(`${HTML}<p>Third paragraph.</p>`, {
      cache,
      fetcher,
    });
    expect(requests).toHaveLength(2);
    expect(edited.draftHash).not.toBe(first.draftHash);
    expect(edited.questions).toEqual(first.questions);
  });

  it("bounds a long draft and reports it", async () => {
    const {fetcher, requests} = replies([]);
    const result = await generate(`<p>${"word ".repeat(3_000)}</p>`, {
      fetcher,
    });
    expect(result.truncated).toBe(true);
    const sent = requests[0]?.body.messages.at(-1)?.content ?? "";
    expect(sent.length).toBeLessThan(13_000);
  });

  it("refuses to read an empty body", async () => {
    const {fetcher} = replies([]);
    await expect(generate("<p> </p>", {fetcher}))
      .rejects.toBeInstanceOf(AiRequestError);
  });
});

describe("dismissed questions", () => {
  it("does not raise a dismissed question again for the same draft", async () => {
    const cache = {database: env.FEED_DB, itemId: ITEM_ID};
    const {fetcher, requests} = replies([QUESTION]);
    const first = await read(HTML, {cache, fetcher});
    expect(first.questions).toHaveLength(1);
    await recordDismissedQuestion(
      env.FEED_DB,
      ITEM_ID,
      first.draftHash,
      first.questions[0]!,
    );

    const second = await read(HTML, {cache, fetcher});
    expect(second.questions).toEqual([]);
    expect(second.suppressed).toBe(1);
    // The cached read was filtered, so re-asking the same draft is free.
    expect(requests).toHaveLength(1);

    // Another item's draft is unaffected by this decision.
    expect(await listDismissedQuestionFingerprints(
      env.FEED_DB,
      OTHER_ITEM_ID,
      first.draftHash,
    )).toEqual([]);
  });

  it("raises the observation again once the draft changes", async () => {
    const cache = {database: env.FEED_DB, itemId: ITEM_ID};
    const {fetcher} = replies([QUESTION]);
    const first = await read(HTML, {cache, fetcher});
    await recordDismissedQuestion(
      env.FEED_DB,
      ITEM_ID,
      first.draftHash,
      first.questions[0]!,
    );

    const edited = await read(`${HTML}<p>Third paragraph.</p>`, {
      cache,
      fetcher,
    });
    expect(edited.questions).toEqual([
      {...QUESTION, excerpt: "Second paragraph."},
    ]);
    expect(edited.suppressed).toBe(0);
  });
});

describe("second reader settings", () => {
  it("reports the task ready once a key and model are saved", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    expect(await getAiTaskState(env, "secondReader")).toEqual({
      enabled: true,
      status: "ready",
      task: "secondReader",
    });
  });

  it("reports a missing connection instead of failing at the moment of use", async () => {
    expect(await getAiTaskState(env, "secondReader")).toMatchObject({
      enabled: true,
      reason: expect.stringMatching(/API key/u),
      status: "unavailable",
    });
  });
});

describe("second reader endpoints", () => {
  function request(body: unknown): Request {
    return new Request("https://feed.example.com/admin/ajax/ai/second-reader", {
      body: JSON.stringify(body),
      headers: {"content-type": "application/json"},
      method: "POST",
    });
  }

  function dismissalRequest(body: unknown): Request {
    return new Request(
      "https://feed.example.com/admin/ajax/ai/second-reader/dismissal",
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
      const response = await generateAdminSecondReader({
        request: request(body),
      } as never);
      expect(response.status).toBe(400);
    }
  });

  it("reports an unavailable task without sending anything", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const response = await generateAdminSecondReader({
        request: request({html: HTML, itemId: ITEM_ID}),
      } as never);
      expect(response.status).toBe(502);
      expect((await response.json() as {error: string}).error)
        .toMatch(/Settings → AI assistant/u);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("refuses a switched-off task without a request", async () => {
    await saveAiSettings(env, {
      apiKey: KEY,
      disabledTasks: ["secondReader"],
      model: "m",
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const response = await generateAdminSecondReader({
        request: request({html: HTML, itemId: ITEM_ID}),
      } as never);
      expect(response.status).toBe(502);
      expect((await response.json() as {error: string}).error)
        .toMatch(/turned off/u);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("serves questions from cache and withholds a dismissed one", async () => {
    await saveAiSettings(env, {apiKey: KEY, model: "m"});
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      (async () => Response.json({
        message: {content: JSON.stringify({questions: [QUESTION]})},
      })) as unknown as typeof fetch,
    );
    try {
      const first = await generateAdminSecondReader({
        request: request({html: HTML, itemId: ITEM_ID}),
      } as never);
      expect(first.status).toBe(200);
      const firstBody = await first.json() as {
        draftHash: string;
        questions: unknown[];
        suppressed: number;
      };
      expect(firstBody.questions).toHaveLength(1);
      expect(firstBody.suppressed).toBe(0);

      const dismissed = await dismissAdminSecondReaderQuestion({
        request: dismissalRequest({
          draftHash: firstBody.draftHash,
          itemId: ITEM_ID,
          question: QUESTION,
        }),
      } as never);
      expect(dismissed.status).toBe(200);

      const second = await generateAdminSecondReader({
        request: request({html: HTML, itemId: ITEM_ID}),
      } as never);
      expect(second.status).toBe(200);
      expect(await second.json()).toMatchObject({
        questions: [],
        suppressed: 1,
      });
      // The unchanged draft reused the cached result instead of re-billing.
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("records one dismissal and rejects an invalid one", async () => {
    const draftHash = "c".repeat(64);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await dismissAdminSecondReaderQuestion({
        request: dismissalRequest({draftHash, itemId: ITEM_ID, question: QUESTION}),
      } as never);
      expect(response.status).toBe(200);
    }
    expect(await listDismissedQuestionFingerprints(
      env.FEED_DB,
      ITEM_ID,
      draftHash,
    )).toHaveLength(1);

    for (const body of [
      {draftHash: "short", itemId: ITEM_ID, question: QUESTION},
      {draftHash, itemId: "", question: QUESTION},
      {draftHash, itemId: ITEM_ID, question: {...QUESTION, replacement: "x"}},
      {draftHash, itemId: ITEM_ID},
      {draftHash, itemId: ITEM_ID, question: QUESTION, extra: true},
    ]) {
      const response = await dismissAdminSecondReaderQuestion({
        request: dismissalRequest(body),
      } as never);
      expect(response.status).toBe(400);
    }
  });
});
