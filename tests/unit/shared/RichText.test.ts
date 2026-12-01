import {readFile} from "node:fs/promises";
import path from "node:path";

import {describe, expect, it} from "vitest";

import {sanitizeRichTextHtml} from "@/shared/RichText";

const repositoryRoot = path.resolve(import.meta.dirname, "../../..");

async function fixtureContentHtml(
  relativePath: string,
): Promise<string[]> {
  const fixture = JSON.parse(
    await readFile(path.join(repositoryRoot, relativePath), "utf8"),
  ) as unknown;
  const values: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (key === "content_html" && typeof child === "string") {
        values.push(child);
      } else {
        visit(child);
      }
    }
  };
  visit(fixture);
  return values;
}

describe("rich text write allowlist", () => {
  it("removes executable markup and attributes", () => {
    const html = [
      '<p onclick="alert(1)">Safe <strong>bold</strong></p>',
      '<script>alert("script")</script>',
      '<style>body{background:url(javascript:alert(1))}</style>',
      '<iframe src="https://player.example/embed/1"',
      ' srcdoc="<script>alert(1)</script>"',
      ' onload="alert(1)"></iframe>',
      '<a href="javascript:alert(1)" onmouseover="alert(1)">bad link</a>',
      '<img src="x.png" onerror="alert(1)">',
      '<video src="https://cdn.example/v.mp4" onplay="alert(1)"></video>',
      '<!-- comment -->',
    ].join("");

    expect(sanitizeRichTextHtml(html)).toBe([
      '<p>Safe <strong>bold</strong></p>',
      '<iframe src="https://player.example/embed/1"></iframe>',
      "<a>bad link</a>",
      '<img src="x.png">',
      '<video src="https://cdn.example/v.mp4"></video>',
    ].join(""));
  });

  it("drops obsolete raw-text containers instead of unwrapping them", () => {
    for (const input of [
      '<xmp><script>alert(1)</script></xmp>',
      '<noembed><script>alert(1)</script></noembed>',
      '<noframes><script>alert(1)</script></noframes>',
      '<plaintext><script>alert(1)</script>',
      '<div><xmp><img src=x onerror=alert(1)></xmp></div>',
    ]) {
      const clean = sanitizeRichTextHtml(input);
      expect(clean).not.toContain("<script");
      expect(clean).not.toContain("onerror");
      expect(clean).not.toContain("<img");
      expect(sanitizeRichTextHtml(clean)).toBe(clean);
    }
  });

  it("preserves headings, lists, quotes, links, code, and editor media", () => {
    const html = [
      "<h2>Heading</h2>",
      "<p>Text with <strong>bold</strong>, <em>italic</em>,",
      " <u>underline</u>, <s>strike</s>, and <code>code</code>.</p>",
      "<ul><li>One</li><li>Two</li></ul>",
      "<ol><li>First</li></ol>",
      "<blockquote>Quote</blockquote>",
      "<pre><code>const x = 1;</code></pre>",
      '<p><a href="https://example.test/path?x=1&amp;y=2"',
      ' rel="noopener noreferrer" target="_blank">link</a></p>',
      '<p><img src="/media/photo.avif" alt="Photo" width="100%"',
      ' style="max-width: 600px; --resize-width: 100%;"',
      ' data-relative-size="true"></p>',
      '<video src="/media/clip.mp4" controls playsinline',
      ' preload="metadata" width="100%" style="height: auto;"></video>',
      '<iframe class="ql-video"',
      ' src="https://www.youtube-nocookie.com/embed/abc"',
      ' width="100%" height="auto" allowfullscreen',
      ' frameborder="0"></iframe>',
      '<section data-microfeed-automation="transcript-v1">',
      '<p>Automation marker</p></section>',
    ].join("");

    expect(sanitizeRichTextHtml(html)).toBe([
      "<h2>Heading</h2>",
      "<p>Text with <strong>bold</strong>, <em>italic</em>,",
      " <u>underline</u>, <s>strike</s>, and <code>code</code>.</p>",
      "<ul><li>One</li><li>Two</li></ul>",
      "<ol><li>First</li></ol>",
      "<blockquote>Quote</blockquote>",
      "<pre><code>const x = 1;</code></pre>",
      '<p><a href="https://example.test/path?x=1&amp;y=2"',
      ' rel="noopener noreferrer" target="_blank">link</a></p>',
      '<p><img src="/media/photo.avif" alt="Photo" width="100%"',
      ' style="max-width: 600px; --resize-width: 100%"',
      ' data-relative-size="true"></p>',
      '<video src="/media/clip.mp4" controls="" playsinline=""',
      ' preload="metadata" width="100%" style="height: auto"></video>',
      '<iframe class="ql-video"',
      ' src="https://www.youtube-nocookie.com/embed/abc"',
      ' width="100%" height="auto" allowfullscreen=""',
      ' frameborder="0"></iframe>',
      '<section data-microfeed-automation="transcript-v1">',
      "<p>Automation marker</p></section>",
    ].join(""));
  });

  it("keeps only link schemes that cannot execute script", () => {
    const html = [
      '<a href="https://example.test/a">https</a>',
      '<a href="http://example.test/b">http</a>',
      '<a href="mailto:hi@example.test">mail</a>',
      '<a href="tel:+15551234">tel</a>',
      '<a href="/relative">relative</a>',
      '<a href="#anchor">anchor</a>',
      '<a href="?query=1">query</a>',
      '<a href="javascript:alert(1)">javascript</a>',
      '<a href="java\tscript:alert(1)">spaced javascript</a>',
      '<a href="data:text/html,&lt;script&gt;alert(1)&lt;/script&gt;">data</a>',
      '<a href="vbscript:msgbox(1)">vbscript</a>',
      '<a href="file:///etc/passwd">file</a>',
    ].join("");

    expect(sanitizeRichTextHtml(html)).toBe([
      '<a href="https://example.test/a">https</a>',
      '<a href="http://example.test/b">http</a>',
      '<a href="mailto:hi@example.test">mail</a>',
      '<a href="tel:+15551234">tel</a>',
      '<a href="/relative">relative</a>',
      '<a href="#anchor">anchor</a>',
      '<a href="?query=1">query</a>',
      "<a>javascript</a>",
      "<a>spaced javascript</a>",
      "<a>data</a>",
      "<a>vbscript</a>",
      "<a>file</a>",
    ].join(""));
  });

  it("restricts media to safe schemes and iframes to credential-free https", () => {
    const html = [
      '<img src="https://cdn.example/a.avif" alt="https">',
      '<img src="http://cdn.example/b.avif" alt="http">',
      '<img src="//cdn.example/c.avif" alt="relative">',
      '<img src="/media/d.avif" alt="path">',
      '<img src="data:image/svg+xml,&lt;svg&gt;" alt="data">',
      '<img src="javascript:alert(1)" alt="javascript">',
      '<video src="file:///clip.mp4"></video>',
      '<iframe src="https://player.example/embed/1"></iframe>',
      '<iframe src="http://player.example/embed/2"></iframe>',
      '<iframe src="/media/embed"></iframe>',
      '<iframe src="https://user:pass@player.example/embed/3"></iframe>',
    ].join("");

    expect(sanitizeRichTextHtml(html)).toBe([
      '<img src="https://cdn.example/a.avif" alt="https">',
      '<img src="http://cdn.example/b.avif" alt="http">',
      '<img src="//cdn.example/c.avif" alt="relative">',
      '<img src="/media/d.avif" alt="path">',
      '<iframe src="https://player.example/embed/1"></iframe>',
    ].join(""));
  });

  it("drops unsafe inline style declarations but keeps layout styles", () => {
    const html = [
      '<p style="color: red; position: fixed;',
      ' background-image: url(https://tracker.example/pixel);',
      ' width: expression(alert(1)); border-radius: 4px">',
      "Styled</p>",
      '<img src="/a.avif" style="max-width: 600px;',
      ' --resize-width: 100%; background: url(data:text/html,x)">',
    ].join("");

    expect(sanitizeRichTextHtml(html)).toBe([
      '<p style="color: red; border-radius: 4px">Styled</p>',
      '<img src="/a.avif" style="max-width: 600px; --resize-width: 100%">',
    ].join(""));
  });

  it("keeps data and ARIA attributes used by automations and themes", () => {
    const html = [
      '<div data-microfeed-translation-source="source-id"',
      ' aria-label="Translated body">',
      "<p>Body</p></div>",
    ].join("");

    expect(sanitizeRichTextHtml(html)).toBe(html);
  });

  it("is idempotent for hostile, editor, and fixture content", async () => {
    const inputs = [
      '<p>Plain &amp; simple</p><img src="x" onerror="alert(1)">',
      '<div><script>alert(1)</script><a href="javascript:alert(1)">x</a></div>',
      '<table><tr><td colspan="2">Cell</td></tr></table>',
      ...await fixtureContentHtml("themes/default/fixtures/editorial.json"),
      ...await fixtureContentHtml("themes/personal/fixtures/custom.json"),
      ...await fixtureContentHtml(
        "packages/theme-kit/assets/starter/fixtures/custom.json",
      ),
    ];

    for (const input of inputs) {
      const once = sanitizeRichTextHtml(input);
      expect(sanitizeRichTextHtml(once)).toBe(once);
    }
  });

  it("leaves valid existing fixture markup unchanged", async () => {
    const fixtures = [
      ...await fixtureContentHtml("themes/default/fixtures/editorial.json"),
      ...await fixtureContentHtml("themes/personal/fixtures/custom.json"),
      ...await fixtureContentHtml(
        "packages/theme-kit/assets/starter/fixtures/custom.json",
      ),
    ];
    expect(fixtures.length).toBeGreaterThanOrEqual(10);
    for (const input of fixtures) {
      expect(sanitizeRichTextHtml(input)).toBe(input);
    }
  });
});
