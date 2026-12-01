import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it} from "vitest";

import {
  ContactValidationError,
  ContactRequestError,
  createContactMessage,
  deleteContactMessage,
  getContactMessageById,
  listContactMessages,
  markContactMessageRead,
} from "@/server/contact/service";
import {submitContactForm} from "@/server/contact/submission";
import {loadPublicPageRoute} from "@/server/pages/public";
import {
  deleteAdminContactMessage,
  listAdminContactMessages,
  markAdminContactMessageRead,
} from "@/server/admin/contact-handlers";
import {POST as submitContact} from "@/pages/contact/submit";
import {
  CONTACT_FORM_ERROR_SUMMARY,
  CONTACT_MESSAGE_STATUSES,
  type ContactFormState,
} from "@/shared/ContactMessage";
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
): Request {
  const body = new URLSearchParams(fields).toString();
  return new Request(`${ORIGIN}${pathname}`, {
    body,
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      referer: `${ORIGIN}/contact/`,
    },
    method: "POST",
  });
}

function jsonRequest(pathname: string, body: unknown): Request {
  return new Request(`${ORIGIN}${pathname}`, {
    body: JSON.stringify(body),
    headers: {
      accept: "application/json",
      "content-type": "application/json",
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
      redirect: `${ORIGIN}/contact/`,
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
    expect(await rejected.response.json()).toMatchObject({
      error: "A message is required.",
      fields: {message: "A message is required."},
    });
    expect(await listContactMessages(env.FEED_DB)).toHaveLength(1);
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
});

describe("rendered contact Page", () => {
  async function contactPageBody(
    contactForm?: ContactFormState,
  ): Promise<string> {
    const page = await loadPublicPageRoute(
      env,
      new Request(`${ORIGIN}/contact/`),
      "contact",
      contactForm,
    );
    expect(page.kind).toBe("page");
    if (page.kind !== "page") throw new Error("expected the contact Page");
    return page.layout.bodyHtml;
  }

  it("announces the failure, marks the affected fields, and keeps the visitor's text", async () => {
    const body = await contactPageBody({
      errors: {
        email: "Enter a valid email address.",
        message: "A message is required.",
      },
      values: {
        email: "not-an-email",
        message: "",
        name: "Ada <Lovelace>",
      },
    });

    expect(body).toContain(`role="alert"`);
    expect(body).toContain(CONTACT_FORM_ERROR_SUMMARY);
    expect(body).toContain("Enter a valid email address.");
    expect(body).toContain("A message is required.");
    expect(body).toContain('id="mf-contact-email-error"');
    expect(body).toContain('id="mf-contact-message-error"');
    expect(body).toContain('aria-invalid="true"');
    expect(body).toContain('aria-describedby="mf-contact-email-error"');
    expect(body).toContain('aria-describedby="mf-contact-message-error"');
    expect(body).toContain(`action="/contact/"`);
    expect(body).not.toContain("A name is required.");
    expect(body).not.toContain('aria-describedby="mf-contact-name-error"');
  });

  it("keeps the name and message when another field fails", async () => {
    const body = await contactPageBody({
      errors: {email: "Enter a valid email address."},
      values: {
        email: "not-an-email",
        message: "Hello <there>",
        name: "Ada <Lovelace>",
      },
    });

    expect(body).toContain('value="Ada &lt;Lovelace&gt;"');
    expect(body).toContain("Hello &lt;there&gt;");
    expect(body).not.toContain("Ada <Lovelace>");
    expect(body).not.toContain("Hello <there>");
    expect(body).toContain('aria-describedby="mf-contact-email-error"');
  });

  it("renders the plain form without a contact state", async () => {
    const body = await contactPageBody();
    expect(body).toContain(`action="/contact/"`);
    expect(body).toContain(`name="name"`);
    expect(body).not.toContain(`role="alert"`);
    expect(body).not.toContain(`aria-invalid="true"`);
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
