import {readFile} from "node:fs/promises";
import path from "node:path";

import Mustache from "mustache";
import {describe, expect, it} from "vitest";

import {
  CONTACT_FORM_ERROR_SUMMARY,
  contactFormThemeContext,
  type ContactFormState,
} from "@/shared/ContactMessage";

const root = path.resolve(import.meta.dirname, "../..");
const themes = ["default", "personal"] as const;

const rejectedForm: ContactFormState = {
  errors: {
    email: "Enter a valid email address.",
    message: "A message is required.",
    name: "A name is required.",
  },
  values: {
    email: "not-an-email",
    message: "",
    name: "Ada <Lovelace>",
  },
};

async function pageTemplate(theme: (typeof themes)[number]): Promise<string> {
  return await readFile(
    path.join(root, "themes", theme, "web-page.mustache"),
    "utf8",
  );
}

function render(template: string, context: object): string {
  return Mustache.render(template, {
    is_contact_page: true,
    page: {content_html: "<p>Get in touch.</p>", slug: "contact", title: "Contact"},
    ...context,
  });
}

describe("installed themes without contact markup", () => {
  it("renders a theme that ignores the optional keys", async () => {
    const template = await readFile(
      path.join(
        root,
        "packages/theme-kit/assets/starter/web-page.mustache",
      ),
      "utf8",
    );
    const html = render(template, contactFormThemeContext(rejectedForm));

    expect(html).toContain("Get in touch.");
    expect(html).not.toContain("Your message was not sent.");
  });
});

describe("bundled contact forms", () => {
  for (const theme of themes) {
    it(`renders ${theme}'s rejected submission as an announced, marked form`, async () => {
      const html = render(await pageTemplate(theme), contactFormThemeContext(rejectedForm));

      expect(html).toContain('action="/contact/"');
      expect(html).toContain('role="alert"');
      expect(html).toContain(CONTACT_FORM_ERROR_SUMMARY);
      expect(html).toContain('href="#mf-contact-name"');
      expect(html).toContain('href="#mf-contact-email"');
      expect(html).toContain('href="#mf-contact-message"');
      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('aria-describedby="mf-contact-name-error"');
      expect(html).toContain('aria-describedby="mf-contact-email-error"');
      expect(html).toContain('aria-describedby="mf-contact-message-error"');
      expect(html).toContain('id="mf-contact-name-error"');
      expect(html).toContain('id="mf-contact-email-error"');
      expect(html).toContain('id="mf-contact-message-error"');
      expect(html).toContain("A name is required.");
      expect(html).toContain("Enter a valid email address.");
      expect(html).toContain("A message is required.");
      expect(html).toContain('value="Ada &lt;Lovelace&gt;"');
      expect(html).toContain('value="not-an-email"');
      expect(html).not.toContain("Ada <Lovelace>");
    });

    it(`keeps ${theme}'s form working for a fresh submission`, async () => {
      const html = render(await pageTemplate(theme), contactFormThemeContext());

      expect(html).toContain('action="/contact/"');
      expect(html).toContain('name="name"');
      expect(html).toContain('name="email"');
      expect(html).toContain('name="message"');
      expect(html).not.toContain('role="alert"');
      expect(html).not.toContain('aria-invalid="true"');
    });

    it(`renders ${theme}'s form when the contact state is absent`, async () => {
      const html = render(await pageTemplate(theme), {});

      expect(html).toContain('action="/contact/"');
      expect(html).toContain('name="name"');
      expect(html).not.toContain('role="alert"');
    });

    it(`shows ${theme}'s success state instead of the form`, async () => {
      const html = render(await pageTemplate(theme), {
        ...contactFormThemeContext(),
        contact_sent: true,
      });

      expect(html).toContain("Thanks! Your message has been sent.");
      expect(html).not.toContain('action="/contact/"');
    });
  }
});
