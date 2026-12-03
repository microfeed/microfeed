import {
  occurrenceKey,
  STYLE_MAX_FIX_CHARACTERS,
  styleExceptionKey,
  type ChecklistFinding,
  type ChecklistStyleException,
} from "./ChecklistFindings";
import {
  HOUSE_STYLE_RULES,
  HOUSE_STYLE_VALUE_LABELS,
  type DashStyle,
  type DateFormat,
  type HeadingCapitalization,
  type HouseStyle,
  type HouseStyleConvention,
  type HouseStyleSpellingVariant,
  type NumberStyle,
  type QuoteStyle,
  type SerialCommaStyle,
} from "./HouseStyle";
import {isRangeExcluded, quotedRangesInText} from "./Proofreading";

/**
 * Deterministic house-style rules. This module is pure: it receives already
 * extracted prose and the author's typed conventions, and returns discrete
 * findings. It never reads the network, the database, or React state.
 *
 * Every finding names the convention that produced it and, where the
 * replacement is mechanical, carries the exact text substitution. Rules that
 * need judgement (heading capitalization, serial comma) report only.
 */

type HouseStyleField = "description" | "title";

export interface HouseStyleSource {
  /** Prose from the body, with code and markup removed. */
  body: string;
  headings: ReadonlyArray<{level: number; text: string}>;
  title: string;
}

interface Span {
  end: number;
  original: string;
  replacement: string;
  start: number;
}

/** Numbers each occurrence of an original so identical spans stay distinct. */
function ordinalTracker(): (original: string) => number {
  const counts = new Map<string, number>();
  return (original) => {
    const ordinal = counts.get(original) ?? 0;
    counts.set(original, ordinal + 1);
    return ordinal;
  };
}

function quoteReplacement(
  inner: string,
  expected: QuoteStyle,
  kind: "double" | "single",
): string {
  if (expected === "curly") {
    // Only apostrophes inside a word change here; a nested quotation is left
    // for the next pass rather than being closed the wrong way.
    const converted = inner.replace(/(\p{L})'(\p{L})/gu, "$1’$2");
    return kind === "double" ? `“${converted}”` : `‘${converted}’`;
  }
  const converted = inner.replace(/(\p{L})[‘’](\p{L})/gu, "$1'$2");
  return kind === "double" ? `"${converted}"` : `'${converted}'`;
}

/**
 * Pair straight quotes when curly style is expected, or curly quotes when
 * straight style is expected. An unmatched mark — an inch mark or a lone
 * quote — is left alone rather than guessed at, because the safe failure is to
 * under-report.
 */
function doubleQuoteSpans(text: string, expected: QuoteStyle): Span[] {
  const sameCharacter = expected === "curly";
  const open = expected === "curly" ? '"' : "“";
  const close = expected === "curly" ? '"' : "”";
  const spans: Span[] = [];
  const stack: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? "";
    if (character !== open && character !== close) continue;
    const previous = text[index - 1] ?? "";
    const next = text[index + 1] ?? "";
    if (sameCharacter) {
      if (stack.length === 0) {
        // An inch mark follows a letter or digit; an opening quote does not.
        if (!next || /\s/u.test(next) || /[\p{L}\p{N}]/u.test(previous)) {
          continue;
        }
        stack.push(index);
        continue;
      }
      if (!previous || /\s/u.test(previous)) continue;
      const start = stack.pop()!;
      const inner = text.slice(start + 1, index);
      spans.push({
        end: index + 1,
        original: text.slice(start, index + 1),
        replacement: quoteReplacement(inner, expected, "double"),
        start,
      });
      continue;
    }
    if (character === open) {
      if (next && !/\s/u.test(next)) stack.push(index);
      continue;
    }
    if (stack.length === 0) continue;
    const start = stack.pop()!;
    const inner = text.slice(start + 1, index);
    spans.push({
      end: index + 1,
      original: text.slice(start, index + 1),
      replacement: quoteReplacement(inner, expected, "double"),
      start,
    });
  }
  return spans;
}

