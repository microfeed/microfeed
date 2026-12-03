import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it} from "vitest";

import {
  getAdminHouseStyle,
  recordAdminStyleException,
  updateAdminHouseStyle,
} from "@/server/admin/house-style-handlers";
import {
  getProofreadingSettings,
  saveAiSettings,
} from "@/server/ai/settings";
import {checkApiItem} from "@/server/api/handlers";
import {loadChecklistContext} from "@/server/items/checklist";
import {
  getHouseStyle,
  listStyleExceptions,
  recordStyleException,
  saveHouseStyle,
} from "@/server/style/settings";
import {API_BASE_PATH} from "@/shared/ApiVersion";
import {HOUSE_STYLE_DEFAULTS} from "@/shared/HouseStyle";

const ITEM_ID = "styleitem01";

function settingsRequest(method: "GET" | "PATCH", body?: unknown): Request {
  return new Request("https://feed.example.com/admin/ajax/house-style/settings", {
    ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    headers: {"content-type": "application/json"},
    method,
  });
}

function exceptionRequest(body: unknown): Request {
  return new Request(
    "https://feed.example.com/admin/ajax/house-style/exception",
    {
      body: JSON.stringify(body),
      headers: {"content-type": "application/json"},
      method: "POST",
    },
  );
}

async function readJson(response: Response): Promise<any> {
  return response.json();
}

beforeEach(async () => {
  await env.FEED_DB.batch([
    env.FEED_DB.prepare("DELETE FROM ai_settings"),
    env.FEED_DB.prepare("DELETE FROM house_style"),
    env.FEED_DB.prepare("DELETE FROM style_exceptions"),
  ]);
});

describe("house style settings", () => {
  it("starts with every optional convention unset and curly quotes", async () => {
    expect(await getHouseStyle(env.FEED_DB)).toEqual(HOUSE_STYLE_DEFAULTS);
  });

  it("keeps an omitted convention when a later save changes another one", async () => {
    await saveHouseStyle(env.FEED_DB, {numberStyle: "words"});
    await saveHouseStyle(env.FEED_DB, {dashStyle: "em"});
    expect(await getHouseStyle(env.FEED_DB)).toEqual({
      ...HOUSE_STYLE_DEFAULTS,
      dashStyle: "em",
      numberStyle: "words",
    });
  });

  it("clears a convention explicitly and rejects an unrecognized value", async () => {
    await saveHouseStyle(env.FEED_DB, {serialComma: "always"});
    await saveHouseStyle(env.FEED_DB, {serialComma: null});
    expect((await getHouseStyle(env.FEED_DB)).serialComma).toBeNull();
    await expect(saveHouseStyle(env.FEED_DB, {quoteStyle: "smart"}))
      .rejects.toThrow(/Choose/);
  });

  it("serves and updates the configuration through the admin endpoint", async () => {
    const empty = await getAdminHouseStyle({} as never);
    expect(await readJson(empty)).toEqual(HOUSE_STYLE_DEFAULTS);

    const updated = await updateAdminHouseStyle({
      request: settingsRequest("PATCH", {
        dateFormat: "uk",
        numberStyle: "digits",
      }),
    } as never);
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      dateFormat: "uk",
      numberStyle: "digits",
      quoteStyle: "curly",
    });

    const unknown = await updateAdminHouseStyle({
      request: settingsRequest("PATCH", {tone: "warm"}),
    } as never);
    expect(unknown.status).toBe(400);
  });
});

describe("one spelling variant for proofreading and house style", () => {
  it("falls back to the house-style choice when no AI settings exist", async () => {
    await saveHouseStyle(env.FEED_DB, {spellingVariant: "uk"});
    expect((await getProofreadingSettings(env.FEED_DB)).spellingVariant)
      .toBe("uk");
  });

  it("mirrors a house-style change into an existing AI settings row", async () => {
    await saveAiSettings(env, {spellingVariant: "us"});
    await saveHouseStyle(env.FEED_DB, {spellingVariant: "uk"});
    expect((await getProofreadingSettings(env.FEED_DB)).spellingVariant)
      .toBe("uk");
  });

  it("mirrors a proofreading change into a configured house-style convention", async () => {
    await saveHouseStyle(env.FEED_DB, {spellingVariant: "uk"});
    await saveAiSettings(env, {spellingVariant: "us"});
    expect((await getHouseStyle(env.FEED_DB)).spellingVariant).toBe("us");
  });

  it("does not switch on a convention the author has not chosen", async () => {
    await saveAiSettings(env, {spellingVariant: "uk"});
    expect((await getHouseStyle(env.FEED_DB)).spellingVariant).toBeNull();
  });
});

