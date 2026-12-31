import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/gas/canonical.js';
import { canonicalJson as scriptCanonicalJson } from '../../../scripts/verify-gas-webhooks.mjs';

describe('canonicalJson', () => {
  it('produces identical output regardless of object key insertion order', () => {
    const a = {
      z: 1,
      a: { y: 'hello', x: true },
      m: [3, { b: 2, a: 1 }, 'str']
    };
    const b = {
      m: [3, { a: 1, b: 2 }, 'str'],
      a: { x: true, y: 'hello' },
      z: 1
    };

    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(canonicalJson(a)).toBe(
      '{"a":{"x":true,"y":"hello"},"m":[3,{"a":1,"b":2},"str"],"z":1}'
    );
  });

  it('handles undefined, functions, symbols, null, and Date deterministically', () => {
    const fixedDate = new Date('2026-12-14T02:53:17.000Z');
    const obj = {
      undef: undefined,
      fn: () => 123,
      sym: Symbol('x'),
      nil: null,
      date: fixedDate,
      arr: [1, undefined, () => 'x', Symbol('y'), 2]
    };

    expect(canonicalJson(obj)).toBe(
      `{"arr":[1,null,null,null,2],"date":${JSON.stringify(fixedDate)},"nil":null}`
    );
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson(undefined)).toBe('null');
  });

  it('preserves Unicode and special JSON characters identically', () => {
    const payload = {
      astatus: '✅',
      lokasi: 'GSG-ELE-001',
      note: 'Line 1\nLine "2" \\ slash — αβγ'
    };
    expect(canonicalJson(payload)).toBe(scriptCanonicalJson(payload));
  });

  it('matches scripts/verify-gas-webhooks.mjs canonicalJson across complex payloads', () => {
    const samples = [
      {},
      { b: 2, a: 1, nested: { z: true, a: [3, undefined, 1] }, skip: undefined },
      {
        txnId: 'WEB_01JFXYZ1234567890',
        progres: 75.5,
        tags: ['Mekanikal', { sub: 'Elektrikal', floor: 2 }],
        fotoMulai: 'data:image/jpeg;base64,/9j/4AAQ'
      }
    ];

    for (const sample of samples) {
      expect(canonicalJson(sample)).toBe(scriptCanonicalJson(sample));
    }
  });
});
