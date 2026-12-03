import {describe, expect, it, vi} from "vitest";

import {chat, chatJson, type AiTransport} from "@/server/ai/client";
import {AiUnavailableError} from "@/server/ai/errors";

const KEY = "ollama-test-key-abcd1234";
const DRAFT = "The unfinished sentence that must never be echoed.";

const transport: AiTransport = {
  apiKey: KEY,
  baseUrl: "https://ollama.com",
  consumeRequest: async () => {},
};

const messages = [
  {content: "You help.", role: "system" as const},
  {content: DRAFT, role: "user" as const},
];

function responding(response: Response) {
  const requests: {body: any; headers: Headers; init: RequestInit; url: string}[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    requests.push({
      body: JSON.parse(String(init.body)),
      headers: new Headers(init.headers),
      init,
      url,
    });
    return response;
  }) as unknown as typeof fetch;
  return {fetcher, requests};
}

function failing(error: unknown) {
  const fetcher = (async () => {
    throw error;
  }) as unknown as typeof fetch;
  return fetcher;
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AiUnavailableError);
  return error as Error;
}

function namedError(message: string, name: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe("AI client request", () => {
  it("sends a bearer-authenticated, non-streaming chat request", async () => {
    const {fetcher, requests} = responding(Response.json({message: {content: "done"}}));
    await expect(chat(transport, {messages, model: "m", temperature: 0.4}, fetcher))
      .resolves.toBe("done");
    expect(requests[0]).toMatchObject({url: "https://ollama.com/api/chat"});
    expect(requests[0]!.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(requests[0]!.body).toMatchObject({
      messages,
      model: "m",
      options: {temperature: 0.4},
      stream: false,
    });
    expect(requests[0]!.body).not.toHaveProperty("format");
    expect(requests[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns a parsed JSON answer when JSON mode is requested", async () => {
    const {fetcher, requests} = responding(
      Response.json({message: {content: '{"suggestions":[]}'}}),
    );
    await expect(chatJson(transport, {messages, model: "m"}, fetcher))
      .resolves.toEqual({suggestions: []});
    expect(requests[0]!.body).toMatchObject({format: "json", messages, stream: false});
  });

  it("rejects a JSON-mode answer that is not valid JSON", async () => {
    const {fetcher} = responding(Response.json({message: {content: "not json"}}));
    const error = await rejection(chatJson(transport, {messages, model: "m"}, fetcher));
    expect(error.message).toMatch(/not valid JSON/u);
    expect(error.message).not.toContain("not json");
  });

  it("rejects a JSON-mode answer that is not an object", async () => {
    for (const content of ["[]", "5", "null"]) {
      const {fetcher} = responding(Response.json({message: {content}}));
      const error = await rejection(chatJson(transport, {messages, model: "m"}, fetcher));
      expect(error.message).toMatch(/did not return a JSON object/u);
    }
  });
});

describe("AI client failure mapping", () => {
  it("refuses a redirect so the key never follows one", async () => {
    const {fetcher, requests} = responding(new Response(null, {
      headers: {location: "https://evil.example"},
      status: 302,
    }));
    expect((await rejection(chat(transport, {messages, model: "m"}, fetcher))).message)
      .toMatch(/redirected the request/u);
    expect(requests[0]!.init.redirect).toBe("manual");
    expect(requests).toHaveLength(1);
  });

  it("refuses an opaque redirect without following it", async () => {
    const response = {
      ok: false,
      status: 0,
      type: "opaqueredirect",
    } as unknown as Response;
    const {fetcher, requests} = responding(response);
    expect((await rejection(chat(transport, {messages, model: "m"}, fetcher))).message)
      .toMatch(/redirected the request/u);
    expect(requests).toHaveLength(1);
  });

  it("reports a rejected key", async () => {
    for (const status of [401, 403]) {
      const {fetcher} = responding(new Response("no", {status}));
      expect((await rejection(chat(transport, {messages, model: "m"}, fetcher))).message)
        .toMatch(/rejected the API key/u);
    }
  });

  it("reports an unknown model", async () => {
    const {fetcher} = responding(new Response("no", {status: 404}));
    expect((await rejection(chat(transport, {messages, model: "m"}, fetcher))).message)
      .toMatch(/does not know that model/u);
  });

  it("reports rate limiting", async () => {
    const {fetcher} = responding(new Response("no", {status: 429}));
    expect((await rejection(chat(transport, {messages, model: "m"}, fetcher))).message)
      .toMatch(/rate limiting/u);
  });

  it("reports any other service error with the status", async () => {
    const {fetcher} = responding(new Response("no", {status: 500}));
    expect((await rejection(chat(transport, {messages, model: "m"}, fetcher))).message)
      .toMatch(/returned an error \(500\)/u);
  });

  it("reports a timeout distinctly", async () => {
    const error = await rejection(chat(
      transport,
      {messages, model: "m"},
      failing(namedError("The operation was aborted due to timeout", "TimeoutError")),
    ));
    expect(error.message).toMatch(/Could not reach ollama\.com.*no answer within 25 seconds/u);
    expect(error.message).toMatch(/Check the address/u);
  });

  it("reports an aborted request as a timeout", async () => {
    const error = await rejection(chat(
      transport,
      {messages, model: "m"},
      failing(namedError("The operation was aborted", "AbortError")),
    ));
    expect(error.message).toMatch(/no answer within 25 seconds/u);
  });

  it("reports a timeout while the answer body is arriving", async () => {
    const response = {
      ok: true,
      status: 200,
      text: async () => {
        throw namedError("The operation was aborted due to timeout", "TimeoutError");
      },
    } as unknown as Response;
    const error = await rejection(chat(transport, {messages, model: "m"}, responding(response).fetcher));
    expect(error.message).toMatch(/Could not reach ollama\.com.*no answer within 25 seconds/u);
  });

  it("reports a dropped connection while the answer body is arriving", async () => {
    const response = {
      ok: true,
      status: 200,
      text: async () => {
        throw new TypeError("socket hang up");
      },
    } as unknown as Response;
    const error = await rejection(chat(transport, {messages, model: "m"}, responding(response).fetcher));
    expect(error.message).toMatch(/stopped answering.*socket hang up/u);
  });

  it("reports a body that is not JSON as an empty answer", async () => {
    const {fetcher} = responding(new Response("not json"));
    expect((await rejection(chat(transport, {messages, model: "m"}, fetcher))).message)
      .toMatch(/empty answer/u);
  });

  it("reports an unreachable host distinctly and names it", async () => {
    const error = await rejection(chat(
      transport,
      {messages, model: "m"},
      failing(new TypeError("fetch failed")),
    ));
    expect(error.message).toMatch(/Could not reach ollama\.com.*fetch failed/u);
    expect(error.message).toMatch(/Check the address/u);
  });

  it("reports an empty answer", async () => {
    const {fetcher} = responding(Response.json({message: {content: "   "}}));
    expect((await rejection(chat(transport, {messages, model: "m"}, fetcher))).message)
      .toMatch(/empty answer/u);
  });
});

describe("AI client secrets", () => {
  it("keeps the key and the draft out of every failure message and log", async () => {
    const logged: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(" "));
    });
    try {
      const failures: (() => Promise<unknown>)[] = [
        () => chat(transport, {messages, model: "m"}, failing(new TypeError("fetch failed"))),
        () => chat(transport, {messages, model: "m"}, failing(namedError("timeout", "TimeoutError"))),
        () => chat(transport, {messages, model: "m"}, responding(new Response("no", {status: 401})).fetcher),
        () => chat(transport, {messages, model: "m"}, responding(new Response("no", {status: 500})).fetcher),
      ];
      for (const failure of failures) {
        const error = await rejection(failure());
        expect(error.message).not.toContain(KEY);
        expect(error.message).not.toContain(DRAFT);
      }
    } finally {
      spy.mockRestore();
    }
    expect(logged.join(" ")).not.toContain(KEY);
    expect(logged.join(" ")).not.toContain(DRAFT);
  });
});
