import { createHash } from 'node:crypto';

export interface InboundEnvelope {
  messageId: string;
  rawFrom: string;
  fromLid: string | null;
  resolvedPhone: string | null;
  pushName: string;
  timestampSec: number;
  text: string;
  hasMedia: boolean;
  mediaUrl?: string | undefined;
  mediaMime?: string | undefined;
}

export interface WhatsAppTransport {
  sendText(chatId: string, text: string): Promise<void>;
  sendImage(chatId: string, buffer: Buffer, mime: string, caption?: string): Promise<void>;
  downloadMedia(envelope: InboundEnvelope): Promise<{ buffer: Buffer; mime: string }>;
  resolvePhoneFromLid(lid: string): Promise<string | null>;
}

/**
 * Normalizes any WhatsApp / WAHA message ID into a valid GAS/API `txnId`
 * matching `/^[A-Za-z0-9_-]{8,64}$/`.
 */
export function buildWaTxnId(messageId: string): string {
  const clean = messageId.trim();
  if (/^[A-Za-z0-9_-]{5,61}$/.test(clean)) {
    return `WA_${clean}`;
  }
  const digest = createHash('sha256').update(clean, 'utf8').digest('hex').slice(0, 32);
  return `WA_${digest}`;
}
