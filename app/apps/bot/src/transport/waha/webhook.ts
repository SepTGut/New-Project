import { createHmac, timingSafeEqual } from 'node:crypto';
import { InboundEnvelope } from '../interface.js';

export type WahaParseResult =
  | { kind: 'message'; envelope: InboundEnvelope }
  | { kind: 'ignored'; reason: string };

/**
 * Verifies WAHA `X-Webhook-Hmac` signature against the exact raw HTTP body bytes.
 * Defaults to SHA-512 (WAHA standard) or allows SHA-256 when specified in header.
 */
export function verifyWahaHmac(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string,
  algorithmHeader?: string | undefined
): boolean {
  if (!secret || !signatureHeader) return false;

  const trimmedSig = signatureHeader
    .trim()
    .replace(/^(?:sha512|sha256)=/i, '')
    .toLowerCase();

  if (!/^[0-9a-f]+$/.test(trimmedSig)) return false;

  const algRaw = (algorithmHeader ?? 'sha512').trim().toLowerCase();
  if (algRaw !== 'sha512' && algRaw !== 'sha256') return false;

  const expectedHex = createHmac(algRaw, secret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(trimmedSig, 'hex');

  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

function extractPhoneDigitsFromJid(rawFrom: string): string | null {
  if (!rawFrom.endsWith('@c.us') && !rawFrom.endsWith('@s.whatsapp.net')) {
    return null;
  }
  const digits = (rawFrom.split('@')[0] ?? '').replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

function extractPushName(payload: Record<string, unknown>): string {
  if (typeof payload.pushName === 'string' && payload.pushName.trim() !== '') {
    return payload.pushName.trim();
  }
  const data = payload._data;
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    const rec = data as Record<string, unknown>;
    if (typeof rec.notifyName === 'string' && rec.notifyName.trim() !== '') {
      return rec.notifyName.trim();
    }
    const info = rec.Info;
    if (info !== null && typeof info === 'object' && !Array.isArray(info)) {
      const infoRec = info as Record<string, unknown>;
      if (typeof infoRec.PushName === 'string' && infoRec.PushName.trim() !== '') {
        return infoRec.PushName.trim();
      }
    }
  }
  return '';
}

/**
 * Parses and filters incoming WAHA webhook JSON payloads into normalized
 * `InboundEnvelope` objects, ignoring `fromMe`, broadcasts, and disallowed groups.
 */
export function parseWahaInboundEvent(
  body: unknown,
  opts: { allowGroups: boolean }
): WahaParseResult {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { kind: 'ignored', reason: 'invalid_body' };
  }

  const root = body as Record<string, unknown>;
  if (root.event !== 'message') {
    return { kind: 'ignored', reason: `event:${String(root.event ?? 'unknown')}` };
  }

  const rawPayload = root.payload;
  if (rawPayload === null || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return { kind: 'ignored', reason: 'missing_payload' };
  }

  const payload = rawPayload as Record<string, unknown>;
  if (payload.fromMe === true) {
    return { kind: 'ignored', reason: 'fromMe' };
  }

  const rawFrom = typeof payload.from === 'string' ? payload.from.trim() : '';
  if (!rawFrom) {
    return { kind: 'ignored', reason: 'missing_from' };
  }

  if (rawFrom === 'status@broadcast' || rawFrom.endsWith('@broadcast')) {
    return { kind: 'ignored', reason: 'broadcast' };
  }

  if (rawFrom.endsWith('@g.us') && !opts.allowGroups) {
    return { kind: 'ignored', reason: 'group_disabled' };
  }

  const messageId =
    typeof payload.id === 'string' && payload.id.trim() !== ''
      ? payload.id.trim()
      : `${rawFrom}_${Date.now()}`;

  const fromLid = rawFrom.endsWith('@lid') ? rawFrom : null;
  const resolvedPhone = extractPhoneDigitsFromJid(rawFrom);
  const pushName = extractPushName(payload);
  const timestampSec =
    typeof payload.timestamp === 'number' && Number.isFinite(payload.timestamp)
      ? Math.floor(payload.timestamp)
      : Math.floor(Date.now() / 1000);

  const rawText =
    typeof payload.body === 'string'
      ? payload.body
      : typeof payload.caption === 'string'
        ? payload.caption
        : '';

  const mediaObj =
    payload.media !== null && typeof payload.media === 'object' && !Array.isArray(payload.media)
      ? (payload.media as Record<string, unknown>)
      : null;

  const mediaUrl =
    mediaObj && typeof mediaObj.url === 'string' && mediaObj.url.trim() !== ''
      ? mediaObj.url.trim()
      : undefined;

  const mediaMime =
    mediaObj && typeof mediaObj.mimetype === 'string' && mediaObj.mimetype.trim() !== ''
      ? mediaObj.mimetype.trim()
      : undefined;

  const hasMedia = Boolean(payload.hasMedia && mediaUrl);

  const envelope: InboundEnvelope = {
    messageId,
    rawFrom,
    fromLid,
    resolvedPhone,
    pushName,
    timestampSec,
    text: rawText.trim(),
    hasMedia
  };

  if (mediaUrl !== undefined) {
    envelope.mediaUrl = mediaUrl;
  }
  if (mediaMime !== undefined) {
    envelope.mediaMime = mediaMime;
  }

  return { kind: 'message', envelope };
}