describe("style exceptions", () => {
  it("records an exact occurrence for one item without duplicating it", async () => {
    const exception = {
      context: "before\u0000after",
      field: "description" as const,
      original: "It's",
      rule: "quote-style" as const,
    };
    await recordStyleException(env.FEED_DB, ITEM_ID, exception);
    await recordStyleException(env.FEED_DB, ITEM_ID, exception);
    await recordStyleException(env.FEED_DB, "otheritem01", exception);
    expect(await listStyleExceptions(env.FEED_DB, ITEM_ID)).toEqual([
      exception,
    ]);
  });

  it("rejects an unknown rule through the endpoint", async () => {
    const response = await recordAdminStyleException({
      request: exceptionRequest({
        context: "context",
        field: "description",
        itemId: ITEM_ID,
        original: "word",
        rule: "repeated-words",
      }),
    } as never);
    expect(response.status).toBe(400);
    expect(await listStyleExceptions(env.FEED_DB, ITEM_ID)).toEqual([]);
  });
});

describe("house style in the checklist context", () => {
  it("carries the saved conventions and this item's exceptions", async () => {
    await saveHouseStyle(env.FEED_DB, {numberStyle: "words"});
    await recordStyleException(env.FEED_DB, ITEM_ID, {
      context: "context",
      field: "description",
      original: "3",
      rule: "number-style",
    });
    const context = await loadChecklistContext(env.FEED_DB, {itemId: ITEM_ID});
    expect(context.style).toMatchObject({numberStyle: "words"});
    expect(context.styleExceptions).toEqual([{
      context: "context",
      field: "description",
      original: "3",
      rule: "number-style",
    }]);
  });
});

describe("house style through the public checklist endpoint", () => {
  async function check(body: unknown) {
    const response = await checkApiItem({
      request: new Request(
        `https://feed.example.com${API_BASE_PATH}items/checklist/`,
        {
          body: JSON.stringify(body),
          headers: {"content-type": "application/json"},
          method: "POST",
        },
      ),
    } as never);
    return {body: await readJson(response), response};
  }

  const payload = {
    _microfeed: {seo: {description: "An explicit search description."}},
    content_html: "<p>I have 3 cats.</p>",
    date_published_ms: Date.now() - 1000,
    title: "A style check",
  };

  it("adds a style finding only when its convention is configured", async () => {
    const before = await check(payload);
    expect(before.body.findings).not.toContainEqual(
      expect.objectContaining({rule: "number-style"}),
    );

    await saveHouseStyle(env.FEED_DB, {numberStyle: "words"});
    const after = await check(payload);
    const finding = after.body.findings.find(
      (entry: {rule: string}) => entry.rule === "number-style",
    );
    expect(finding).toMatchObject({
      convention: "numberStyle",
      fix: {original: "3", replacement: "three"},
      severity: "warn",
    });
  });

  it("honours a stored exception for the same item and occurrence", async () => {
    await saveHouseStyle(env.FEED_DB, {numberStyle: "words"});
    const first = await check({id: ITEM_ID, ...payload});
    const finding = first.body.findings.find(
      (entry: {rule: string}) => entry.rule === "number-style",
    );
    expect(finding?.exceptionKey).toBeDefined();
    await recordStyleException(env.FEED_DB, ITEM_ID, {
      ...finding.exceptionKey,
      field: finding.field,
      rule: "number-style",
    });
    const second = await check({id: ITEM_ID, ...payload});
    expect(second.body.findings).not.toContainEqual(
      expect.objectContaining({rule: "number-style"}),
    );
  });
});