function singleQuoteSpans(
  text: string,
  expected: QuoteStyle,
  occupied: readonly Span[],
): Span[] {
  const inOccupied = (index: number) =>
    occupied.some((span) => index >= span.start && index < span.end);

  // An apostrophe sits between two letters: `It's`, `don't`. The whole word is
  // the substitution, so a fix for `It's` cannot also rewrite `that's`.
  const apostrophes: Span[] = [];
  const apostrophePattern = expected === "curly"
    ? /([\p{L}\p{M}]+)'([\p{L}\p{M}]+)/gu
    : /([\p{L}\p{M}]+)’([\p{L}\p{M}]+)/gu;
  for (const match of text.matchAll(apostrophePattern)) {
    if (match.index === undefined) continue;
    const index = match.index + match[1]!.length;
    if (inOccupied(index)) continue;
    const apostrophe = match[0].slice(
      match[1]!.length,
      match[1]!.length + 1,
    );
    apostrophes.push({
      end: match.index + match[0].length,
      original: match[0],
      replacement: match[0].replace(
        apostrophe,
        expected === "curly" ? "’" : "'",
      ),
      start: match.index,
    });
  }

  const taken = (index: number) =>
    inOccupied(index) ||
    apostrophes.some((span) => index >= span.start && index < span.end);

  const sameCharacter = expected === "curly";
  const open = expected === "curly" ? "'" : "‘";
  const close = expected === "curly" ? "'" : "’";
  const spans: Span[] = [];
  const stack: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? "";
    if (character !== open && character !== close) continue;
    if (taken(index)) continue;
    const previous = text[index - 1] ?? "";
    const next = text[index + 1] ?? "";
    if (sameCharacter) {
      if (stack.length === 0) {
        if (!next || /\s/u.test(next) || /[\p{L}\p{M}]/u.test(previous)) {
          continue;
        }
        stack.push(index);
        continue;
      }
      if (!previous || /\s/u.test(previous)) continue;
      const start = stack.pop()!;
      const inner = text.slice(start + 1, index);
      spans.push({
        end: index + 1,
        original: text.slice(start, index + 1),
        replacement: quoteReplacement(inner, expected, "single"),
        start,
      });
      continue;
    }
    if (character === open) {
      if (next && !/\s/u.test(next)) stack.push(index);
      continue;
    }
    if (stack.length === 0) continue;
    const start = stack.pop()!;
    const inner = text.slice(start + 1, index);
    spans.push({
      end: index + 1,
      original: text.slice(start, index + 1),
      replacement: quoteReplacement(inner, expected, "single"),
      start,
    });
  }
  return [...spans, ...apostrophes];
}

function outermost(spans: readonly Span[]): Span[] {
  const sorted = [...spans].sort((left, right) =>
    left.start - right.start || right.end - left.end
  );
  const kept: Span[] = [];
  for (const span of sorted) {
    if (kept.some((entry) => span.start < entry.end && entry.start < span.end)) {
      continue;
    }
    kept.push(span);
  }
  return kept;
}

function findingFor(
  text: string,
  field: HouseStyleField,
  convention: HouseStyleConvention,
  start: number,
  ordinal: number,
  original: string,
  message: string,
  replacement?: string,
): ChecklistFinding {
  return {
    convention,
    exceptionKey: {
      context: occurrenceKey(text, start, original.length, ordinal),
      original: styleExceptionKey(original),
    },
    field,
    ...(replacement === undefined || original.length > STYLE_MAX_FIX_CHARACTERS
      ? {}
      : {fix: {ordinal, original, replacement}}),
    message,
    rule: HOUSE_STYLE_RULES[convention],
    severity: "warn",
  };
}

function quoteViolations(
  text: string,
  field: HouseStyleField,
  expected: QuoteStyle,
): ChecklistFinding[] {
  if (!text) return [];
  const double = doubleQuoteSpans(text, expected);
  const single = singleQuoteSpans(text, expected, double);
  const message = expected === "curly"
    ? "Use curly quotes instead of straight ones."
    : "Use straight quotes instead of curly ones.";
  const nextOrdinal = ordinalTracker();
  return outermost([...double, ...single]).map((span) =>
    findingFor(
      text,
      field,
      "quoteStyle",
      span.start,
      nextOrdinal(span.original),
      span.original,
      message,
      span.replacement,
    )
  );
}

const DASH_LABELS = {
  em: "em dash (—)",
  en: "en dash (–)",
  hyphen: "hyphen (-)",
} as const;

