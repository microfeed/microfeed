/**
 * House style is the author's mechanical conventions, stored once as typed
 * settings. It is deliberately separate from the AI connection: every rule here
 * is deterministic, so it works with no model configured and costs nothing to
 * run. A convention that has never been chosen is `null`, which means the rule
 * does not run at all; that is what keeps an existing archive unchanged until
 * the author opts into a convention.
 *
 * Quote style is the one exception: curly quotes are the established default
 * and the pre-publish checklist already reported straight quotes before this
 * setting existed. Keeping `curly` as the default preserves that behaviour
 * instead of silently dropping a finding the author already relies on.
 */

export const HOUSE_STYLE_CONVENTIONS = [
  "spellingVariant",
  "quoteStyle",
  "dashStyle",
  "serialComma",
  "numberStyle",
  "headingCapitalization",
  "dateFormat",
] as const;
export type HouseStyleConvention = typeof HOUSE_STYLE_CONVENTIONS[number];

/** Checklist rule ids the conventions produce. One rule per convention. */
export const HOUSE_STYLE_RULES = {
  dashStyle: "dash-style",
  dateFormat: "date-format",
  headingCapitalization: "heading-capitalization",
  numberStyle: "number-style",
  quoteStyle: "quote-style",
  serialComma: "serial-comma",
  spellingVariant: "spelling-variant",
} as const;

/** The rule ids an allowed exception may name, in convention order. */
export const HOUSE_STYLE_RULE_IDS = [
  HOUSE_STYLE_RULES.spellingVariant,
  HOUSE_STYLE_RULES.quoteStyle,
  HOUSE_STYLE_RULES.dashStyle,
  HOUSE_STYLE_RULES.serialComma,
  HOUSE_STYLE_RULES.numberStyle,
  HOUSE_STYLE_RULES.headingCapitalization,
  HOUSE_STYLE_RULES.dateFormat,
] as const;

export const QUOTE_STYLES = ["curly", "straight"] as const;
export type QuoteStyle = typeof QUOTE_STYLES[number];

export const DASH_STYLES = ["em", "en", "hyphen"] as const;
export type DashStyle = typeof DASH_STYLES[number];

export const SERIAL_COMMA_STYLES = ["always", "never"] as const;
export type SerialCommaStyle = typeof SERIAL_COMMA_STYLES[number];

export const NUMBER_STYLES = ["words", "digits"] as const;
export type NumberStyle = typeof NUMBER_STYLES[number];

export const HEADING_CAPITALIZATIONS = ["title", "sentence"] as const;
export type HeadingCapitalization = typeof HEADING_CAPITALIZATIONS[number];

export const DATE_FORMATS = ["us", "uk", "iso"] as const;
export type DateFormat = typeof DATE_FORMATS[number];

/** The same two variants the proofreading dictionary offers. */
export const HOUSE_STYLE_SPELLING_VARIANTS = ["us", "uk"] as const;
export type HouseStyleSpellingVariant =
  typeof HOUSE_STYLE_SPELLING_VARIANTS[number];

export interface HouseStyle {
  dashStyle: DashStyle | null;
  dateFormat: DateFormat | null;
  headingCapitalization: HeadingCapitalization | null;
  numberStyle: NumberStyle | null;
  quoteStyle: QuoteStyle;
  serialComma: SerialCommaStyle | null;
  spellingVariant: HouseStyleSpellingVariant | null;
}

export const HOUSE_STYLE_DEFAULTS: HouseStyle = {
  dashStyle: null,
  dateFormat: null,
  headingCapitalization: null,
  numberStyle: null,
  quoteStyle: "curly",
  serialComma: null,
  spellingVariant: null,
};

export const HOUSE_STYLE_CONVENTION_LABELS: Record<
  HouseStyleConvention,
  string
> = {
  dashStyle: "Dash style",
  dateFormat: "Date format",
  headingCapitalization: "Heading capitalization",
  numberStyle: "Number style",
  quoteStyle: "Quote style",
  serialComma: "Serial comma",
  spellingVariant: "Spelling variant",
};

export const HOUSE_STYLE_VALUE_LABELS: {
  [K in HouseStyleConvention]: Record<
    NonNullable<HouseStyle[K]>,
    string
  >;
} = {
  dashStyle: {
    em: "Em dash (—)",
    en: "En dash (–)",
    hyphen: "Hyphen (-)",
  },
  dateFormat: {
    iso: "ISO 8601 (2026-12-03)",
    uk: "Day month year (3 December 2026)",
    us: "Month day, year (December 3, 2026)",
  },
  headingCapitalization: {
    sentence: "Sentence case",
    title: "Title case",
  },
  numberStyle: {
    digits: "Digits (1–9)",
    words: "Words (one–nine)",
  },
  quoteStyle: {
    curly: "Curly (“ ”)",
    straight: "Straight (\" \")",
  },
  serialComma: {
    always: "Always (a, b, and c)",
    never: "Never (a, b and c)",
  },
  spellingVariant: {
    uk: "UK English",
    us: "US English",
  },
};

