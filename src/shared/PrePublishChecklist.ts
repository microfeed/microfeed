import {
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";
import * as z from "zod";

import {normalizeItemSlug} from "./ItemUrls";
import {defaultSeoDescription} from "./Seo";
import {htmlToPlainText} from "./StringUtils";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;

/**
 * The pre-publish checklist is a pure function over a canonical item payload.
 * It never reads the network, the database, or React state, so the editor and
 * every server write path run exactly the same rules. Findings are derived
 * values: nothing here is persisted, and the public feed and API item shapes
 * never gain a checklist field.
 */

export const CHECKLIST_SEVERITIES = {
  BLOCK: "block",
  WARN: "warn",
} as const;
export type ChecklistSeverity =
  typeof CHECKLIST_SEVERITIES[keyof typeof CHECKLIST_SEVERITIES];

export const CHECKLIST_FIELDS = [
  "title",
  "description",
  "seo.description",
  "seo.slug",
  "categories",
  "series.series_number",
  "date_published",
] as const;
export type ChecklistField = typeof CHECKLIST_FIELDS[number];

export const CHECKLIST_RULES = [
  "repeated-words",
  "stray-whitespace",
  "straight-quotes",
  "missing-title",
  "missing-description",
  "missing-category",
  "missing-series-number",
  "heading-skip",
  "slug-collision",
  "broken-internal-link",
  "missing-image-alt",
  "placeholder-text",
  "future-publish-date",
] as const;
export type ChecklistRule = typeof CHECKLIST_RULES[number];

export interface ChecklistFinding {
  field: ChecklistField;
  message: string;
  rule: ChecklistRule;
  severity: ChecklistSeverity;
}

export const checklistFindingSchema = z.object({
  field: z.enum(CHECKLIST_FIELDS),
  message: z.string().min(1).max(500),
  rule: z.enum(CHECKLIST_RULES),
  severity: z.enum(["block", "warn"]),
}).meta({id: "ChecklistFinding"});

/**
 * The checklist's only input contract. Each transport maps its own item shape
 * to this value at the boundary: the editor from its internal draft, the API
 * from the public item input. Rules never guess which shape they received.
 */
export interface ChecklistItem {
  categories: string[];
  content_html: string;
  pub_date_ms?: number;
  seo_description?: string;
  series_id?: string;
  series_number?: number | null;
  slug?: string;
  title: string;
}

export interface ChecklistOverrideRecord {
  createdAtMs: number;
  findings: ChecklistFinding[];
  itemId: string;
}

export interface ChecklistContext {
  /** Slugs reserved by other items, including historical aliases. */
  knownItemSlugs?: readonly string[];
  /** Same-origin paths that resolve, including item, Page, category, and series URLs. */
  knownPaths?: readonly string[];
  now?: number;
}

const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "caption",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul",
]);

const CODE_TAGS = new Set(["code", "pre"]);

const PLACEHOLDER_PATTERNS: ReadonlyArray<{
  label: (match: RegExpMatchArray) => string;
  pattern: RegExp;
}> = [
  {label: () => "Lorem ipsum", pattern: /\blorem ipsum\b/iu},
  // Uppercase only: "todo" is an ordinary word in several languages.
  {label: () => "TODO", pattern: /\bTODO\b/u},
  {label: () => "TBD", pattern: /\bTBD\b/u},
  {
    label: (match) => match[0],
    pattern: /\[insert\b[^\]]*\]/iu,
  },
];

/** Words that are legitimately repeated in English prose. */
const ALLOWED_REPEATS = new Set(["had", "that"]);

interface HtmlFacts {
  headings: number[];
  images: Array<{alt: string | null}>;
  lines: string[];
  links: string[];
  straightQuote: boolean;
  strayWhitespace: boolean;
}

function elementAttribute(element: Element, name: string): string | null {
  const attribute = element.attrs.find((entry) => entry.name === name);
  return attribute ? attribute.value : null;
}