function dashViolations(
  text: string,
  field: HouseStyleField,
  expected: DashStyle,
): ChecklistFinding[] {
  const expectedCharacter = expected === "em"
    ? "—"
    : expected === "en"
      ? "–"
      : "-";
  const quoted = quotedRangesInText(text);
  const nextOrdinal = ordinalTracker();
  const violations: ChecklistFinding[] = [];
  for (const match of text.matchAll(/[ \t]*[–—][ \t]*|[ \t]+-[ \t]+/gu)) {
    if (match.index === undefined) continue;
    const original = match[0];
    const ordinal = nextOrdinal(original);
    if (isRangeExcluded(quoted, match.index, match.index + original.length)) {
      continue;
    }
    const characterIndex = original.search(/[–—-]/u);
    if (characterIndex < 0) continue;
    const character = original[characterIndex]!;
    if (character === expectedCharacter) continue;
    // A numeric range (`2020–2021` or `2020 – 2021`) is typography, not a
    // dash convention, so look past any spaces around the dash.
    let beforeIndex = match.index + characterIndex - 1;
    while (beforeIndex >= 0 && /[ \t]/u.test(text[beforeIndex] ?? "")) {
      beforeIndex -= 1;
    }
    let afterIndex = match.index + characterIndex + 1;
    while (afterIndex < text.length && /[ \t]/u.test(text[afterIndex] ?? "")) {
      afterIndex += 1;
    }
    const before = text[beforeIndex] ?? "";
    const after = text[afterIndex] ?? "";
    if (/\d/u.test(before) && /\d/u.test(after)) continue;
    // `--` and `---` are Markdown or deliberate repeated marks.
    if (/[–—-]/u.test(before) || /[–—-]/u.test(after)) continue;
    const leading = original.match(/^[ \t]*/u)?.[0] ?? "";
    const trailing = original.match(/[ \t]*$/u)?.[0] ?? "";
    violations.push(findingFor(
      text,
      field,
      "dashStyle",
      match.index,
      ordinal,
      original,
      `Use ${expected === "hyphen" ? "a" : "an"} ${DASH_LABELS[expected]} instead of this dash.`,
      `${leading}${expectedCharacter}${trailing}`,
    ));
  }
  return violations;
}

