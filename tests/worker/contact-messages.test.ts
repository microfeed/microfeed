import {env} from "cloudflare:workers";
import {afterAll, beforeAll, beforeEach, describe, expect, it} from "vitest";

import {
  ContactRateLimitError,
  ContactValidationError,
  ContactRequestError,
  createContactMessage,
  deleteContactMessage,
  getContactMessageById,
  listContactMessages,
  markContactMessageRead,
} from "@/server/contact/service";
import {submitContactForm} from "@/server/contact/submission";
import {
  handlePublicPageRequest,
  type PublicPageRequestResult,
} from "@/server/pages/public";
import ThemeStore from "@/server/themes/ThemeStore";
import {
  deleteAdminContactMessage,
  listAdminContactMessages,
  markAdminContactMessageRead,
} from "@/server/admin/contact-handlers";
import {POST as submitContact} from "@/pages/contact/submit";
import {
  CONTACT_FORM_ERROR_SUMMARY,
  CONTACT_HONEYPOT_FIELD,
  CONTACT_MESSAGE_STATUSES,
  CONTACT_RATE_LIMIT_MAX_SUBMISSIONS,
  CONTACT_RATE_LIMIT_SUMMARY,
  CONTACT_RATE_LIMIT_WINDOW_MINUTES,
  CONTACT_REJECTED_SUMMARY,
} from "@/shared/ContactMessage";
import type {
  ThemeBundleV1,
  ThemeManifestV1,
} from "@/shared/themes/ThemeContract";
import type {APIContext, APIRoute} from "astro";

const ORIGIN = "https://feed.example.com";

async function apiContext(
  handler: APIRoute,
  request: Request,
  params: Record<string, string> = {},
): Promise<Response> {
  return await handler({
    locals: {},
    params,
    request,
    url: new URL(request.url),
  } as unknown as APIContext);
}

function formRequest(
  pathname: string,
  fields: Record<string, string>,
  headers: Record<string, string> = {},
): Request {
  const body = new URLSearchParams(fields).toString();
  return new Request(`${ORIGIN}${pathname}`, {
    body,
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      referer: `${ORIGIN}/contact/`,
      ...headers,
    },
    method: "POST",
  });
}

function jsonRequest(
  pathname: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`${ORIGIN}${pathname}`, {
    body: JSON.stringify(body),
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      ...headers,
    },
    method: "POST",
  });
}

beforeEach(async () => {
  await env.FEED_DB.prepare("DELETE FROM contact_messages").run();
});

