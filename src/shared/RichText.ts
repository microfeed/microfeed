import {
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes,
} from "parse5";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

/**
 * One allowlist for every stored rich-text field. Newly written items and
 * Pages pass through `sanitizeRichTextHtml`; the stored result is trusted on
 * read, so the public render paths, JSON Feed, and RSS do not sanitise again.
 * Existing rows are sanitised the next time they are written.
 */

const ALLOWED_TAGS = new Set([
  "a",
  "abbr",
  "article",
  "b",
  "blockquote",
  "br",
  "caption",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "iframe",
  "img",
  "ins",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "section",
  "small",
  "source",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "u",
  "ul",
  "video",
]);

/**
 * These elements are removed with their subtree. Keeping their text would turn
 * script or stylesheet source into visible content, and foreign content such as
 * SVG can smuggle executable markup.
 */
const DROPPED_TAGS = new Set([
  "applet",
  "base",
  "embed",
  "frame",
  "frameset",
  "link",
  "math",
  "meta",
  "noembed",
  "noframes",
  "noscript",
  "object",
  "plaintext",
  "script",
  "style",
  "svg",
  "template",
  "title",
  "xmp",
]);

const GLOBAL_ATTRIBUTES = new Set(["class", "dir", "lang", "role", "style", "title"]);

const TAG_ATTRIBUTES: Record<string, Set<string>> = {
  a: new Set(["href", "hreflang", "rel", "target", "type"]),
  blockquote: new Set(["cite"]),
  col: new Set(["span", "width"]),
  colgroup: new Set(["span"]),
  del: new Set(["cite", "datetime"]),
  img: new Set([
    "alt",
    "decoding",
    "fetchpriority",
    "height",
    "loading",
    "src",
    "width",
  ]),
  ins: new Set(["cite", "datetime"]),
  iframe: new Set([
    "allow",
    "allowfullscreen",
    "frameborder",
    "height",
    "loading",
    "referrerpolicy",
    "src",
    "width",
  ]),
  li: new Set(["value"]),
  ol: new Set(["reversed", "start", "type"]),
  q: new Set(["cite"]),
  source: new Set(["media", "src", "type"]),
  td: new Set(["colspan", "rowspan"]),
  th: new Set(["colspan", "rowspan", "scope"]),
  time: new Set(["datetime"]),
  video: new Set([
    "controls",
    "height",
    "loop",
    "muted",
    "playsinline",
    "poster",
    "preload",
    "src",
    "width",
  ]),
};

const LINK_SCHEMES = new Set(["http:", "https:", "mailto:", "tel:"]);
const MEDIA_SCHEMES = new Set(["http:", "https:"]);
const REL_TOKENS = new Set([
  "external",
  "nofollow",
  "noopener",
  "noreferrer",
  "sponsored",
  "ugc",
]);

const STYLE_PROPERTY_PATTERN =
  /^(?:--resize-width|(?:background(?:-[a-z]+)?|border(?:-[a-z]+)*|box-shadow|box-sizing|clear|color|column-gap|display|float|font(?:-[a-z]+)?|gap|height|letter-spacing|line-height|margin(?:-[a-z]+)?|max-height|max-width|min-height|min-width|object-fit|object-position|opacity|outline(?:-[a-z]+)?|overflow-wrap|padding(?:-[a-z]+)?|row-gap|text-align|text-decoration(?:-[a-z]+)?|text-indent|text-transform|vertical-align|white-space|width|word-break|word-spacing|aspect-ratio))$/u;
