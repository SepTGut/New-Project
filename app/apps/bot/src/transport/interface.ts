import { createHash } from 'node:crypto';
import { BotChannel } from '@app/shared';

export interface InlineButton {
  text: string;
  data?: string | undefined;
  webAppUrl?: string | undefined;
}

export interface SendTextOptions {
  buttons?: InlineButton[][] | undefined;
}

export interface InboundEnvelope {
  channel?: BotChannel | undefined;
  messageId: string;
  rawFrom: string;
  fromLid: string | null;
  resolvedPhone: string | null;
  telegramUserId?: string | undefined;
  telegramUsername?: string | undefined;
  callbackQueryId?: string | undefined;
  pushName: string;
  timestampSec: number;
  text: string;
  hasMedia: boolean;
  mediaUrl?: string | undefined;
  mediaMime?: string | undefined;
  mediaFileId?: string | undefined;
}

export interface BotTransport {
  sendText(chatId: string, text: string, options?: SendTextOptions): Promise<void>;
  sendImage(chatId: string, buffer: Buffer, mime: string, caption?: string): Promise<void>;
  downloadMedia(envelope: InboundEnvelope): Promise<{ buffer: Buffer; mime: string }>;
  resolvePhoneFromLid(lid: string): Promise<string | null>;
  answerCallback?(callbackQueryId: string, text?: string): Promise<void>;
}

/** Backwards-compatible alias for existing WhatsApp transport consumers and tests. */
export type WhatsAppTransport = BotTransport;

/**
 * Normalizes any WhatsApp / Telegram message ID into a valid GAS/API `txnId`
 * matching `/^[A-Za-z0-9_-]{8,64}$/`.
 */
export function buildBotTxnId(channel: BotChannel, messageId: string): string {
  const prefix = channel === 'telegram' ? 'TG_' : 'WA_';
  const clean = messageId.trim();
  if (/^[A-Za-z0-9_-]{5,61}$/.test(clean)) {
    return `${prefix}${clean}`;
  }
  const digest = createHash('sha256').update(clean, 'utf8').digest('hex').slice(0, 32);
  return `${prefix}${digest}`;
}

export function buildWaTxnId(messageId: string): string {
  return buildBotTxnId('whatsapp', messageId);
}
