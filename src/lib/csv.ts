/**
 * CSV as RFC 4180 describes it (CRLF rows, fields quoted when needed), with
 * a byte order mark so Excel opens UTF-8 Arabic text instead of mojibake.
 */
export const BOM = "\uFEFF";

/**
 * Spreadsheets run a cell that starts with one of these as a formula, so a
 * patient named `=HYPERLINK(...)` would become a live link in the clinic's
 * copy. OWASP's advice is to prefix such values with an apostrophe.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function textCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

function quote(field: string): string {
  return /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return BOM + rows.map((row) => row.map(quote).join(",") + "\r\n").join("");
}
