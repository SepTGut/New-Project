import { describe, expect, it } from 'vitest';
import {
  opnameCreateItemInputSchema,
  opnameMovementInputSchema,
  wplReportInputSchema
} from '../src/index.js';
import {
  computeVolumePercent,
  formatProgress,
  normalizeProgress,
  parseNumberInput
} from '../src/validators/progress.js';
import {
  normalizeOpnameId,
  parseQuantityInput,
  previewMovement
} from '../src/validators/qtyParser.js';
import {
  collapseWhitespace,
  desanitizeFormulaCell,
  escapeCsvCell,
  isValidTxnId,
  neutralizeFormulaCell
} from '../src/validators/sanitize.js';

describe('qtyParser & Opname ID normalization', () => {
  it('parses +, -, absolute, set, =, and comma-decimal inputs identically to Opname GAS', () => {
    expect(parseQuantityInput('+3')).toMatchObject({ ok: true, mode: 'ADD', value: 3, verb: 'Add' });
    expect(parseQuantityInput('-2')).toMatchObject({ ok: true, mode: 'REMOVE', value: 2, verb: 'Remove' });
    expect(parseQuantityInput('50')).toMatchObject({ ok: true, mode: 'SET', value: 50, verb: 'Change' });
    expect(parseQuantityInput('set 50')).toMatchObject({ ok: true, mode: 'SET', value: 50 });
    expect(parseQuantityInput('= 50')).toMatchObject({ ok: true, mode: 'SET', value: 50 });
    expect(parseQuantityInput('1,5')).toMatchObject({ ok: true, mode: 'SET', value: 1.5 });
    expect(parseQuantityInput('0')).toMatchObject({ ok: true, mode: 'SET', value: 0 });
  });

  it('rejects zero deltas, negative sets, and invalid strings', () => {
    expect(parseQuantityInput('')).toMatchObject({ ok: false });
    expect(parseQuantityInput('+0')).toMatchObject({ ok: false });
    expect(parseQuantityInput('-0')).toMatchObject({ ok: false });
    expect(parseQuantityInput('set -1')).toMatchObject({ ok: false });
    expect(parseQuantityInput('abc')).toMatchObject({ ok: false });
  });

  it('previews stock movement and clamps removals at zero', () => {
    expect(previewMovement(10, { mode: 'ADD', value: 5 })).toEqual({
      newQty: 15,
      delta: 5,
      clamped: false,
      applied: 5
    });
    expect(previewMovement(3, { mode: 'REMOVE', value: 5 })).toEqual({
      newQty: 0,
      delta: -3,
      clamped: true,
      applied: 3
    });
    expect(previewMovement(12, { mode: 'SET', value: 7 })).toEqual({
      newQty: 7,
      delta: -5,
      clamped: false,
      applied: 5
    });
  });

  it('normalizes 5-digit Opname IDs cleanly', () => {
    expect(normalizeOpnameId(42)).toBe('00042');
    expect(normalizeOpnameId('42')).toBe('00042');
    expect(normalizeOpnameId("'00042")).toBe('00042');
    expect(normalizeOpnameId(0)).toBe('00000');
    expect(normalizeOpnameId(99999)).toBe('99999');
    expect(normalizeOpnameId(100000)).toBe('');
    expect(normalizeOpnameId('abc')).toBe('');
  });
});

describe('WPL progress & volume calculator', () => {
  it('validates and normalizes percentages 0..100', () => {
    expect(parseNumberInput('40,5%')).toBe(40.5);
    expect(normalizeProgress('40%')).toEqual({ ok: true, value: 40 });
    expect(normalizeProgress('66.666')).toEqual({ ok: true, value: 66.67 });
    expect(normalizeProgress('')).toMatchObject({ ok: false, code: 'PROGRES_REQUIRED' });
    expect(normalizeProgress('101')).toMatchObject({ ok: false, code: 'PROGRES_OUT_OF_RANGE' });
    expect(normalizeProgress('-1')).toMatchObject({ ok: false, code: 'PROGRES_OUT_OF_RANGE' });
  });

  it('computes volume percentages with clamping and formats percentages', () => {
    expect(computeVolumePercent(3, 4)).toEqual({
      ok: true,
      data: { percent: 75, done: 3, target: 4, rawRatio: '3/4', clamped: false }
    });
    expect(computeVolumePercent(5, 4)).toEqual({
      ok: true,
      data: { percent: 100, done: 5, target: 4, rawRatio: '5/4', clamped: true }
    });
    expect(computeVolumePercent(-1, 4)).toMatchObject({ ok: false, code: 'VOLUME_INVALID' });
    expect(computeVolumePercent(2, 0)).toMatchObject({ ok: false, code: 'TARGET_INVALID' });

    expect(formatProgress(75)).toBe('75%');
    expect(formatProgress(75.5)).toBe('75.5%');
    expect(formatProgress(null)).toBe('-');
  });
});

describe('Sanitization, formula-injection guard & CSV escaping (S8)', () => {
  it('collapses NBSP, tabs, newlines, and extra spaces', () => {
    expect(collapseWhitespace('  MCB\u00A0\u00A0ABB\t\nS201  ')).toBe('MCB ABB S201');
  });

  it('neutralizes formula starters while preserving "-" and pure numbers', () => {
    expect(neutralizeFormulaCell('=CMD("calc")')).toBe('\'=CMD("calc")');
    expect(neutralizeFormulaCell('+1+1')).toBe("'+1+1");
    expect(neutralizeFormulaCell('-abc')).toBe("'-abc");
    expect(neutralizeFormulaCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(neutralizeFormulaCell('\tcmd')).toBe("'\tcmd");
    expect(neutralizeFormulaCell('-')).toBe('-');
    expect(neutralizeFormulaCell('-5')).toBe('-5');
    expect(neutralizeFormulaCell(-5)).toBe(-5);

    expect(desanitizeFormulaCell("'=CMD()")).toBe('=CMD()');
    expect(desanitizeFormulaCell("'ordinary")).toBe("'ordinary");
  });

  it('escapes CSV cells with RFC 4180 quoting and formula neutralization', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell('Rack A, Row 2')).toBe('"Rack A, Row 2"');
    expect(escapeCsvCell('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    expect(escapeCsvCell(42)).toBe('42');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('validates txnId and Zod domain input schemas', () => {
    expect(isValidTxnId('WA_3EB0XYZ987')).toBe(true);
    expect(isValidTxnId('short')).toBe(false);

    expect(
      opnameMovementInputSchema.safeParse({
        id: '00042',
        qty: '+5',
        by: 'Budi',
        txnId: 'WA_3EB0XYZ987'
      }).success
    ).toBe(true);

    expect(
      opnameMovementInputSchema.safeParse({
        qty: '+5',
        by: 'Budi',
        txnId: 'WA_3EB0XYZ987'
      }).success
    ).toBe(false);

    expect(
      opnameCreateItemInputSchema.safeParse({
        lokasi: 'R-A1',
        spesification: 'MCB ABB C6',
        qty: 5,
        by: 'Budi',
        txnId: 'WEB_01JF12345678'
      }).success
    ).toBe(true);

    expect(
      wplReportInputSchema.safeParse({
        txnId: 'WEB_01JF12345678',
        user: 'Andi',
        lokasi: 'GSG-ELE-001',
        tanggalMulai: '2026-12-14 08:00',
        progres: 80,
        statusPerday: 'Open',
        jobStatus: 'InProgress',
        source: 'web'
      }).success
    ).toBe(true);
  });
});
