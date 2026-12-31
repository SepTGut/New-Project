import { describe, expect, it } from 'vitest';
import {
  buildGasSigningInput,
  signGasRequest,
  verifyGasSignature
} from '../src/gas/signer.js';
import { buildSignedRequest as scriptBuildSignedRequest } from '../../../scripts/verify-gas-webhooks.mjs';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('GAS HMAC-SHA256 signer & verifier', () => {
  it('computes identical HMAC-SHA256 hex digest to scripts/verify-gas-webhooks.mjs', () => {
    const opts = { ts: 1796985600, nonce: 'fixed_nonce_0123456789' };
    const sharedReq = signGasRequest(
      'opname.apply',
      { txnId: 'WA_MSG_1', qty: '+5', id: '00042', by: 'Budi' },
      TEST_SECRET,
      opts
    );
    const scriptReq = scriptBuildSignedRequest(
      'opname.apply',
      { by: 'Budi', id: '00042', qty: '+5', txnId: 'WA_MSG_1' },
      TEST_SECRET,
      opts
    );

    expect(sharedReq.auth.sig).toMatch(/^[0-9a-f]{64}$/);
    expect(sharedReq.auth.sig).toBe(scriptReq.auth.sig);
    expect(buildGasSigningInput(1796985600, opts.nonce, 'opname.apply', { b: 2, a: 1 })).toBe(
      '1796985600.fixed_nonce_0123456789.opname.apply.{"a":1,"b":2}'
    );
  });

  it('rejects secrets shorter than 32 characters', () => {
    expect(() => signGasRequest('opname.health', {}, 'too-short-secret')).toThrow(/32/);
  });

  it('verifies valid requests and rejects tampered or expired requests', () => {
    const now = 1796985600;
    const req = signGasRequest(
      'wpl.report.submit',
      { txnId: 'WEB_01JF123456789', user: 'Andi', progres: 50 },
      TEST_SECRET,
      { ts: now, nonce: 'nonce_abcdef0123456789' }
    );

    expect(verifyGasSignature(req, TEST_SECRET, now)).toEqual({ ok: true });
    expect(verifyGasSignature(req, TEST_SECRET, now + 300)).toEqual({ ok: true });

    // Tampered payload
    expect(
      verifyGasSignature(
        { ...req, payload: { ...req.payload, progres: 100 } },
        TEST_SECRET,
        now
      )
    ).toMatchObject({ ok: false, code: 'SIGNATURE_INVALID' });

    // Tampered action
    expect(
      verifyGasSignature({ ...req, action: 'wpl.master.sync' }, TEST_SECRET, now)
    ).toMatchObject({ ok: false, code: 'SIGNATURE_INVALID' });

    // Expired timestamp (> 300s)
    expect(verifyGasSignature(req, TEST_SECRET, now + 301)).toMatchObject({
      ok: false,
      code: 'TIMESTAMP_EXPIRED'
    });
    expect(verifyGasSignature(req, TEST_SECRET, now - 301)).toMatchObject({
      ok: false,
      code: 'TIMESTAMP_EXPIRED'
    });

    // Invalid / short nonce
    expect(
      verifyGasSignature(
        { ...req, auth: { ...req.auth, nonce: 'short' } },
        TEST_SECRET,
        now
      )
    ).toMatchObject({ ok: false, code: 'INVALID_NONCE' });

    // Short secret
    expect(verifyGasSignature(req, 'short', now)).toMatchObject({
      ok: false,
      code: 'WEBHOOK_NOT_CONFIGURED'
    });
  });
});