function serialCommaViolations(
  text: string,
  field: HouseStyleField,
  expected: SerialCommaStyle,
): ChecklistFinding[] {
  const pattern = expected === "always"
    ? /\b([a-z][a-z'’-]*),\s+([a-z][a-z'’-]*)\s+(and|or)\s+([a-z][a-z'’-]*)\b/gu
    : /\b([a-z][a-z'’-]*),\s+([a-z][a-z'’-]*),\s+(and|or)\s+([a-z][a-z'’-]*)\b/gu;
  const quoted = quotedRangesInText(text);
  const nextOrdinal = ordinalTracker();
  const violations: ChecklistFinding[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match.index === undefined) continue;
    const ordinal = nextOrdinal(match[0]);
    if (isRangeExcluded(quoted, match.index, match.index + match[0].length)) {
      continue;
    }
    const conjunction = match[3] ?? "and";
    violations.push(findingFor(
      text,
      field,
      "serialComma",
      match.index,
      ordinal,
      match[0],
      expected === "always"
        ? `Use a serial comma before “${conjunction}”.`
        : `Remove the serial comma before “${conjunction}”.`,
    ));
  }
  return violations;
}

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
] as const;

function matchCase(original: string, replacement: string): string {
  if (original.length > 1 && original === original.toUpperCase()) {
    return replacement.toUpperCase();
  }
  return original[0] === original[0]?.toUpperCase()
    ? replacement[0]!.toUpperCase() + replacement.slice(1)
    : replacement;
}

function numberViolations(
  text: string,
  field: HouseStyleField,
  expected: NumberStyle,
  dateSpans: readonly DateMatch[],
): ChecklistFinding[] {
  const quoted = quotedRangesInText(text);
  const nextOrdinal = ordinalTracker();
  const violations: ChecklistFinding[] = [];
  const inDate = (start: number, end: number) =>
    dateSpans.some((span) => start >= span.start && end <= span.end);
  const skipContext = (start: number, end: number) => {
    const before = text[start - 1] ?? "";
    const after = text[end] ?? "";
    if (/[0-9.,:/%$#–—-]/u.test(before) || /[0-9.,:/%$#–—-]/u.test(after)) {
      return true;
    }
    if (/(?:\bversion|\bchapter|\bpage|\bsection|\broom|\bno\.?|\bnumber)\s+$/iu
      .test(text.slice(Math.max(0, start - 24), start))) {
      return true;
    }
    // A number bound to a month is part of a partial date, which the rule
    // deliberately leaves alone even when the year is absent.
    const monthBefore = new RegExp(`(?:${MONTH_PATTERN})\\s+$`, "iu")
      .test(text.slice(Math.max(0, start - 24), start));
    const monthAfter = new RegExp(`^\\s+(?:${MONTH_PATTERN})\\b`, "iu")
      .test(text.slice(end, end + 24));
    return monthBefore || monthAfter;
  };

  if (expected === "words") {
    for (const match of text.matchAll(/\b([0-9])\b/gu)) {
      if (match.index === undefined) continue;
      const start = match.index;
      const ordinal = nextOrdinal(match[1]!);
      if (
        inDate(start, start + 1) ||
        isRangeExcluded(quoted, start, start + 1) ||
        skipContext(start, start + 1)
      ) {
        continue;
      }
      const digit = Number(match[1]);
      violations.push(findingFor(
        text,
        field,
        "numberStyle",
        start,
        ordinal,
        match[1]!,
        `Write “${NUMBER_WORDS[digit]}” as a word, not a digit.`,
        NUMBER_WORDS[digit],
      ));
    }
    return violations;
  }

  const pattern = new RegExp(
    `\\b(${NUMBER_WORDS.join("|")})\\b`,
    "giu",
  );
  for (const match of text.matchAll(pattern)) {
    if (match.index === undefined) continue;
    const start = match.index;
    const original = match[0];
    const ordinal = nextOrdinal(original);
    if (
      inDate(start, start + original.length) ||
      isRangeExcluded(quoted, start, start + original.length) ||
      skipContext(start, start + original.length)
    ) {
      continue;
    }
    // `one of`, `one another` are pronouns, not counts.
    if (
      original.toLowerCase() === "one" &&
      /^\s+(?:of|another)\b/iu.test(text.slice(start + original.length))
    ) {
      continue;
    }
    const index = NUMBER_WORDS.indexOf(
      original.toLowerCase() as typeof NUMBER_WORDS[number],
    );
    if (index < 0) continue;
    violations.push(findingFor(
      text,
      field,
      "numberStyle",
      start,
      ordinal,
      original,
      `Write “${index}” as a digit, not a word.`,
      String(index),
    ));
  }
  return violations;
}

const TITLE_CASE_SMALL_WORDS = new Set([
  "a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into",
  "nor", "of", "on", "or", "over", "per", "so", "the", "to", "under", "up",
  "via", "with", "yet",
]);

function wordCore(word: string): string {
  return word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function startsLower(word: string): boolean {
  return /^\p{Ll}/u.test(wordCore(word));
}

function startsUpper(word: string): boolean {
  return /^\p{Lu}/u.test(wordCore(word));
}

function headingViolations(
  headings: HouseStyleSource["headings"],
  expected: HeadingCapitalization,
): ChecklistFinding[] {
  const nextOrdinal = ordinalTracker();
  const violations: ChecklistFinding[] = [];
  for (const heading of headings) {
    const text = heading.text.trim();
    if (!text) continue;
    const ordinal = nextOrdinal(text);
    const words = text.split(/\s+/u);
    if (expected === "title") {
      const offending = words.find((word, index) => {
        const core = wordCore(word);
        if (!core || !startsLower(word)) return false;
        if (index === 0) return true;
        if (core.length < 4) return false;
        return !TITLE_CASE_SMALL_WORDS.has(core.toLowerCase());
      });
      if (!offending) continue;
      violations.push(findingFor(
        text,
        "description",
        "headingCapitalization",
        0,
        ordinal,
        text,
        `Capitalize “${wordCore(offending)}” for title case.`,
      ));
      continue;
    }

    const rest = words.slice(1).map(wordCore).filter(Boolean);
    const fullyCapitalized = rest.length >= 2 &&
      rest.every((word) =>
        startsUpper(word) && !(word.length > 1 && word === word.toUpperCase())
      );
    if (!fullyCapitalized) continue;
    violations.push(findingFor(
      text,
      "description",
      "headingCapitalization",
      0,
      ordinal,
      text,
      "Use sentence case for headings.",
    ));
  }
  return violations;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December",
] as const;
const MONTH_INDEX = new Map(
  MONTH_NAMES.map((name, index) => [name.toLowerCase(), index + 1]),
);
const MONTH_PATTERN = MONTH_NAMES.join("|");

interface DateMatch {
  day: number;
  end: number;
  kind: "dmy" | "iso" | "mdy";
  month: number;
  original: string;
  start: number;
  year: number;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

function validDate(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 &&
    day <= daysInMonth(year, month);
}

function detectDates(text: string): DateMatch[] {
  const matches: DateMatch[] = [];
  const mdy = new RegExp(
    `\\b(${MONTH_PATTERN})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`,
    "giu",
  );
  for (const match of text.matchAll(mdy)) {
    if (match.index === undefined) continue;
    const month = MONTH_INDEX.get(match[1]!.toLowerCase()) ?? 0;
    const day = Number(match[2]);
    const year = Number(match[3]);
    if (!validDate(year, month, day)) continue;
    matches.push({
      day,
      end: match.index + match[0].length,
      kind: "mdy",
      month,
      original: match[0],
      start: match.index,
      year,
    });
  }
  const dmy = new RegExp(
    `\\b(\\d{1,2})\\s+(${MONTH_PATTERN})\\s+(\\d{4})\\b`,
    "giu",
  );
  for (const match of text.matchAll(dmy)) {
    if (match.index === undefined) continue;
    const day = Number(match[1]);
    const month = MONTH_INDEX.get(match[2]!.toLowerCase()) ?? 0;
    const year = Number(match[3]);
    if (!validDate(year, month, day)) continue;
    matches.push({
      day,
      end: match.index + match[0].length,
      kind: "dmy",
      month,
      original: match[0],
      start: match.index,
      year,
    });
  }
  for (const match of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/gu)) {
    if (match.index === undefined) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!validDate(year, month, day)) continue;
    matches.push({
      day,
      end: match.index + match[0].length,
      kind: "iso",
      month,
      original: match[0],
      start: match.index,
      year,
    });
  }
  return matches.sort((left, right) => left.start - right.start);
}

function formatDate(match: DateMatch, expected: DateFormat): string {
  const month = MONTH_NAMES[match.month - 1]!;
  if (expected === "us") return `${month} ${match.day}, ${match.year}`;
  if (expected === "uk") return `${match.day} ${month} ${match.year}`;
  return `${match.year}-${String(match.month).padStart(2, "0")}-${
    String(match.day).padStart(2, "0")
  }`;
}

function dateViolations(
  text: string,
  field: HouseStyleField,
  expected: DateFormat,
  dates: readonly DateMatch[],
): ChecklistFinding[] {
  const expectedKind = expected === "us"
    ? "mdy"
    : expected === "uk"
      ? "dmy"
      : "iso";
  const quoted = quotedRangesInText(text);
  const nextOrdinal = ordinalTracker();
  const violations: ChecklistFinding[] = [];
  for (const match of dates) {
    const ordinal = nextOrdinal(match.original);
    if (
      match.kind === expectedKind ||
      isRangeExcluded(quoted, match.start, match.end) ||
      // A date inside a visible URL is part of the address, not prose.
      /[/:]/u.test(text[match.start - 1] ?? "") ||
      /[/:]/u.test(text[match.end] ?? "")
    ) {
      continue;
    }
    violations.push(findingFor(
      text,
      field,
      "dateFormat",
      match.start,
      ordinal,
      match.original,
      `Use the ${HOUSE_STYLE_VALUE_LABELS.dateFormat[expected]} format.`,
      formatDate(match, expected),
    ));
  }
  return violations;
}

/**
 * A deliberately small set of well-established US/UK pairs. The rule
 * under-reports by design: a word that is valid in both variants is not a
 * violation, and the list grows only when a real post needs it.
 */
const VARIANT_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["aluminum", "aluminium"],
  ["analyze", "analyse"],
  ["analyzed", "analysed"],
  ["analyzing", "analysing"],
  ["apologize", "apologise"],
  ["armor", "armour"],
  ["behavior", "behaviour"],
  ["behaviors", "behaviours"],
  ["catalog", "catalogue"],
  ["center", "centre"],
  ["centers", "centres"],
  ["color", "colour"],
  ["colored", "coloured"],
  ["colorful", "colourful"],
  ["colors", "colours"],
  ["defense", "defence"],
  ["dialog", "dialogue"],
  ["emphasize", "emphasise"],
  ["favor", "favour"],
  ["favorite", "favourite"],
  ["favorites", "favourites"],
  ["fiber", "fibre"],
  ["gray", "grey"],
  ["honor", "honour"],
  ["humor", "humour"],
  ["jewelry", "jewellery"],
  ["labor", "labour"],
  ["labeled", "labelled"],
  ["modeling", "modelling"],
  ["neighbor", "neighbour"],
  ["neighbors", "neighbours"],
  ["offense", "offence"],
  ["organize", "organise"],
  ["organized", "organised"],
  ["organizing", "organising"],
  ["organization", "organisation"],
  ["pajamas", "pyjamas"],
  ["plow", "plough"],
  ["realize", "realise"],
  ["realized", "realised"],
  ["recognize", "recognise"],
  ["recognized", "recognised"],
  ["rumor", "rumour"],
  ["skeptical", "sceptical"],
  ["summarize", "summarise"],
  ["theater", "theatre"],
  ["traveled", "travelled"],
  ["traveling", "travelling"],
  ["vapor", "vapour"],
];

const US_TO_UK = new Map(VARIANT_PAIRS);
const UK_TO_US = new Map(VARIANT_PAIRS.map(([us, uk]) => [uk, us]));

function spellingViolations(
  text: string,
  field: HouseStyleField,
  expected: HouseStyleSpellingVariant,
): ChecklistFinding[] {
  const map = expected === "uk" ? US_TO_UK : UK_TO_US;
  const pattern = new RegExp(
    `\\b(${[...map.keys()].join("|")})\\b`,
    "giu",
  );
  const label = expected === "uk" ? "UK" : "US";
  const quoted = quotedRangesInText(text);
  const nextOrdinal = ordinalTracker();
  const violations: ChecklistFinding[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match.index === undefined) continue;
    const original = match[0];
    const ordinal = nextOrdinal(original);
    const replacement = map.get(original.toLowerCase());
    if (!replacement) continue;
    // Quoted material is someone else's text; a house-style spelling rule must
    // not rewrite it.
    if (isRangeExcluded(quoted, match.index, match.index + original.length)) {
      continue;
    }
    const cased = matchCase(original, replacement);
    violations.push(findingFor(
      text,
      field,
      "spellingVariant",
      match.index,
      ordinal,
      original,
      `Use the ${label} spelling “${cased}”.`,
      cased,
    ));
  }
  return violations;
}

export function findHouseStyleViolations(
  source: HouseStyleSource,
  style: HouseStyle,
  exceptions: readonly ChecklistStyleException[] = [],
): ChecklistFinding[] {
  const body = source.body;
  const title = source.title;
  // Date parsing is only needed by the two conventions that look at dates.
  const needsDates = Boolean(style.dateFormat || style.numberStyle);
  const bodyDates = needsDates ? detectDates(body) : [];
  const titleDates = needsDates ? detectDates(title) : [];
  const findings: ChecklistFinding[] = [
    ...quoteViolations(body, "description", style.quoteStyle),
    ...quoteViolations(title, "title", style.quoteStyle),
    ...(style.dashStyle
      ? [
          ...dashViolations(body, "description", style.dashStyle),
          ...dashViolations(title, "title", style.dashStyle),
        ]
      : []),
    ...(style.serialComma
      ? [
          ...serialCommaViolations(body, "description", style.serialComma),
          ...serialCommaViolations(title, "title", style.serialComma),
        ]
      : []),
    ...(style.numberStyle
      ? [
          ...numberViolations(
            body,
            "description",
            style.numberStyle,
            bodyDates,
          ),
          ...numberViolations(title, "title", style.numberStyle, titleDates),
        ]
      : []),
    ...(style.headingCapitalization
      ? headingViolations(source.headings, style.headingCapitalization)
      : []),
    ...(style.dateFormat
      ? [
          ...dateViolations(body, "description", style.dateFormat, bodyDates),
          ...dateViolations(title, "title", style.dateFormat, titleDates),
        ]
      : []),
    ...(style.spellingVariant
      ? [
          ...spellingViolations(body, "description", style.spellingVariant),
          ...spellingViolations(title, "title", style.spellingVariant),
        ]
      : []),
  ];
  return findings.filter((finding) => {
    const key = finding.exceptionKey;
    if (!key) return true;
    return !exceptions.some((exception) =>
      exception.field === finding.field &&
      exception.rule === finding.rule &&
      exception.original === key.original &&
      exception.context === key.context
    );
  });
}
