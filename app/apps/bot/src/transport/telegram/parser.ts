import { InboundEnvelope } from '../interface.js';

export type ParsedTelegramEvent =
  | { kind: 'message'; envelope: InboundEnvelope }
  | { kind: 'ignored'; reason: string };

export interface ParseTelegramUpdateOptions {
  allowGroups: boolean;
  botUsername?: string | undefined;
}

interface TelegramPhotoSize {
  file_id?: string;
  file_size?: number;
  width?: number;
  height?: number;
}

function asObject(val: unknown): Record<string, unknown> | null {
  if (val === null || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
}

function buildDisplayName(from: Record<string, unknown>): string {
  const first = typeof from.first_name === 'string' ? from.first_name.trim() : '';
  const last = typeof from.last_name === 'string' ? from.last_name.trim() : '';
  const full = [first, last].filter(Boolean).join(' ').trim();
  if (full) return full;
  return typeof from.username === 'string' ? from.username.trim() : '';
}

function pickBestPhoto(photos: unknown): { fileId: string } | null {
  if (!Array.isArray(photos) || photos.length === 0) return null;
  const maxBytes = 8 * 1024 * 1024;
  const valid = photos
    .map((item) => asObject(item) as TelegramPhotoSize | null)
    .filter((item): item is TelegramPhotoSize => Boolean(item && typeof item.file_id === 'string'));

  if (valid.length === 0) return null;

  const withinLimit = valid.filter(
    (item) => typeof item.file_size !== 'number' || item.file_size <= maxBytes
  );
  const chosen = withinLimit.length > 0 ? withinLimit[withinLimit.length - 1] : valid[valid.length - 1];
  return chosen?.file_id ? { fileId: chosen.file_id } : null;
}

function normalizeLeadingBotMention(
  rawText: string,
  expectedBotUsername?: string
): { ok: true; text: string } | { ok: false; reason: string } {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('/')) {
    return { ok: true, text: trimmed };
  }

  const spaceIdx = trimmed.search(/\s/);
  const head = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
  const tail = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx);

  const atIdx = head.indexOf('@');
  if (atIdx === -1) {
    return { ok: true, text: trimmed };
  }

  const cmdOnly = head.slice(0, atIdx);
  const targetBot = head.slice(atIdx + 1).trim();
  if (
    expectedBotUsername &&
    targetBot &&
    targetBot.toLowerCase() !== expectedBotUsername.replace(/^@/, '').toLowerCase()
  ) {
    return { ok: false, reason: 'command_for_other_bot' };
  }

  return { ok: true, text: `${cmdOnly}${tail}`.trim() };
}

