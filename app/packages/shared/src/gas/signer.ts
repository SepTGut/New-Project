import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { canonicalJson } from './canonical.js';

export const GAS_MIN_SECRET_LENGTH = 32;
export const GAS_CLOCK_SKEW_SEC = 300;
export const GAS_NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export interface GasAuthBlock {
  ts: number;
  nonce: string;
  sig: string;
}

export interface SignedGasRequest<TPayload = Record<string, unknown>> {
  v: 1;
  action: string;
  auth: GasAuthBlock;
  payload: TPayload;
}

export interface SignGasRequestOptions {
  ts?: number | undefined;
  nonce?: string | undefined;
}

export type VerifyGasSignatureResult =
  | { ok: true }
  | { ok: false; code: string; message: string };

function assertValidSecret(secret: string): void {
  if (typeof secret !== 'string' || secret.length < GAS_MIN_SECRET_LENGTH) {
    throw new Error(`GAS webhook secret must be at least ${GAS_MIN_SECRET_LENGTH} characters.`);
  }
}

/**
 * Builds `<ts>.<nonce>.<action>.<canonicalJson(payload)>`.
 */
export function buildGasSigningInput(
  ts: number,
  nonce: string,
  action: string,
  payload: unknown
): string {
  const safePayload =
    payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  return `${ts}.${nonce}.${action}.${canonicalJson(safePayload)}`;
}

/**
 * Computes lowercase 64-char hex HMAC-SHA256 using UTF-8 bytes.
 */
export function computeGasHmacHex(signingInput: string, secret: string): string {
  assertValidSecret(secret);
  return createHmac('sha256', secret).update(signingInput, 'utf8').digest('hex');
}

/**
 * Wraps an action and payload in a signed GAS V1 JSON request body.
 */
export function signGasRequest<TPayload extends Record<string, unknown> = Record<string, unknown>>(
  action: string,
  payload: TPayload,
  secret: string,
  opts: SignGasRequestOptions = {}
): SignedGasRequest<TPayload> {
  assertValidSecret(secret);
  const cleanAction = action.trim();
  if (!cleanAction) {
    throw new Error('GAS action must be a non-empty string.');
  }

  const ts = opts.ts ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts)) {
    throw new Error('Timestamp (ts) must be a finite epoch second number.');
  }

  const nonce = opts.nonce ?? randomBytes(16).toString('hex');
  if (!GAS_NONCE_PATTERN.test(nonce)) {
    throw new Error('Nonce must match /^[A-Za-z0-9_-]{16,128}$/.');
  }

  const cleanPayload = (
    payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  ) as TPayload;

  const signingInput = buildGasSigningInput(ts, nonce, cleanAction, cleanPayload);
  const sig = computeGasHmacHex(signingInput, secret);

  return {
    v: 1,
    action: cleanAction,
    auth: { ts, nonce, sig },
    payload: cleanPayload
  };
}

/**
 * Verifies a signed GAS V1 request locally (useful in tests and mock GAS endpoints).
 */
export function verifyGasSignature(
  req: unknown,
  secret: string,
  nowEpochSec = Math.floor(Date.now() / 1000)
): VerifyGasSignatureResult {
  if (typeof secret !== 'string' || secret.length < GAS_MIN_SECRET_LENGTH) {
    return {
      ok: false,
      code: 'WEBHOOK_NOT_CONFIGURED',
      message: `WEBHOOK_HMAC_SECRET minimal ${GAS_MIN_SECRET_LENGTH} karakter.`
    };
  }

  if (req === null || typeof req !== 'object' || Array.isArray(req)) {
    return { ok: false, code: 'INVALID_REQUEST', message: 'Request body bukan object JSON.' };
  }

  const body = req as Record<string, unknown>;
  if (
    body.v !== 1 ||
    typeof body.action !== 'string' ||
    body.action.trim() === '' ||
    body.auth === null ||
    typeof body.auth !== 'object' ||
    Array.isArray(body.auth)
  ) {
    return {
      ok: false,
      code: 'INVALID_REQUEST',
      message: 'Format request wajib { v: 1, action, auth: { ts, nonce, sig }, payload }.'
    };
  }

  const action = body.action.trim();
  const auth = body.auth as Record<string, unknown>;
  const ts = Number(auth.ts);
  if (!Number.isFinite(ts) || Math.abs(nowEpochSec - ts) > GAS_CLOCK_SKEW_SEC) {
    return {
      ok: false,
      code: 'TIMESTAMP_EXPIRED',
      message: `Timestamp autentikasi di luar batas toleransi ${GAS_CLOCK_SKEW_SEC} detik.`
    };
  }

  const nonce = typeof auth.nonce === 'string' ? auth.nonce.trim() : '';
  if (!GAS_NONCE_PATTERN.test(nonce)) {
    return {
      ok: false,
      code: 'INVALID_NONCE',
      message: 'Nonce wajib string alfanumerik/_/- sepanjang 16..128 karakter.'
    };
  }

  const providedSig = typeof auth.sig === 'string' ? auth.sig.trim().toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(providedSig)) {
    return { ok: false, code: 'SIGNATURE_INVALID', message: 'Format signature HMAC tidak valid.' };
  }

  const payload =
    body.payload !== null && typeof body.payload === 'object' && !Array.isArray(body.payload)
      ? body.payload
      : {};

  const signingInput = buildGasSigningInput(ts, nonce, action, payload);
  const expectedSig = computeGasHmacHex(signingInput, secret);

  const expectedBuf = Buffer.from(expectedSig, 'hex');
  const providedBuf = Buffer.from(providedSig, 'hex');
  if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, code: 'SIGNATURE_INVALID', message: 'Tanda tangan HMAC tidak valid.' };
  }

  return { ok: true };
}