/** Options the settings page renders, in a stable order. */
export const HOUSE_STYLE_OPTIONS: {
  [K in HouseStyleConvention]: ReadonlyArray<{
    label: string;
    value: NonNullable<HouseStyle[K]>;
  }>;
} = {
  dashStyle: DASH_STYLES.map((value) => ({
    label: HOUSE_STYLE_VALUE_LABELS.dashStyle[value],
    value,
  })),
  dateFormat: DATE_FORMATS.map((value) => ({
    label: HOUSE_STYLE_VALUE_LABELS.dateFormat[value],
    value,
  })),
  headingCapitalization: HEADING_CAPITALIZATIONS.map((value) => ({
    label: HOUSE_STYLE_VALUE_LABELS.headingCapitalization[value],
    value,
  })),
  numberStyle: NUMBER_STYLES.map((value) => ({
    label: HOUSE_STYLE_VALUE_LABELS.numberStyle[value],
    value,
  })),
  quoteStyle: QUOTE_STYLES.map((value) => ({
    label: HOUSE_STYLE_VALUE_LABELS.quoteStyle[value],
    value,
  })),
  serialComma: SERIAL_COMMA_STYLES.map((value) => ({
    label: HOUSE_STYLE_VALUE_LABELS.serialComma[value],
    value,
  })),
  spellingVariant: HOUSE_STYLE_SPELLING_VARIANTS.map((value) => ({
    label: HOUSE_STYLE_VALUE_LABELS.spellingVariant[value],
    value,
  })),
};

export type HouseStyleInput = Partial<Record<HouseStyleConvention, unknown>>;

/** A client error: the value is not one of the enumerated settings. */
export class HouseStyleValidationError extends Error {}

function optionalChoice<T extends string>(
  value: unknown,
  options: readonly T[],
  label: string,
): T | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "string" && (options as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new HouseStyleValidationError(`Choose a valid value for ${label}.`);
}

/**
 * Validate one save. Absent and empty values clear an optional convention;
 * quote style falls back to curly rather than becoming unset. An unknown value
 * is rejected instead of dropped, so a typo cannot silently disable a rule the
 * author thought they had turned on.
 */
export function normalizeHouseStyle(input: HouseStyleInput): HouseStyle {
  return {
    dashStyle: optionalChoice(
      input.dashStyle,
      DASH_STYLES,
      HOUSE_STYLE_CONVENTION_LABELS.dashStyle,
    ),
    dateFormat: optionalChoice(
      input.dateFormat,
      DATE_FORMATS,
      HOUSE_STYLE_CONVENTION_LABELS.dateFormat,
    ),
    headingCapitalization: optionalChoice(
      input.headingCapitalization,
      HEADING_CAPITALIZATIONS,
      HOUSE_STYLE_CONVENTION_LABELS.headingCapitalization,
    ),
    numberStyle: optionalChoice(
      input.numberStyle,
      NUMBER_STYLES,
      HOUSE_STYLE_CONVENTION_LABELS.numberStyle,
    ),
    quoteStyle: input.quoteStyle === undefined ||
        input.quoteStyle === null ||
        input.quoteStyle === ""
      ? HOUSE_STYLE_DEFAULTS.quoteStyle
      : optionalChoice(
        input.quoteStyle,
        QUOTE_STYLES,
        HOUSE_STYLE_CONVENTION_LABELS.quoteStyle,
      )!,
    serialComma: optionalChoice(
      input.serialComma,
      SERIAL_COMMA_STYLES,
      HOUSE_STYLE_CONVENTION_LABELS.serialComma,
    ),
    spellingVariant: optionalChoice(
      input.spellingVariant,
      HOUSE_STYLE_SPELLING_VARIANTS,
      HOUSE_STYLE_CONVENTION_LABELS.spellingVariant,
    ),
  };
}

/**
 * A stored row is trusted only as far as it could have passed
 * `normalizeHouseStyle`. A hand-edited or restored invalid value falls back to
 * the default for that convention instead of breaking every item.
 */
export function houseStyleFromStored(
  row: Partial<Record<keyof HouseStyle, unknown>> | null | undefined,
): HouseStyle {
  const read = <T extends string>(
    value: unknown,
    options: readonly T[],
    fallback: T | null,
  ): T | null => typeof value === "string" &&
      (options as readonly string[]).includes(value)
    ? value as T
    : fallback;
  return {
    dashStyle: read(row?.dashStyle, DASH_STYLES, null),
    dateFormat: read(row?.dateFormat, DATE_FORMATS, null),
    headingCapitalization: read(
      row?.headingCapitalization,
      HEADING_CAPITALIZATIONS,
      null,
    ),
    numberStyle: read(row?.numberStyle, NUMBER_STYLES, null),
    quoteStyle: read(
      row?.quoteStyle,
      QUOTE_STYLES,
      HOUSE_STYLE_DEFAULTS.quoteStyle,
    )!,
    serialComma: read(row?.serialComma, SERIAL_COMMA_STYLES, null),
    spellingVariant: read(
      row?.spellingVariant,
      HOUSE_STYLE_SPELLING_VARIANTS,
      null,
    ),
  };
}

/** True when a convention has been chosen and should produce findings. */
export function houseStyleConventionConfigured(
  style: HouseStyle,
  convention: HouseStyleConvention,
): boolean {
  if (convention === "quoteStyle") return true;
  return style[convention] !== null;
}