export function parseTelegramUpdate(
  payload: unknown,
  options: ParseTelegramUpdateOptions
): ParsedTelegramEvent {
  const update = asObject(payload);
  if (!update || typeof update.update_id !== 'number') {
    return { kind: 'ignored', reason: 'not_a_telegram_update' };
  }

  const callbackQuery = asObject(update.callback_query);
  if (callbackQuery) {
    const cqId =
      typeof callbackQuery.id === 'string' || typeof callbackQuery.id === 'number'
        ? String(callbackQuery.id)
        : '';
    const cqData = typeof callbackQuery.data === 'string' ? callbackQuery.data.trim() : '';
    const cqFrom = asObject(callbackQuery.from);
    if (!cqId || !cqData || !cqFrom || (typeof cqFrom.id !== 'number' && typeof cqFrom.id !== 'string')) {
      return { kind: 'ignored', reason: 'invalid_callback_query' };
    }
    if (cqFrom.is_bot === true) {
      return { kind: 'ignored', reason: 'sender_is_bot' };
    }

    const cqMsg = asObject(callbackQuery.message);
    const cqChat = asObject(cqMsg?.chat);
    if (!cqChat || (typeof cqChat.id !== 'number' && typeof cqChat.id !== 'string')) {
      return { kind: 'ignored', reason: 'missing_callback_chat' };
    }
    const cqChatType = typeof cqChat.type === 'string' ? cqChat.type : '';
    if (cqChatType !== 'private' && !options.allowGroups) {
      return { kind: 'ignored', reason: 'group_messages_disabled' };
    }

    const mentionCheck = normalizeLeadingBotMention(cqData, options.botUsername);
    if (!mentionCheck.ok) {
      return { kind: 'ignored', reason: mentionCheck.reason };
    }

    const cqUsername =
      typeof cqFrom.username === 'string' && cqFrom.username.trim() !== ''
        ? cqFrom.username.trim()
        : undefined;

    return {
      kind: 'message',
      envelope: {
        channel: 'telegram',
        messageId: `cb_${update.update_id}_${cqId}`,
        rawFrom: `tg:${String(cqChat.id)}`,
        fromLid: null,
        resolvedPhone: null,
        telegramUserId: String(cqFrom.id),
        ...(cqUsername ? { telegramUsername: cqUsername } : {}),
        callbackQueryId: cqId,
        pushName: buildDisplayName(cqFrom),
        timestampSec:
          typeof cqMsg?.date === 'number' ? cqMsg.date : Math.floor(Date.now() / 1000),
        text: mentionCheck.text,
        hasMedia: false
      }
    };
  }

  const message = asObject(update.message);
  if (!message) {
    return { kind: 'ignored', reason: 'no_message_payload' };
  }

  const from = asObject(message.from);
  if (!from || (typeof from.id !== 'number' && typeof from.id !== 'string')) {
    return { kind: 'ignored', reason: 'missing_sender' };
  }
  if (from.is_bot === true) {
    return { kind: 'ignored', reason: 'sender_is_bot' };
  }

  const chat = asObject(message.chat);
  if (!chat || (typeof chat.id !== 'number' && typeof chat.id !== 'string')) {
    return { kind: 'ignored', reason: 'missing_chat' };
  }

  const chatType = typeof chat.type === 'string' ? chat.type : '';
  if (chatType !== 'private' && !options.allowGroups) {
    return { kind: 'ignored', reason: 'group_messages_disabled' };
  }

  const rawText =
    typeof message.text === 'string'
      ? message.text
      : typeof message.caption === 'string'
        ? message.caption
        : '';

  const mentionCheck = normalizeLeadingBotMention(rawText, options.botUsername);
  if (!mentionCheck.ok) {
    return { kind: 'ignored', reason: mentionCheck.reason };
  }

  const photoPick = pickBestPhoto(message.photo);
  const doc = asObject(message.document);
  const docMime = typeof doc?.mime_type === 'string' ? doc.mime_type.toLowerCase() : '';
  const docFileId = typeof doc?.file_id === 'string' ? doc.file_id : '';
  const docSize = typeof doc?.file_size === 'number' ? doc.file_size : 0;

  let hasMedia = false;
  let mediaFileId: string | undefined;
  let mediaMime: string | undefined;

  if (photoPick) {
    hasMedia = true;
    mediaFileId = photoPick.fileId;
    mediaMime = 'image/jpeg';
  } else if (docFileId && docMime.startsWith('image/') && docSize <= 10 * 1024 * 1024) {
    hasMedia = true;
    mediaFileId = docFileId;
    mediaMime = docMime;
  }

  if (!mentionCheck.text && !hasMedia) {
    return { kind: 'ignored', reason: 'empty_message' };
  }

  const telegramUserId = String(from.id);
  const telegramUsername =
    typeof from.username === 'string' && from.username.trim() !== ''
      ? from.username.trim()
      : undefined;
  const chatId = String(chat.id);
  const msgNum =
    typeof message.message_id === 'number' || typeof message.message_id === 'string'
      ? String(message.message_id)
      : String(update.update_id);

  return {
    kind: 'message',
    envelope: {
      channel: 'telegram',
      messageId: `${update.update_id}_${msgNum}`,
      rawFrom: `tg:${chatId}`,
      fromLid: null,
      resolvedPhone: null,
      telegramUserId,
      ...(telegramUsername ? { telegramUsername } : {}),
      pushName: buildDisplayName(from),
      timestampSec:
        typeof message.date === 'number' ? message.date : Math.floor(Date.now() / 1000),
      text: mentionCheck.text,
      hasMedia,
      ...(mediaMime ? { mediaMime } : {}),
      ...(mediaFileId ? { mediaFileId } : {})
    }
  };
}