describe("contact message service", () => {
  it("creates a public submission and lists it newest first", async () => {
    const created = await createContactMessage(env.FEED_DB, {
      email: "Reader@Example.com",
      message: "  Hello, I enjoyed your latest post.  ",
      name: "  A Reader  ",
    });
    expect(created.name).toBe("A Reader");
    expect(created.email).toBe("reader@example.com");
    expect(created.message).toBe("Hello, I enjoyed your latest post.");
    expect(created.status).toBe(CONTACT_MESSAGE_STATUSES.NEW);
    expect(created.id).toBeTruthy();

    const listed = await listContactMessages(env.FEED_DB);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      email: "reader@example.com",
      name: "A Reader",
      status: CONTACT_MESSAGE_STATUSES.NEW,
    });
  });

  it("rejects invalid submissions", async () => {
    await expect(createContactMessage(env.FEED_DB, {
      email: "reader@example.com",
      message: "Hello",
      name: "",
    })).rejects.toBeInstanceOf(ContactRequestError);

    await expect(createContactMessage(env.FEED_DB, {
      email: "not-an-email",
      message: "Hello",
      name: "A Reader",
    })).rejects.toBeInstanceOf(ContactRequestError);

    await expect(createContactMessage(env.FEED_DB, {
      email: "reader@example.com",
      message: "",
      name: "A Reader",
    })).rejects.toBeInstanceOf(ContactRequestError);
  });

  it("reports every invalid field with the values that were submitted", async () => {
    const error = await createContactMessage(env.FEED_DB, {
      email: "not-an-email",
      message: "",
      name: "",
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ContactValidationError);
    const validation = error as ContactValidationError;
    expect(validation.errors).toEqual({
      email: "Enter a valid email address.",
      message: "A message is required.",
      name: "A name is required.",
    });
    expect(validation.values).toEqual({
      email: "not-an-email",
      message: "",
      name: "",
    });
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("explains over-long fields instead of silently truncating them", async () => {
    const error = await createContactMessage(env.FEED_DB, {
      email: "reader@example.com",
      message: "x".repeat(5001),
      name: "N".repeat(101),
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ContactValidationError);
    const validation = error as ContactValidationError;
    expect(validation.errors).toEqual({
      message: "Messages are limited to 5000 characters.",
      name: "Names are limited to 100 characters.",
    });
    expect(validation.values.name).toHaveLength(101);
    expect(validation.values.message).toHaveLength(5001);
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("marks a message read and deletes it", async () => {
    const created = await createContactMessage(env.FEED_DB, {
      email: "reader@example.com",
      message: "Hello",
      name: "A Reader",
    });

    const read = await markContactMessageRead(env.FEED_DB, created.id);
    expect(read?.status).toBe(CONTACT_MESSAGE_STATUSES.READ);

    const stored = await getContactMessageById(env.FEED_DB, created.id);
    expect(stored?.status).toBe(CONTACT_MESSAGE_STATUSES.READ);

    expect(await deleteContactMessage(env.FEED_DB, created.id)).toBe(true);
    expect(await getContactMessageById(env.FEED_DB, created.id)).toBeNull();
    expect(await deleteContactMessage(env.FEED_DB, created.id)).toBe(false);
  });
});

describe("contact submission contract", () => {
  it("stores one message and redirects with sent=1 for a valid form", async () => {
    const result = await submitContactForm(
      env,
      formRequest("/contact/", {
        email: "reader@example.com",
        message: "Hello from the form.",
        name: "Form Reader",
      }),
    );
    expect(result.kind).toBe("response");
    if (result.kind !== "response") throw new Error("expected a response");
    expect(result.response.status).toBe(303);
    expect(result.response.headers.get("location"))
      .toBe(`${ORIGIN}/contact/?sent=1`);

    const listed = await listContactMessages(env.FEED_DB);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      email: "reader@example.com",
      message: "Hello from the form.",
      name: "Form Reader",
    });
  });

  it("returns the error state and the submitted values for an invalid form", async () => {
    const result = await submitContactForm(
      env,
      formRequest("/contact/", {
        email: "not-an-email",
        message: "Hello",
        name: "Form Reader",
      }),
    );
    expect(result).toEqual({
      form: {
        errors: {email: "Enter a valid email address."},
        values: {
          email: "not-an-email",
          message: "Hello",
          name: "Form Reader",
        },
      },
      kind: "invalid",
    });
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("keeps JSON clients on the JSON contract", async () => {
    const stored = await submitContactForm(
      env,
      jsonRequest("/contact/", {
        email: "reader@example.com",
        message: "Hello via JSON.",
        name: "JSON Reader",
      }),
    );
    expect(stored.kind).toBe("response");
    if (stored.kind !== "response") throw new Error("expected a response");
    expect(stored.response.status).toBe(200);
    expect(await stored.response.json()).toEqual({ok: true});
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(1);

    const rejected = await submitContactForm(
      env,
      jsonRequest("/contact/", {
        email: "reader@example.com",
        message: "",
        name: "JSON Reader",
      }),
    );
    expect(rejected.kind).toBe("response");
    if (rejected.kind !== "response") throw new Error("expected a response");
    expect(rejected.response.status).toBe(400);
    expect(await rejected.response.json()).toEqual({
      error: "A message is required.",
    });
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(1);
  });
});

describe("contact spam rejection", () => {
  it("discards a filled honeypot instead of storing or confirming it", async () => {
    const result = await submitContactForm(
      env,
      formRequest("/contact/", {
        [CONTACT_HONEYPOT_FIELD]: "https://spam.example",
        email: "bot@example.com",
        message: "Buy things",
        name: "Bot",
      }),
    );
    expect(result).toEqual({
      form: {
        errors: {},
        summary: CONTACT_REJECTED_SUMMARY,
        values: {
          email: "bot@example.com",
          message: "Buy things",
          name: "Bot",
        },
      },
      kind: "invalid",
    });
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("never reports success to a JSON client that fills the honeypot", async () => {
    const rejected = await submitContactForm(
      env,
      jsonRequest("/contact/", {
        [CONTACT_HONEYPOT_FIELD]: "https://spam.example",
        email: "bot@example.com",
        message: "Buy things",
        name: "Bot",
      }),
    );
    expect(rejected.kind).toBe("response");
    if (rejected.kind !== "response") throw new Error("expected a response");
    expect(rejected.response.status).toBe(400);
    expect(await rejected.response.json()).toEqual({
      error: CONTACT_REJECTED_SUMMARY,
    });
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("returns the announced error state on the contact Page for a filled honeypot", async () => {
    const result = await handlePublicPageRequest(
      env,
      formRequest("/contact/", {
        [CONTACT_HONEYPOT_FIELD]: "https://spam.example",
        email: "bot@example.com",
        message: "Buy things",
        name: "Bot",
      }),
      "contact",
    );
    expect(result.kind).toBe("page");
    if (result.kind !== "page") throw new Error("expected the contact Page");
    expect(result.status).toBe(400);
    expect(result.layout.bodyHtml).toContain('role="alert"');
    expect(result.layout.bodyHtml).toContain(CONTACT_REJECTED_SUMMARY);
    expect(result.layout.bodyHtml).not.toContain("Thanks! Your message has been sent.");
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("stores a submission that leaves the honeypot empty", async () => {
    const result = await submitContactForm(
      env,
      formRequest("/contact/", {
        [CONTACT_HONEYPOT_FIELD]: "",
        email: "reader@example.com",
        message: "Hello from a person.",
        name: "A Reader",
      }),
    );
    expect(result.kind).toBe("response");
    if (result.kind !== "response") throw new Error("expected a response");
    expect(result.response.status).toBe(303);
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(1);
  });
});

describe("contact burst rejection", () => {
  const ADDRESS = "203.0.113.42";
  const OTHER_ADDRESS = "203.0.113.99";

  function message(): Record<string, string> {
    return {
      email: "reader@example.com",
      message: "Hello from the form.",
      name: "Form Reader",
    };
  }

  async function exhaustBudget(address = ADDRESS): Promise<void> {
    for (let sent = 0; sent < CONTACT_RATE_LIMIT_MAX_SUBMISSIONS; sent += 1) {
      const accepted = await submitContactForm(
        env,
        formRequest("/contact/", message(), {"cf-connecting-ip": address}),
      );
      expect(accepted.kind).toBe("response");
      if (accepted.kind !== "response") throw new Error("expected a response");
      expect(accepted.response.status).toBe(303);
    }
  }

  it("records a non-reversible marker instead of the client address", async () => {
    await submitContactForm(
      env,
      formRequest("/contact/", message(), {"cf-connecting-ip": ADDRESS}),
    );

    const row = await env.FEED_DB.prepare(
      "SELECT * FROM contact_messages",
    ).first<Record<string, unknown>>();
    expect(row?.client_marker).toMatch(/^[a-f0-9]{32}$/u);
    expect(JSON.stringify(row)).not.toContain(ADDRESS);

    const [listed] = await listContactMessages(env.FEED_DB);
    expect(listed).not.toHaveProperty("client_marker");
    expect(JSON.stringify(listed)).not.toContain(ADDRESS);
  });

  it("records one marker per client, not one per submission", async () => {
    for (const address of [ADDRESS, ADDRESS, OTHER_ADDRESS]) {
      await submitContactForm(
        env,
        formRequest("/contact/", message(), {"cf-connecting-ip": address}),
      );
    }

    const result = await env.FEED_DB.prepare(`
      SELECT client_marker, COUNT(*) AS submissions
      FROM contact_messages
      GROUP BY client_marker
      ORDER BY submissions DESC
    `).all<{client_marker: string; submissions: number}>();
    expect(result.results).toHaveLength(2);
    expect(result.results[0]).toMatchObject({submissions: 2});
    expect(result.results[1]).toMatchObject({submissions: 1});
    expect(result.results[0]?.client_marker)
      .not.toBe(result.results[1]?.client_marker);
  });

  it("forgives submissions once the window has passed", async () => {
    const clientMarker = "window-marker";
    const start = new Date("2026-01-01T00:00:00.000Z");
    for (let sent = 0; sent < CONTACT_RATE_LIMIT_MAX_SUBMISSIONS; sent += 1) {
      await createContactMessage(env.FEED_DB, message(), {clientMarker, now: start});
    }
    await expect(
      createContactMessage(env.FEED_DB, message(), {clientMarker, now: start}),
    ).rejects.toBeInstanceOf(ContactRateLimitError);

    const later = new Date(
      start.getTime() + (CONTACT_RATE_LIMIT_WINDOW_MINUTES + 1) * 60 * 1000,
    );
    await expect(
      createContactMessage(env.FEED_DB, message(), {clientMarker, now: later}),
    ).resolves.toMatchObject({email: "reader@example.com"});
  });

  it("keeps rows created without a marker readable", async () => {
    await env.FEED_DB.prepare(`
      INSERT INTO contact_messages
        (id, name, email, message, status, created_at)
      VALUES ('legacy', 'Legacy Reader', 'legacy@example.com', 'Old message',
        'new', '2020-01-01T00:00:00.000Z')
    `).run();

    const listed = await listContactMessages(env.FEED_DB);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      email: "legacy@example.com",
      id: "legacy",
      message: "Old message",
    });

    const response = await apiContext(
      listAdminContactMessages,
      new Request(`${ORIGIN}/admin/ajax/contact-messages/`),
    );
    const inbox = await response.json() as {items: Array<{id: string}>};
    expect(inbox.items.map(({id}) => id)).toEqual(["legacy"]);
  });

  it("refuses one client's burst through the announced error path", async () => {
    await exhaustBudget();

    const rejected = await submitContactForm(
      env,
      formRequest("/contact/", message(), {"cf-connecting-ip": ADDRESS}),
    );
    expect(rejected).toEqual({
      form: {
        errors: {},
        summary: CONTACT_RATE_LIMIT_SUMMARY,
        values: {
          email: "reader@example.com",
          message: "Hello from the form.",
          name: "Form Reader",
        },
      },
      kind: "invalid",
    });
    expect(await listContactMessages(env.FEED_DB))
      .toHaveLength(CONTACT_RATE_LIMIT_MAX_SUBMISSIONS);
  });

  it("renders the burst rejection on the contact Page as an alert", async () => {
    await exhaustBudget();

    const result = await handlePublicPageRequest(
      env,
      formRequest("/contact/", message(), {"cf-connecting-ip": ADDRESS}),
      "contact",
    );
    expect(result.kind).toBe("page");
    if (result.kind !== "page") throw new Error("expected the contact Page");
    expect(result.status).toBe(400);
    expect(result.layout.bodyHtml).toContain('role="alert"');
    expect(result.layout.bodyHtml).toContain(CONTACT_RATE_LIMIT_SUMMARY);
    expect(result.layout.bodyHtml).not.toContain(
      "Thanks! Your message has been sent.",
    );
    expect(await listContactMessages(env.FEED_DB))
      .toHaveLength(CONTACT_RATE_LIMIT_MAX_SUBMISSIONS);
  });

  it("returns 429 JSON for a JSON client over the budget", async () => {
    for (let sent = 0; sent < CONTACT_RATE_LIMIT_MAX_SUBMISSIONS; sent += 1) {
      const accepted = await submitContactForm(
        env,
        jsonRequest("/contact/", message(), {"cf-connecting-ip": ADDRESS}),
      );
      expect(accepted.kind).toBe("response");
      if (accepted.kind !== "response") throw new Error("expected a response");
      expect(accepted.response.status).toBe(200);
    }

    const rejected = await submitContactForm(
      env,
      jsonRequest("/contact/", message(), {"cf-connecting-ip": ADDRESS}),
    );
    expect(rejected.kind).toBe("response");
    if (rejected.kind !== "response") throw new Error("expected a response");
    expect(rejected.response.status).toBe(429);
    expect(await rejected.response.json()).toEqual({
      error: CONTACT_RATE_LIMIT_SUMMARY,
    });
  });

  it("still accepts another client while one client is over the budget", async () => {
    await exhaustBudget();

    const other = await submitContactForm(
      env,
      formRequest("/contact/", message(), {"cf-connecting-ip": OTHER_ADDRESS}),
    );
    expect(other.kind).toBe("response");
    if (other.kind !== "response") throw new Error("expected a response");
    expect(other.response.status).toBe(303);
    expect(await listContactMessages(env.FEED_DB))
      .toHaveLength(CONTACT_RATE_LIMIT_MAX_SUBMISSIONS + 1);
  });
});

describe("public contact submission endpoint", () => {
  it("saves a form submission and redirects with sent=1", async () => {
    const response = await apiContext(
      submitContact,
      formRequest("/contact/submit/", {
        email: "reader@example.com",
        message: "Hello from the form.",
        name: "Form Reader",
      }),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("sent=1");

    const listed = await listContactMessages(env.FEED_DB);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      email: "reader@example.com",
      message: "Hello from the form.",
      name: "Form Reader",
    });
  });

  it("redirects with error=1 for an invalid form submission", async () => {
    const response = await apiContext(
      submitContact,
      formRequest("/contact/submit/", {
        email: "not-an-email",
        message: "Hello",
        name: "Form Reader",
      }),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("error=1");
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("returns JSON success for JSON submissions", async () => {
    const response = await apiContext(
      submitContact,
      jsonRequest("/contact/submit/", {
        email: "reader@example.com",
        message: "Hello via JSON.",
        name: "JSON Reader",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ok: true});
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(1);
  });

  it("returns a 400 JSON error for invalid JSON submissions", async () => {
    const response = await apiContext(
      submitContact,
      jsonRequest("/contact/submit/", {
        email: "reader@example.com",
        message: "",
        name: "JSON Reader",
      }),
    );
    expect(response.status).toBe(400);
    const body = await response.json() as {error?: string};
    expect(body.error).toBeTruthy();
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("discards a filled honeypot through the form endpoint", async () => {
    const response = await apiContext(
      submitContact,
      formRequest("/contact/submit/", {
        [CONTACT_HONEYPOT_FIELD]: "https://spam.example",
        email: "bot@example.com",
        message: "Buy things",
        name: "Bot",
      }),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("error=1");
    expect(response.headers.get("location")).not.toContain("sent=1");
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("returns 429 JSON for a JSON burst through the endpoint", async () => {
    const address = {"cf-connecting-ip": "203.0.113.7"};
    for (let sent = 0; sent < CONTACT_RATE_LIMIT_MAX_SUBMISSIONS; sent += 1) {
      const accepted = await apiContext(
        submitContact,
        jsonRequest("/contact/submit/", {
          email: "reader@example.com",
          message: "Hello via JSON.",
          name: "JSON Reader",
        }, address),
      );
      expect(accepted.status).toBe(200);
    }

    const rejected = await apiContext(
      submitContact,
      jsonRequest("/contact/submit/", {
        email: "reader@example.com",
        message: "Hello via JSON.",
        name: "JSON Reader",
      }, address),
    );
    expect(rejected.status).toBe(429);
    expect(await rejected.json()).toEqual({error: CONTACT_RATE_LIMIT_SUMMARY});
    expect(await listContactMessages(env.FEED_DB))
      .toHaveLength(CONTACT_RATE_LIMIT_MAX_SUBMISSIONS);
  });
});

describe("contact Page route", () => {
  function renderedPage(result: PublicPageRequestResult): {
    bodyHtml: string;
    status: number;
  } {
    expect(result.kind).toBe("page");
    if (result.kind !== "page") throw new Error("expected the contact Page");
    return {bodyHtml: result.layout.bodyHtml, status: result.status};
  }

  it("renders a rejected submission on the Page itself with a 400", async () => {
    const result = await handlePublicPageRequest(
      env,
      formRequest("/contact/", {
        email: "not-an-email",
        message: "Hello",
        name: "Form Reader",
      }),
      "contact",
    );
    const page = renderedPage(result);

    expect(page.status).toBe(400);
    expect(page.bodyHtml).toContain('role="alert"');
    expect(page.bodyHtml).toContain('id="mf-contact-error"');
    expect(page.bodyHtml).toContain('tabindex="-1"');
    expect(page.bodyHtml).toContain(
      'document.getElementById("mf-contact-error")?.focus()',
    );
    expect(page.bodyHtml).toContain(CONTACT_FORM_ERROR_SUMMARY);
    expect(page.bodyHtml).toContain("Enter a valid email address.");
    expect(page.bodyHtml).toContain('id="mf-contact-email-error"');
    expect(page.bodyHtml).toContain('aria-invalid="true"');
    expect(page.bodyHtml).toContain('aria-describedby="mf-contact-email-error"');
    expect(page.bodyHtml).toContain('value="Form Reader"');
    expect(page.bodyHtml).toContain("Hello");
    expect(page.bodyHtml).toContain('action="/contact/"');
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("keeps the name and message when another field fails", async () => {
    const result = await handlePublicPageRequest(
      env,
      formRequest("/contact/", {
        email: "not-an-email",
        message: "Hello <there>",
        name: "Ada <Lovelace>",
      }),
      "contact",
    );
    const {bodyHtml} = renderedPage(result);

    expect(bodyHtml).toContain('value="Ada &lt;Lovelace&gt;"');
    expect(bodyHtml).toContain("Hello &lt;there&gt;");
    expect(bodyHtml).not.toContain("Ada <Lovelace>");
    expect(bodyHtml).not.toContain("Hello <there>");
    expect(bodyHtml).toContain('aria-describedby="mf-contact-email-error"');
  });

  it("stores exactly one message and redirects to the Page on success", async () => {
    const result = await handlePublicPageRequest(
      env,
      formRequest("/contact/", {
        email: "reader@example.com",
        message: "Hello from the form.",
        name: "Form Reader",
      }),
      "contact",
    );
    expect(result.kind).toBe("response");
    if (result.kind !== "response") throw new Error("expected a response");
    expect(result.response.status).toBe(303);
    expect(result.response.headers.get("location"))
      .toBe(`${ORIGIN}/contact/?sent=1`);

    const listed = await listContactMessages(env.FEED_DB);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      email: "reader@example.com",
      message: "Hello from the form.",
      name: "Form Reader",
    });
  });

  it("still shows the success state when the browser sends no Referer", async () => {
    const body = new URLSearchParams({
      email: "reader@example.com",
      message: "Hello from the form.",
      name: "Form Reader",
    }).toString();
    const result = await handlePublicPageRequest(
      env,
      new Request(`${ORIGIN}/contact/`, {
        body,
        headers: {"content-type": "application/x-www-form-urlencoded"},
        method: "POST",
      }),
      "contact",
    );
    expect(result.kind).toBe("response");
    if (result.kind !== "response") throw new Error("expected a response");
    expect(result.response.headers.get("location"))
      .toBe(`${ORIGIN}/contact/?sent=1`);
  });

  it("shows the success state for the redirect target", async () => {
    const result = await handlePublicPageRequest(
      env,
      new Request(`${ORIGIN}/contact/?sent=1`),
      "contact",
    );
    const page = renderedPage(result);

    expect(page.status).toBe(200);
    expect(page.bodyHtml).toContain("Thanks! Your message has been sent.");
    expect(page.bodyHtml).not.toContain('action="/contact/"');
    expect(page.bodyHtml).not.toContain('role="alert"');
  });

  it("renders the plain form for a Page visit", async () => {
    const result = await handlePublicPageRequest(
      env,
      new Request(`${ORIGIN}/contact/`),
      "contact",
    );
    const page = renderedPage(result);

    expect(page.status).toBe(200);
    expect(page.bodyHtml).toContain('action="/contact/"');
    expect(page.bodyHtml).not.toContain('role="alert"');
    expect(page.bodyHtml).not.toContain('aria-invalid="true"');
  });
});

describe("installed theme without contact keys", () => {
  const THEME_ID = "tests-contact-page";

  function themePackage(): {bundle: ThemeBundleV1; manifest: ThemeManifestV1} {
    return {
      bundle: {
        assets: [],
        rssStylesheet: "<xsl:stylesheet xmlns:xsl=\"http://www.w3.org/1999/XSL/Transform\" version=\"1.0\"></xsl:stylesheet>",
        webBodyEnd: "",
        webBodyStart: "",
        webFeed: "<main>{{title}}</main>",
        webHeader: "",
        webItem: "<main>{{items.0.title}}</main>",
        webPage: "<main><h1>{{page.title}}</h1><form action=\"/contact/submit/\" method=\"post\"><input name=\"name\"><button type=\"submit\">Send</button></form></main>",
        webSearch: "<main>Search</main>",
      },
      manifest: {
        assets: [],
        author: "Tests",
        files: {
          rssStylesheet: "rss.xsl",
          webBodyEnd: "body-end.mustache",
          webBodyStart: "body-start.mustache",
          webFeed: "feed.mustache",
          webHeader: "header.mustache",
          webItem: "item.mustache",
          webPage: "page.mustache",
          webSearch: "search.mustache",
        },
        formatVersion: 2,
        license: "MIT",
        microfeed: "*",
        name: "No contact keys",
        packageId: "tests.contact-page",
        version: "1.0.0",
      },
    };
  }

  let previousThemeId: string | null = null;

  beforeAll(async () => {
    const previous = await env.FEED_DB.prepare(
      "SELECT active_theme_id FROM theme_state WHERE id = 'current'",
    ).first<{active_theme_id: string | null}>();
    previousThemeId = previous?.active_theme_id ?? null;
    const store = new ThemeStore(env.FEED_DB);
    const installed = await store.installVersion({
      ...themePackage(),
      id: THEME_ID,
      source: {kind: "admin"},
    });
    await store.activate(installed.id);
  });

  afterAll(async () => {
    await env.FEED_DB.batch([
      env.FEED_DB.prepare(
        "UPDATE theme_state SET active_theme_id = ? WHERE id = 'current'",
      ).bind(previousThemeId),
      env.FEED_DB.prepare("DELETE FROM themes WHERE id = ?").bind(THEME_ID),
    ]);
  });

  it("keeps an installed theme's own form rendering after a rejection", async () => {
    const result = await handlePublicPageRequest(
      env,
      formRequest("/contact/", {
        email: "not-an-email",
        message: "Hello",
        name: "Form Reader",
      }),
      "contact",
    );
    expect(result.kind).toBe("page");
    if (result.kind !== "page") throw new Error("expected the contact Page");
    expect(result.status).toBe(400);
    expect(result.layout.bodyHtml).toContain("<h1>Contact</h1>");
    expect(result.layout.bodyHtml).toContain(
      'action="/contact/submit/" method="post"',
    );
    expect(result.layout.bodyHtml).toContain('name="name"');
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });
});

describe("admin contact message handlers", () => {
  it("lists, marks read, and deletes messages", async () => {
    const created = await createContactMessage(env.FEED_DB, {
      email: "reader@example.com",
      message: "Hello admin.",
      name: "Admin Reader",
    });

    const listResponse = await apiContext(
      listAdminContactMessages,
      new Request(`${ORIGIN}/admin/ajax/contact-messages/`),
    );
    expect(listResponse.status).toBe(200);
    const listed = await listResponse.json() as {items: Array<{id: string}>};
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.id).toBe(created.id);

    const readResponse = await apiContext(
      markAdminContactMessageRead,
      new Request(`${ORIGIN}/admin/ajax/contact-messages/${created.id}/`, {
        method: "PUT",
      }),
      {messageId: created.id},
    );
    expect(readResponse.status).toBe(200);
    const read = await readResponse.json() as {status: string};
    expect(read.status).toBe(CONTACT_MESSAGE_STATUSES.READ);

    const deleteResponse = await apiContext(
      deleteAdminContactMessage,
      new Request(`${ORIGIN}/admin/ajax/contact-messages/${created.id}/`, {
        method: "DELETE",
      }),
      {messageId: created.id},
    );
    expect(deleteResponse.status).toBe(200);
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(0);
  });

  it("returns 404 for a missing message", async () => {
    const readResponse = await apiContext(
      markAdminContactMessageRead,
      new Request(`${ORIGIN}/admin/ajax/contact-messages/missing/`, {
        method: "PUT",
      }),
      {messageId: "missing"},
    );
    expect(readResponse.status).toBe(404);

    const deleteResponse = await apiContext(
      deleteAdminContactMessage,
      new Request(`${ORIGIN}/admin/ajax/contact-messages/missing/`, {
        method: "DELETE",
      }),
      {messageId: "missing"},
    );
    expect(deleteResponse.status).toBe(404);
  });
});
