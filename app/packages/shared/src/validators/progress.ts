import { WplVolumeCalcResult } from '../types/wpl.js';

export type NormalizeProgressResult =
  | { ok: true; value: number }
  | { ok: false; code: 'PROGRES_REQUIRED' | 'PROGRES_OUT_OF_RANGE'; message: string };

export type ComputeVolumePercentResult =
  | { ok: true; data: WplVolumeCalcResult }
  | { ok: false; code: 'VOLUME_INVALID' | 'TARGET_INVALID'; message: string };

/**
 * Coerces a numeric string or number (`40`, `"40"`, `"40%"`, `"40,5"`) into a
 * finite number, or `null` when invalid. Matches `toNumber_` in `WPL/Progress.gs`.
 */
export function parseNumberInput(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw).trim().replace('%', '').replace(',', '.').trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Rounds to 2 decimal places (`Math.round(n * 100) / 100`).
 */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Validates and normalizes a percentage (`0..100`, rounded to 2 decimals).
 * Matches `normalizeProgres_` in `WPL/apps-script/src/Progress.gs`.
 */
export function normalizeProgress(raw: unknown): NormalizeProgressResult {
  const n = parseNumberInput(raw);
  if (n === null) {
    return {
      ok: false,
      code: 'PROGRES_REQUIRED',
      message: 'Isi progres dalam persen (0-100).'
    };
  }
  if (n < 0 || n > 100) {
    return {
      ok: false,
      code: 'PROGRES_OUT_OF_RANGE',
      message: 'Progres harus antara 0 dan 100.'
    };
  }
  return { ok: true, value: round2(n) };
}

/**
 * Computes a clamped percentage (`0..100`) from a completed volume and a Master
 * target. Matches `computePercentFromVolume_` in `WPL/apps-script/src/Progress.gs`.
 */
export function computeVolumePercent(
  doneRaw: unknown,
  targetRaw: unknown
): ComputeVolumePercentResult {
  const done = parseNumberInput(doneRaw);
  const target = parseNumberInput(targetRaw);

  if (done === null || done < 0) {
    return {
      ok: false,
      code: 'VOLUME_INVALID',
      message: 'Jumlah selesai harus angka >= 0.'
    };
  }
  if (target === null || target <= 0) {
    return {
      ok: false,
      code: 'TARGET_INVALID',
      message: 'Target titik harus lebih dari 0.'
    };
  }

  const rawPct = (done / target) * 100;
  const clamped = rawPct > 100;
  const percent = round2(clamped ? 100 : rawPct);
  const doneRounded = round2(done);
  const targetRounded = round2(target);

  return {
    ok: true,
    data: {
      percent,
      done: doneRounded,
      target: targetRounded,
      rawRatio: `${doneRounded}/${targetRounded}`,
      clamped
    }
  };
}

/**
 * Formats a progress percentage for human display (`40%`, `40.5%`, or `"-"`).
 */
export function formatProgress(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '-';
  }
  const rounded = round2(value);
  return `${rounded === Math.floor(rounded) ? String(Math.floor(rounded)) : String(rounded)}%`;
}
