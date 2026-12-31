import { describe, expect, it } from 'vitest';
import { normalizeGasEnvelope } from '../src/gas/normalizer.js';

describe('normalizeGasEnvelope', () => {
  it('passes through a V1 Webhook.gs envelope intact', () => {
    const v1 = {
      ok: true,
      data: { totalItems: 42 },
      error: null,
      meta: {
        service: 'opname',
        action: 'opname.health',
        gasCode: null,
        executedAt: '2026-12-14T10:00:00+07:00'
      }
    };

    expect(normalizeGasEnvelope(v1, 'opname', 'opname.health')).toEqual(v1);
  });

  it('normalizes legacy Opname { success, data, error } success and failure envelopes', () => {
    const okRes = normalizeGasEnvelope(
      { success: true, data: { total: 10 }, error: null },
      'opname',
      'opname.list'
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.data).toEqual({ total: 10 });
    expect(okRes.error).toBeNull();
    expect(okRes.meta.service).toBe('opname');
    expect(okRes.meta.action).toBe('opname.list');
    expect(okRes.meta.gasCode).toBeNull();

    const failRes = normalizeGasEnvelope(
      {
        success: false,
        data: null,
        error: { code: 'DUPLICATE_TXN', message: 'Sudah diproses' }
      },
      'opname',
      'opname.apply'
    );
    expect(failRes.ok).toBe(false);
    expect(failRes.data).toBeNull();
    expect(failRes.error).toEqual({ code: 'DUPLICATE_TXN', message: 'Sudah diproses' });
    expect(failRes.meta.gasCode).toBe('DUPLICATE_TXN');
  });

  it('normalizes legacy WPL { ok, data, code, message } envelopes', () => {
    const okRes = normalizeGasEnvelope(
      { ok: true, data: [{ gedung: 'G.GSG' }] },
      'wpl',
      'wpl.rekap'
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.data).toEqual([{ gedung: 'G.GSG' }]);
    expect(okRes.error).toBeNull();
    expect(okRes.meta.service).toBe('wpl');

    const failRes = normalizeGasEnvelope(
      { ok: false, code: 'DUPLICATE_SUBMIT', message: 'Laporan duplikat' },
      'wpl',
      'wpl.report.submit'
    );
    expect(failRes.ok).toBe(false);
    expect(failRes.data).toBeNull();
    expect(failRes.error).toEqual({ code: 'DUPLICATE_SUBMIT', message: 'Laporan duplikat' });
    expect(failRes.meta.gasCode).toBe('DUPLICATE_SUBMIT');
  });

  it('returns an INTERNAL_ERROR envelope for malformed or non-object input', () => {
    for (const bad of [null, '<html>error</html>', [1, 2], { random: 123 }]) {
      const res = normalizeGasEnvelope(bad, 'wpl', 'wpl.health');
      expect(res.ok).toBe(false);
      expect(res.data).toBeNull();
      expect(res.error?.code).toBe('INTERNAL_ERROR');
      expect(res.meta.gasCode).toBe('INTERNAL_ERROR');
    }
  });
});
