import {
  houseStyleFromStored,
  normalizeHouseStyle,
  type HouseStyle,
  type HouseStyleInput,
} from "@/shared/HouseStyle";
import type {
  ChecklistRule,
  ChecklistStyleException,
} from "@/shared/PrePublishChecklist";

/**
 * House style is site-wide configuration, so there is exactly one row. A
 * missing row is not an error: it means every optional convention is unset and
 * quote style is curly, which is the state of an existing archive before the
 * author configures anything.
 */

interface HouseStyleRow extends Record<string, unknown> {
  dash_style: string | null;
  date_format: string | null;
  heading_capitalization: string | null;
  number_style: string | null;
  quote_style: string | null;
  serial_comma: string | null;
  spelling_variant: string | null;
}

function rowFromDb(database: D1Database): Promise<HouseStyleRow | null> {
  return database.prepare(
    "SELECT spelling_variant, quote_style, dash_style, serial_comma, " +
      "number_style, heading_capitalization, date_format " +
      "FROM house_style WHERE id = 1",
  ).first<HouseStyleRow>();
}

function styleFromRow(row: HouseStyleRow | null): HouseStyle {
  return houseStyleFromStored({
    dashStyle: row?.dash_style,
    dateFormat: row?.date_format,
    headingCapitalization: row?.heading_capitalization,
    numberStyle: row?.number_style,
    quoteStyle: row?.quote_style,
    serialComma: row?.serial_comma,
    spellingVariant: row?.spelling_variant,
  });
}

export async function getHouseStyle(
  database: D1Database,
): Promise<HouseStyle> {
  return styleFromRow(await rowFromDb(database));
}

/**
 * Save one or more conventions. An omitted key keeps its saved value, so an
 * older tab cannot clear a convention it never rendered; an explicit null or
 * empty string clears it. The whole merged result is validated once, so an
 * invalid combination cannot be half-written.
 */
export async function saveHouseStyle(
  database: D1Database,
  input: HouseStyleInput,
): Promise<HouseStyle> {
  const current = await getHouseStyle(database);
  const merged: HouseStyleInput = {
    dashStyle: input.dashStyle === undefined ? current.dashStyle : input.dashStyle,
    dateFormat: input.dateFormat === undefined
      ? current.dateFormat
      : input.dateFormat,
    headingCapitalization: input.headingCapitalization === undefined
      ? current.headingCapitalization
      : input.headingCapitalization,
    numberStyle: input.numberStyle === undefined
      ? current.numberStyle
      : input.numberStyle,
    quoteStyle: input.quoteStyle === undefined
      ? current.quoteStyle
      : input.quoteStyle,
    serialComma: input.serialComma === undefined
      ? current.serialComma
      : input.serialComma,
    spellingVariant: input.spellingVariant === undefined
      ? current.spellingVariant
      : input.spellingVariant,
  };
  const style = normalizeHouseStyle(merged);
  await database.prepare(`
    INSERT INTO house_style (
      id, spelling_variant, quote_style, dash_style, serial_comma,
      number_style, heading_capitalization, date_format, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (id) DO UPDATE SET
      spelling_variant = excluded.spelling_variant,
      quote_style = excluded.quote_style,
      dash_style = excluded.dash_style,
      serial_comma = excluded.serial_comma,
      number_style = excluded.number_style,
      heading_capitalization = excluded.heading_capitalization,
      date_format = excluded.date_format,
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    style.spellingVariant,
    style.quoteStyle,
    style.dashStyle,
    style.serialComma,
    style.numberStyle,
    style.headingCapitalization,
    style.dateFormat,
  ).run();
  // The proofreading dictionary and the house-style check share one
  // user-facing spelling variant. If the AI settings row exists, mirror the
  // choice into it; with no row, getProofreadingSettings falls back to this
  // value instead.
  if (input.spellingVariant !== undefined && style.spellingVariant) {
    await database.prepare(
      "UPDATE ai_settings SET spelling_variant = ? WHERE id = 1",
    ).bind(style.spellingVariant).run();
  }
  return style;
}

interface StyleExceptionRow extends Record<string, unknown> {
  context: string;
  field: string;
  original: string;
  rule: string;
}

export async function listStyleExceptions(
  database: D1Database,
  itemId: string,
): Promise<ChecklistStyleException[]> {
  const result = await database.prepare(
    "SELECT field, rule, original, context FROM style_exceptions " +
      "WHERE item_id = ? ORDER BY created_at, id",
  ).bind(itemId).all<StyleExceptionRow>();
  return result.results.map((row) => ({
    context: row.context,
    field: row.field as ChecklistStyleException["field"],
    original: row.original,
    rule: row.rule as ChecklistRule,
  }));
}

/** Remember one allowed occurrence for one item. A repeated click is harmless. */
export async function recordStyleException(
  database: D1Database,
  itemId: string,
  exception: ChecklistStyleException,
): Promise<void> {
  await database.prepare(`
    INSERT INTO style_exceptions (item_id, field, rule, original, context)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (item_id, field, rule, original, context) DO NOTHING
  `).bind(
    itemId,
    exception.field,
    exception.rule,
    exception.original,
    exception.context,
  ).run();
}
