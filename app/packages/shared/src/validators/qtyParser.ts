import { collapseWhitespace } from './sanitize.js';

export type QuantityMode = 'ADD' | 'REMOVE' | 'SET';

export interface ParsedQuantitySuccess {
  ok: true;
  mode: QuantityMode;
  value: number;
  verb: 'Add' | 'Remove' | 'Change';
  error: '';
}

export interface ParsedQuantityFailure {
  ok: false;
  mode: '';
  value: 0;
  verb: '';
  error: string;
}

export type ParsedQuantityResult = ParsedQuantitySuccess | ParsedQuantityFailure;

export interface MovementPreviewResult {
  newQty: number;
  delta: number;
  clamped: boolean;
  applied: number;
}

const ID_DIGITS = 5;
const ID_MIN = 0;
const ID_MAX = 99999;

function toNumeric(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const text = collapseWhitespace(raw).replace(',', '.');
  if (text === '') return null;
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses an operator quantity input string (`+3`, `-2`, `50`, `set 50`, `= 50`)
 * with exact parity to `parseQuantityInput` in `Opname/src/Util.gs`.
 */
export function parseQuantityInput(raw: unknown): ParsedQuantityResult {
  const text = collapseWhitespace(raw);
  const fail = (message: string): ParsedQuantityFailure => ({
    ok: false,
    mode: '',
    value: 0,
    verb: '',
    error: message
  });

  if (text === '') {
    return fail('Jumlah belum diisi. Contoh: +3, -2, atau 50.');
  }

  const setMatch = text.match(/^(?:set|=|:)\s*([+-]?\d+(?:[.,]\d+)?)$/i);
  if (setMatch && setMatch[1] !== undefined) {
    const setValue = toNumeric(setMatch[1]);
    if (setValue === null) {
      return fail(`Angka tidak valid: ${text}`);
    }
    if (setValue < 0) {
      return fail('Jumlah fisik tidak boleh negatif.');
    }
    return { ok: true, mode: 'SET', value: setValue, verb: 'Change', error: '' };
  }

  const match = text.match(/^([+-]?)\s*(\d+(?:[.,]\d+)?)$/);
  if (!match || match[2] === undefined) {
    return fail(
      `Format tidak dikenal: "${text}". Gunakan +3 (masuk), -2 (keluar), atau 50 (set).`
    );
  }

  const sign = match[1] ?? '';
  const magnitude = toNumeric(match[2]);
  if (magnitude === null) {
    return fail(`Angka tidak valid: "${text}".`);
  }

  if (sign === '+') {
    if (magnitude <= 0) {
      return fail('Jumlah penambahan harus lebih dari 0.');
    }
    return { ok: true, mode: 'ADD', value: magnitude, verb: 'Add', error: '' };
  }

  if (sign === '-') {
    if (magnitude <= 0) {
      return fail('Jumlah pengurangan harus lebih dari 0.');
    }
    return { ok: true, mode: 'REMOVE', value: magnitude, verb: 'Remove', error: '' };
  }

  if (magnitude < 0) {
    return fail('Jumlah fisik tidak boleh negatif.');
  }
  return { ok: true, mode: 'SET', value: magnitude, verb: 'Change', error: '' };
}

/**
 * Previews a parsed stock movement against a current quantity, clamping at zero.
 * Matches `applyMovement_` in `Opname/src/Util.gs`.
 */
export function previewMovement(
  currentQty: number,
  movement: { mode: QuantityMode; value: number }
): MovementPreviewResult {
  const current = Number.isFinite(currentQty) ? currentQty : 0;

  let target: number;
  if (movement.mode === 'ADD') {
    target = current + movement.value;
  } else if (movement.mode === 'REMOVE') {
    target = current - movement.value;
  } else {
    target = movement.value;
  }

  let clamped = false;
  if (target < 0) {
    target = 0;
    clamped = true;
  }

  const delta = target - current;
  return {
    newQty: target,
    delta,
    clamped,
    applied: Math.abs(delta)
  };
}

/**
 * Normalizes an Opname item ID (`42`, `"42"`, `"'00042"`) to the canonical
 * 5-digit zero-padded string (`"00042"`). Returns `""` if invalid.
 */
export function normalizeOpnameId(value: unknown): string {
  if (value === null || value === undefined) return '';

  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    text = String(Math.floor(value));
  } else {
    text = collapseWhitespace(value);
  }

  if (text === '') return '';
  if (text.charAt(0) === "'") {
    text = text.substring(1);
  }
  if (!/^\d+$/.test(text)) return '';

  if (text.length > ID_DIGITS) {
    const asNumber = Number(text);
    if (!Number.isFinite(asNumber) || asNumber < ID_MIN || asNumber > ID_MAX) {
      return '';
    }
    text = String(asNumber);
  }

  const numeric = Number(text);
  if (!Number.isFinite(numeric) || numeric < ID_MIN || numeric > ID_MAX) {
    return '';
  }

  return String(Math.floor(numeric)).padStart(ID_DIGITS, '0');
}
