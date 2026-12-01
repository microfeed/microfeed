import {readFile} from "node:fs/promises";
import path from "node:path";

import Mustache from "mustache";
import {describe, expect, it} from "vitest";

import {
  CONTACT_FORM_ERROR_SUMMARY,
  CONTACT_HONEYPOT_FIELD,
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

describe("bundled contact forms", () => {
  for (const theme of themes) {
    it(`reports each rejected field on ${theme}'s form`, async () => {
      const html = render(await pageTemplate(theme), contactFormThemeContext(rejectedForm));

      expect(html).toContain('action="/contact/"');
      expect(html).toContain('role="alert"');
      expect(html).toContain('id="mf-contact-error"');
      expect(html).toContain('tabindex="-1"');
      expect(html).toContain(
        'document.getElementById("mf-contact-error")?.focus()',
      );
      expect(html).toContain(CONTACT_FORM_ERROR_SUMMARY);
      expect(html).toContain('href="#mf-contact-name"');
      expect(html).toContain('href="#mf-contact-email"');
      expect(html).toContain('href="#mf-contact-message"');
      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('aria-describedby="mf-contact-name-error"');
      expect(html).toContain('aria-describedby="mf-contact-email-error"');
      expect(html).toContain('aria-describedby="mf-contact-message-error"');
      // Each error paragraph keeps its own message, so a swapped field and
      // message pair fails this test.
      expect(html).toContain('id="mf-contact-name-error">A name is required.');
      expect(html).toContain(
        'id="mf-contact-email-error">Enter a valid email address.',
      );
      expect(html).toContain(
        'id="mf-contact-message-error">A message is required.',
      );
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

    it(`announces a rejection that has no invalid field on ${theme}'s form`, async () => {
      const html = render(
        await pageTemplate(theme),
        contactFormThemeContext({
          errors: {},
          summary: "Your message was not sent. Please try again.",
          values: {email: "reader@example.com", message: "Hello", name: "A Reader"},
        }),
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain("Your message was not sent. Please try again.");
      expect(html).not.toContain('href="#mf-contact-name"');
      expect(html).not.toContain("A name is required.");
    });

    it(`hides a honeypot field from people and assistive technology on ${theme}'s form`, async () => {
      const html = render(await pageTemplate(theme), contactFormThemeContext());

      const fieldIndex = html.indexOf(`name="${CONTACT_HONEYPOT_FIELD}"`);
      expect(fieldIndex).toBeGreaterThan(-1);
      const fieldStart = html.lastIndexOf("<input", fieldIndex);
      const field = html.slice(fieldStart, html.indexOf(">", fieldIndex) + 1);
      expect(field).toContain('tabindex="-1"');
      expect(field).toContain('autocomplete="off"');
      expect(field).not.toContain("required");
      // The wrapper that holds the field is hidden from assistive technology,
      // and the theme styles it out of sight instead of relying on display:none.
      const wrapper = html.slice(html.lastIndexOf("<div", fieldStart), fieldStart);
      expect(wrapper).toContain('aria-hidden="true"');
      expect(wrapper).toContain('class="mf-contact-honeypot"');
      const stylesheet = theme === "default"
        ? await readFile(path.join(root, "themes/default/src/theme.css"), "utf8")
        : await readFile(path.join(root, "themes/personal/web-header.mustache"), "utf8");
      expect(stylesheet).toMatch(/\.mf-contact-honeypot\s*\{[^}]*position:\s*absolute/u);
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