function collectHtmlFacts(html: string): HtmlFacts {
  const fragment = parseFragment(html);
  const headings: number[] = [];
  const images: HtmlFacts["images"] = [];
  const lines: string[] = [];
  const links: string[] = [];
  let current = "";
  let headingLevel: number | null = null;
  let straightQuote = false;
  let skipDepth = 0;

  const flush = () => {
    if (current.length === 0) return;
    lines.push(current);
    current = "";
  };
  const append = (value: string) => {
    // HTML collapses whitespace at element boundaries. Collapse it here too so
    // inline markup never manufactures a stray double space.
    const next = /[ \t]$/u.test(current) && /^[ \t]/u.test(value)
      ? value.replace(/^[ \t]+/u, "")
      : value;
    current += next;
  };

  const visit = (node: ChildNode) => {
    if ("tagName" in node) {
      const tag = node.tagName.toLowerCase();
      const isBlock = BLOCK_TAGS.has(tag);
      const isCode = CODE_TAGS.has(tag);
      const headingMatch = /^h([1-6])$/u.exec(tag);
      if (isBlock) flush();
      if (isCode) skipDepth += 1;
      if (headingMatch && headingLevel === null) {
        headingLevel = Number(headingMatch[1]);
      }
      if (tag === "img") {
        images.push({alt: elementAttribute(node, "alt")});
      }
      if (tag === "a") {
        const href = elementAttribute(node, "href");
        if (href) links.push(href);
      }
      for (const child of node.childNodes) visit(child);
      if (isBlock) flush();
      if (headingMatch && headingLevel !== null) {
        headings.push(headingLevel);
        headingLevel = null;
      }
      if (isCode) skipDepth -= 1;
      return;
    }
    if (!("value" in node) || skipDepth > 0) return;
    const value = node.value;
    if (value.includes('"') || value.includes("'")) straightQuote = true;
    append(value);
  };

  for (const child of fragment.childNodes) visit(child);
  flush();

  let strayWhitespace = false;
  for (const line of lines) {
    if (!/\S/u.test(line)) continue;
    if (
      /[^\s][ \t]{2,}[^\s]/u.test(line) ||
      /[^\s][ \t]+(?:\n|$)/u.test(line)
    ) {
      strayWhitespace = true;
      break;
    }
  }

  return {headings, images, lines, links, straightQuote, strayWhitespace};
}

function repeatedWord(lines: readonly string[]): string | undefined {
  for (const line of lines) {
    const tokens = line.split(/\s+/u).filter(Boolean);
    for (let index = 1; index < tokens.length; index += 1) {
      const previous = tokens[index - 1]!
        .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "")
        .toLowerCase();
      const current = tokens[index]!
        .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "")
        .toLowerCase();
      if (
        previous.length >= 2 &&
        previous === current &&
        /^[\p{L}\p{M}]+$/u.test(previous) &&
        !ALLOWED_REPEATS.has(previous)
      ) {
        return previous;
      }
    }
  }
  return undefined;
}

function placeholderPhrase(text: string): string | undefined {
  for (const {label, pattern} of PLACEHOLDER_PATTERNS) {
    const match = text.match(pattern);
    if (match) return label(match);
  }
  return undefined;
}

function canonicalPath(value: string): string | null {
  try {
    const url = new URL(value, "https://microfeed.invalid");
    if (url.origin !== "https://microfeed.invalid") return null;
    if (!url.pathname.startsWith("/")) return null;
    const pathname = url.pathname.replace(/\/+$/u, "");
    return pathname || "/";
  } catch {
    // An unparseable href cannot point at a public path, so the rule skips it
    // rather than inventing a target.
    return null;
  }
}

function uncheckedLinkTarget(value: string): boolean {
  if (!value) return true;
  if (value.startsWith("#")) return true;
  if (value.startsWith("//")) return true;
  if (/^[a-z][a-z0-9+.-]*:/iu.test(value)) return true;
  return /^\/(?:media|assets|api|admin)\//u.test(value);
}

function brokenLink(
  links: readonly string[],
  knownPaths: readonly string[] | undefined,
): string | undefined {
  if (!knownPaths || knownPaths.length === 0) return undefined;
  const known = new Set(
    knownPaths.map(canonicalPath).filter((path): path is string => path !== null),
  );
  if (known.size === 0) return undefined;
  for (const href of links) {
    const trimmed = href.trim();
    if (uncheckedLinkTarget(trimmed)) continue;
    const path = canonicalPath(trimmed);
    if (path !== null && !known.has(path)) return trimmed;
  }
  return undefined;
}

function normalizedSlug(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return normalizeItemSlug(value);
  } catch {
    // The save path reports an invalid slug itself; the checklist simply does
    // not treat it as a collision.
    return undefined;
  }
}

function finding(
  field: ChecklistField,
  message: string,
  rule: ChecklistRule,
  severity: ChecklistSeverity,
): ChecklistFinding {
  return {field, message, rule, severity};
}

