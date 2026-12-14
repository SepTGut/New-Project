import { TXN_ID_PATTERN } from '../types/common.js';

export { TXN_ID_PATTERN };

const FORMULA_LEADING_CHAR_RE = /^[=+\-@\t\r]/;
const FORMULA_TRIMMED_PREFIX_RE = /^[=+\-@]/;
const PURE_NUMBER_RE = /^-?\d+(?:\.\d+)?$/;

/**
 * Trims and collapses internal whitespace runs (including NBSP U+00A0, tabs,
 * newlines) into a single space. Matches `Opname/src/Util.gs` `collapseWhitespace_`.
 */
export function collapseWhitespace(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\u00A0/g, ' ')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/**
 * Neutralizes values that spreadsheet apps (Google Sheets / Excel) interpret as
 * formulas (defense against BLUEPRINT.md S8).
 *
 * Exempts:
 *   - finite numbers, booleans, Date objects
 *   - literal `"-"` placeholder used for blank Kode Material
 *   - pure signed/decimal numeric strings such as `"-5"`
 */
export function neutralizeFormulaCell(value: unknown): string | number | boolean | Date {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';
  if (typeof value === 'boolean') return value;
  if (value instanceof Date) return value;

  const text = String(value);
  if (text === '') return '';

  const trimmed = text.trim();
  if (trimmed === '-' || PURE_NUMBER_RE.test(trimmed)) {
    return text;
  }

  if (FORMULA_LEADING_CHAR_RE.test(text) || FORMULA_TRIMMED_PREFIX_RE.test(trimmed)) {
    return `'${text}`;
  }

  return text;
}

/**
 * Reverses a leading apostrophe added by `neutralizeFormulaCell` only when the
 * next character would have been a formula trigger (`=`, `+`, `-`, `@`, `\t`, `\r`).
 */
export function desanitizeFormulaCell(value: unknown): string {
  const text = collapseWhitespace(value);
  if (text.length < 2) return text;
  if (text.charAt(0) !== "'") return text;

  const rest = text.substring(1);
  if (FORMULA_LEADING_CHAR_RE.test(rest)) {
    return rest;
  }
  return text;
}

/**
 * Escapes one cell value for RFC 4180 CSV export while neutralizing spreadsheet
 * formula injection payloads (`=CMD()`, `+...`, `-...`, `@...`, `\t...`, `\r...`).
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) return value.toISOString();

  const neutralized = String(neutralizeFormulaCell(value));
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function isValidTxnId(value: string): boolean {
  return TXN_ID_PATTERN.test(value.trim());
}