const UNSAFE_STYLE_VALUE =
  /(?:url\s*\(|image(?:-set)?\s*\(|expression\s*\(|javascript\s*:|@import|\/\*|\\|[<>])/iu;

function isElement(node: ChildNode): node is Element {
  return "tagName" in node;
}

function sanitizeStyle(value: string): string | null {
  const declarations: string[] = [];
  for (const declaration of value.split(";")) {
    const trimmed = declaration.trim();
    if (!trimmed) continue;
    const separator = trimmed.indexOf(":");
    if (separator < 1) continue;
    const property = trimmed.slice(0, separator).trim().toLowerCase();
    const propertyValue = trimmed.slice(separator + 1).trim();
    if (
      !propertyValue ||
      !STYLE_PROPERTY_PATTERN.test(property) ||
      UNSAFE_STYLE_VALUE.test(propertyValue)
    ) {
      continue;
    }
    declarations.push(`${property}: ${propertyValue}`);
  }
  return declarations.length > 0 ? declarations.join("; ") : null;
}

/**
 * Removes whitespace and control characters before reading a scheme so that
 * `java\nscript:` and `java\tscript:` are recognised as the same scheme.
 */
function schemeOf(value: string): string | null {
  const compact = value.replace(/[\u0000-\u0020\u007f-\u009f\s]+/gu, "");
  const match = /^([a-z][a-z0-9+.-]*):/iu.exec(compact);
  return match ? `${match[1]!.toLowerCase()}:` : null;
}

function safeLinkUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const scheme = schemeOf(trimmed);
  return scheme === null || LINK_SCHEMES.has(scheme) ? trimmed : null;
}

function safeMediaUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const scheme = schemeOf(trimmed);
  return scheme === null || MEDIA_SCHEMES.has(scheme) ? trimmed : null;
}

function safeIframeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!/^https:\/\//iu.test(trimmed.replace(/[\u0000-\u0020]+/gu, ""))) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    if (
      url.protocol !== "https:" ||
      !url.hostname ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function safeRel(value: string): string | null {
  const tokens = value
    .toLowerCase()
    .split(/\s+/u)
    .filter((token) => REL_TOKENS.has(token));
  return tokens.length > 0 ? tokens.join(" ") : null;
}

function allowedAttributesFor(tag: string): Set<string> {
  return TAG_ATTRIBUTES[tag] ?? new Set();
}

function sanitizeAttribute(
  tag: string,
  name: string,
  value: string,
): string | null {
  if (name.startsWith("data-") || name.startsWith("aria-")) {
    return value;
  }
  if (GLOBAL_ATTRIBUTES.has(name)) {
    return name === "style" ? sanitizeStyle(value) : value;
  }
  if (!allowedAttributesFor(tag).has(name)) {
    return null;
  }

  switch (name) {
    case "cite":
    case "href":
      return safeLinkUrl(value);
    case "src":
      return tag === "iframe" ? safeIframeUrl(value) : safeMediaUrl(value);
    case "poster":
      return safeMediaUrl(value);
    case "rel":
      return safeRel(value);
    case "target":
      return value === "_blank" || value === "_self" ? value : null;
    case "loading":
      return value === "lazy" || value === "eager" ? value : null;
    case "decoding":
      return value === "async" || value === "sync" || value === "auto"
        ? value
        : null;
    case "fetchpriority":
      return value === "high" || value === "low" || value === "auto"
        ? value
        : null;
    case "preload":
      return value === "none" || value === "metadata" || value === "auto"
        ? value
        : null;
    default:
      return value;
  }
}

function sanitizeAttributes(element: Element, tag: string): void {
  const attrs = [];
  for (const attribute of element.attrs) {
    const value = sanitizeAttribute(tag, attribute.name, attribute.value);
    if (value !== null) {
      attrs.push({name: attribute.name, value});
    }
  }
  element.attrs = attrs;

  if (tag === "a" && element.attrs.some(({name}) => name === "target")) {
    const target = element.attrs.find(({name}) => name === "target");
    if (target?.value === "_blank") {
      const rel = element.attrs.find(({name}) => name === "rel");
      const tokens = new Set((rel?.value ?? "").split(/\s+/u).filter(Boolean));
      tokens.add("noopener");
      tokens.add("noreferrer");
      if (rel) {
        rel.value = Array.from(tokens).join(" ");
      } else {
        element.attrs.push({
          name: "rel",
          value: Array.from(tokens).join(" "),
        });
      }
    }
  }
}

function sanitizeChildren(parent: ParentNode): void {
  const childNodes: ChildNode[] = [];
  for (const child of parent.childNodes) {
    childNodes.push(...sanitizeNode(child));
  }
  // An unwrapped element's children keep a stale parentNode, and parse5
  // serialises raw-text parents (script, xmp, plaintext, and similar) without
  // escaping. Reparent every kept node so escaping follows its new parent.
  for (const child of childNodes) child.parentNode = parent;
  parent.childNodes = childNodes;
}

function sanitizeNode(node: ChildNode): ChildNode[] {
  if (node.nodeName === "#text") return [node];
  if (node.nodeName === "#comment" || node.nodeName === "#documentType") {
    return [];
  }
  if (!isElement(node)) return [];

  const tag = node.tagName.toLowerCase();
  if (DROPPED_TAGS.has(tag)) return [];

  sanitizeChildren(node);

  if (!ALLOWED_TAGS.has(tag)) {
    return [...node.childNodes];
  }

  sanitizeAttributes(node, tag);

  if (tag === "iframe") {
    if (!node.attrs.some(({name}) => name === "src")) return [];
    node.childNodes = [];
  }
  if (tag === "img" && !node.attrs.some(({name}) => name === "src")) {
    return [];
  }
  if (
    tag === "source" && !node.attrs.some(({name}) => name === "src")
  ) {
    return [];
  }
  if (
    tag === "video" &&
    !node.attrs.some(({name}) => name === "src") &&
    !node.childNodes.some((child) =>
      isElement(child) && child.tagName.toLowerCase() === "source"
    )
  ) {
    return [];
  }

  return [node];
}

export function sanitizeRichTextHtml(value: unknown): string {
  const html = typeof value === "string" ? value : String(value ?? "");
  if (!html) return "";
  const fragment = parseFragment(html);
  sanitizeChildren(fragment);
  return serialize(fragment);
}