export function checkItemForPublication(
  item: ChecklistItem,
  context: ChecklistContext = {},
): ChecklistFinding[] {
  const facts = collectHtmlFacts(item.content_html);
  const now = context.now ?? Date.now();
  const findings: ChecklistFinding[] = [];

  const repeated = repeatedWord(facts.lines);
  if (repeated) {
    findings.push(finding(
      "description",
      `Repeated word “${repeated}”.`,
      "repeated-words",
      CHECKLIST_SEVERITIES.WARN,
    ));
  }

  if (facts.strayWhitespace) {
    findings.push(finding(
      "description",
      "Remove the extra or trailing whitespace.",
      "stray-whitespace",
      CHECKLIST_SEVERITIES.WARN,
    ));
  }

  if (facts.straightQuote) {
    findings.push(finding(
      "description",
      "Straight quotation marks where the house style uses curly ones.",
      "straight-quotes",
      CHECKLIST_SEVERITIES.WARN,
    ));
  }

  if (/["']/u.test(item.title)) {
    findings.push(finding(
      "title",
      "Straight quotation marks where the house style uses curly ones.",
      "straight-quotes",
      CHECKLIST_SEVERITIES.WARN,
    ));
  }

  if (!item.title.trim()) {
    findings.push(finding(
      "title",
      "A title is required.",
      "missing-title",
      CHECKLIST_SEVERITIES.BLOCK,
    ));
  }

  const descriptionText = htmlToPlainText(item.content_html)
    .replace(/\s+/gu, " ")
    .trim();
  if (
    !item.seo_description?.trim() &&
    defaultSeoDescription(descriptionText) !== descriptionText
  ) {
    findings.push(finding(
      "seo.description",
      "Add an SEO description; the body fallback will be cut short in search results.",
      "missing-description",
      CHECKLIST_SEVERITIES.BLOCK,
    ));
  }

  if (item.categories.length === 0) {
    findings.push(finding(
      "categories",
      "Choose at least one category.",
      "missing-category",
      CHECKLIST_SEVERITIES.BLOCK,
    ));
  }

  if (
    item.series_id &&
    (item.series_number === undefined ||
      item.series_number === null ||
      item.series_number < 1)
  ) {
    findings.push(finding(
      "series.series_number",
      "A series item needs a series number.",
      "missing-series-number",
      CHECKLIST_SEVERITIES.BLOCK,
    ));
  }

  const firstHeading = facts.headings[0];
  let skippedHeading: [number, number] | undefined;
  if (firstHeading !== undefined && firstHeading > 2) {
    skippedHeading = [2, firstHeading];
  } else {
    for (let index = 1; index < facts.headings.length; index += 1) {
      const previous = facts.headings[index - 1]!;
      const current = facts.headings[index]!;
      if (current > previous + 1) {
        skippedHeading = [previous, current];
        break;
      }
    }
  }
  if (skippedHeading) {
    findings.push(finding(
      "description",
      `Heading level jumps from h${skippedHeading[0]} to h${skippedHeading[1]}.`,
      "heading-skip",
      CHECKLIST_SEVERITIES.WARN,
    ));
  }

  const slug = normalizedSlug(item.slug);
  if (slug) {
    const knownSlugs = new Set(
      (context.knownItemSlugs ?? []).map((value) => value.toLowerCase()),
    );
    if (knownSlugs.has(slug)) {
      findings.push(finding(
        "seo.slug",
        `The URL slug “${slug}” is already used by another item.`,
        "slug-collision",
        CHECKLIST_SEVERITIES.BLOCK,
      ));
    }
  }

  const broken = brokenLink(facts.links, context.knownPaths);
  if (broken) {
    findings.push(finding(
      "description",
      `The internal link “${broken}” does not resolve.`,
      "broken-internal-link",
      CHECKLIST_SEVERITIES.BLOCK,
    ));
  }

  if (facts.images.some((image) =>
    image.alt === null || (image.alt !== "" && image.alt.trim() === ""))) {
    findings.push(finding(
      "description",
      "An image is missing alternative text.",
      "missing-image-alt",
      CHECKLIST_SEVERITIES.BLOCK,
    ));
  }

  const placeholder = placeholderPhrase(facts.lines.join("\n"));
  if (placeholder) {
    findings.push(finding(
      "description",
      `Placeholder text “${placeholder}” is still in the body.`,
      "placeholder-text",
      CHECKLIST_SEVERITIES.BLOCK,
    ));
  }

  if (
    item.pub_date_ms !== undefined &&
    Number.isFinite(item.pub_date_ms) &&
    item.pub_date_ms > now
  ) {
    findings.push(finding(
      "date_published",
      "The publish date is in the future, so the item will not appear yet.",
      "future-publish-date",
      CHECKLIST_SEVERITIES.WARN,
    ));
  }

  return [
    ...findings.filter(({severity}) => severity === CHECKLIST_SEVERITIES.BLOCK),
    ...findings.filter(({severity}) => severity === CHECKLIST_SEVERITIES.WARN),
  ];
}

export function blockingFindings(
  findings: readonly ChecklistFinding[],
): ChecklistFinding[] {
  return findings.filter(({severity}) =>
    severity === CHECKLIST_SEVERITIES.BLOCK);
}
