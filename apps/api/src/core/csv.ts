/**
 * CSV / spreadsheet export safety helpers.
 *
 * B2-006 / B2-016 / B2-025 / B2-035 (Skill 12 — Business Logic):
 * Report exports build CSV/SpreadsheetML/HTML by string concatenation. A cell
 * whose value begins with `=`, `+`, `-`, `@`, TAB or CR is interpreted as a
 * formula by Excel / Google Sheets / LibreOffice — the classic "CSV injection"
 * (a.k.a. formula injection) vector. Every exported cell must be neutralised.
 *
 * The neutralisation strategy is the OWASP-recommended one: prefix a single
 * apostrophe so the spreadsheet treats the value as literal text, then apply
 * RFC-4180 quoting. The apostrophe is not shown by the spreadsheet.
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * B2-003 / B2-018 / B2-026 / B2-034 (Skill 1 — Consistency): a report row is a
 * dynamic, report-shaped record whose columns vary per report. It is named and
 * documented here (instead of a bare `any` scattered across every report
 * builder) so the data boundary is explicit and greppable. The value type stays
 * permissive because report builders legitimately read arbitrary, untyped
 * columns (dates, nested line arrays, status strings) straight from JSONB.
 * Framework-boundary values (the Hono context, the Drizzle tx handle) remain
 * `any` by repo-wide convention.
 */
export type ReportRow = Record<string, any>;

/**
 * Neutralise a single value for safe inclusion in a CSV cell.
 * - `null`/`undefined` → empty string
 * - objects → JSON
 * - leading formula characters → prefixed with `'`
 * - always RFC-4180 quoted (embedded quotes doubled)
 */
export function csvCell(val: unknown): string {
  if (val === null || val === undefined) return '""';
  let str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (FORMULA_PREFIX.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Neutralise a value for safe inclusion in an HTML/SpreadsheetML cell.
 * Escapes the XML/HTML metacharacters and neutralises formula prefixes.
 *
 * The entity strings are built with `String.fromCharCode` so the source file
 * never contains a bare `&`-entity sequence (which some editors/tools mangle).
 */
const AMP = String.fromCharCode(38); // &
const LT = String.fromCharCode(60); // <
const GT = String.fromCharCode(62); // >
const QUOT = String.fromCharCode(34); // "
const APOS = String.fromCharCode(39); // '
const XML_ENTITIES: ReadonlyArray<readonly [RegExp, string]> = [
  [/&/g, `${AMP}amp;`],
  [/</g, `${AMP}lt;`],
  [/>/g, `${AMP}gt;`],
  [/"/g, `${AMP}quot;`],
  [/'/g, `${AMP}#${APOS};`],
];

export function xmlCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (FORMULA_PREFIX.test(str)) str = `'${str}`;
  for (const [pattern, entity] of XML_ENTITIES) str = str.replace(pattern, entity);
  return str;
}
