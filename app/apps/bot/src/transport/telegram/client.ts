import { BotTransport, InlineButton, InboundEnvelope, SendTextOptions } from '../interface.js';

const MAX_TELEGRAM_TEXT_LEN = 4000;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

export interface TelegramTransportOptions {
  token: string;
  apiBaseUrl?: string | undefined;
  timeoutMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export interface TelegramBotCommandSpec {
  command: string;
  description: string;
}

export const TELEGRAM_BOT_COMMANDS: readonly TelegramBotCommandSpec[] = [
  { command: 'menu', description: 'Tampilkan menu utama & modul tersedia' },
  { command: 'app', description: 'Buka Mini App Web (Dashboard & Scanner)' },
  { command: 'cari', description: 'Cari material Stock Opname' },
  { command: 'opname', description: 'Hitung atau mutasi stok barang' },
  { command: 'tambah', description: 'Registrasi item material baru' },
  { command: 'lapor', description: 'Buat laporan progres WPL baru' },
  { command: 'lanjut', description: 'Lanjutkan pekerjaan WPL terbuka (WI-xxxx)' },
  { command: 'rekap', description: 'Ringkasan progres WPL per gedung' },
  { command: 'logs', description: 'Riwayat mutasi stok terakhir' },
  { command: 'faq', description: 'Tanya SOP atau cari data pengadaan' },
  { command: 'admin', description: 'Panel kontrol admin (khusus Admin)' },
  { command: 'status', description: 'Cek status izin akun & koneksi GAS' },
  { command: 'batal', description: 'Batalkan wizard aktif saat ini' },
  { command: 'help', description: 'Panduan singkat penggunaan bot' }
];

export interface TelegramUserProfile {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface TelegramRawUpdate {
  update_id: number;
  message?: Record<string, unknown>;
  callback_query?: Record<string, unknown>;
}

interface TelegramApiEnvelope<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: {
    retry_after?: number;
  };
}

export class TelegramApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly retryAfterSec?: number
  ) {
    super(message);
    this.name = 'TelegramApiError';
  }
}

export function stripTelegramChatPrefix(chatId: string): string {
  return chatId.replace(/^tg:/i, '').trim();
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Converts WhatsApp-style formatting (`*bold*` and `` `code` ``) used across
 * existing shared views into safe Telegram HTML without breaking underscores
 * (e.g. `WI_001`) or angle-bracket placeholders (`<kata/id>`).
 */
export function formatWhatsAppMarkdownToTelegramHtml(input: string): string {
  const escaped = escapeHtml(input);
  const parts = escaped.split(/(`[^`\n]+`)/g);

  return parts
    .map((part) => {
      if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
        return `<code>${part.slice(1, -1)}</code>`;
      }
      return part.replace(/\*([^\s*](?:[^*\n]*[^\s*])?)\*/g, '<b>$1</b>');
    })
    .join('');
}

export function splitTelegramText(text: string, maxLen = MAX_TELEGRAM_TEXT_LEN): string[] {
  if (text.length <= maxLen) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > maxLen) {
    let cut = remaining.lastIndexOf('\n', maxLen);
    if (cut < Math.floor(maxLen * 0.4)) {
      cut = remaining.lastIndexOf(' ', maxLen);
    }
    if (cut <= 0) {
      cut = maxLen;
    }
    chunks.push(remaining.slice(0, cut).trimEnd());
    remaining = remaining.slice(cut).trimStart();
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }
  return chunks;
}

function clampUtf8Bytes(value: string, maxBytes = 64): string {
  const buf = Buffer.from(value, 'utf8');
  if (buf.length <= maxBytes) return value;
  let end = maxBytes;
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) {
    end--;
  }
  return buf.subarray(0, end).toString('utf8');
}

type TelegramReplyButton =
  | { text: string; callback_data: string }
  | { text: string; web_app: { url: string } };

function isHttpsWebAppUrl(raw: string | undefined | null): string | null {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
}

function buildTelegramReplyMarkup(
  buttons?: InlineButton[][]
): { inline_keyboard: TelegramReplyButton[][] } | undefined {
  if (!buttons || buttons.length === 0) return undefined;
  const rows = buttons
    .map((row) =>
      row
        .map((btn): TelegramReplyButton | null => {
          const label = btn.text.trim().slice(0, 64);
          if (!label) return null;
          const webApp = isHttpsWebAppUrl(btn.webAppUrl);
          if (webApp) {
            return { text: label, web_app: { url: webApp } };
          }
          const data = btn.data?.trim();
          if (!data) return null;
          return { text: label, callback_data: clampUtf8Bytes(data, 64) };
        })
        .filter((btn): btn is TelegramReplyButton => btn !== null)
    )
    .filter((row) => row.length > 0);
  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

function extensionForMime(mime: string): string {
  const clean = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (clean === 'image/png') return 'png';
  if (clean === 'image/webp') return 'webp';
  return 'jpg';
}

function inferImageMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function looksLikeEntityParseError(err: unknown): boolean {
  if (!(err instanceof TelegramApiError)) return false;
  return (
    err.statusCode === 400 &&
    /can't parse entities|unsupported start tag|unexpected end tag/i.test(err.message)
  );
}

export class TelegramTransport implements BotTransport {
  private readonly token: string;
  private readonly apiBaseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: TelegramTransportOptions) {
    this.token = options.token;
    this.apiBaseUrl = (options.apiBaseUrl ?? 'https://api.telegram.org').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== 'function') {
      throw new Error('No fetch implementation available for TelegramTransport.');
    }
    this.fetchImpl = fn;
  }

  private sanitizeMessage(message: string): string {
    return this.token ? message.split(this.token).join('[REDACTED]') : message;
  }

  private async callJson<T>(
    method: string,
    payload: Record<string, unknown>,
    options?: { timeoutMs?: number; signal?: AbortSignal }
  ): Promise<T> {
    const controller = new AbortController();
    const effectiveTimeout = options?.timeoutMs ?? this.timeoutMs;
    const timer = setTimeout(() => controller.abort(), effectiveTimeout);

    const onExternalAbort = () => controller.abort();
    options?.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await this.fetchImpl(`${this.apiBaseUrl}/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const bodyText = await res.text();
      let parsed: TelegramApiEnvelope<T> | null = null;
      try {
        parsed = JSON.parse(bodyText) as TelegramApiEnvelope<T>;
      } catch {
        parsed = null;
      }

      if (!res.ok || !parsed?.ok) {
        const desc = this.sanitizeMessage(
          parsed?.description ?? `Telegram ${method} failed (HTTP ${res.status})`
        );
        throw new TelegramApiError(
          parsed?.error_code ?? res.status,
          desc,
          parsed?.parameters?.retry_after
        );
      }

      return parsed.result as T;
    } catch (err) {
      if (err instanceof TelegramApiError) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      const error = new Error(this.sanitizeMessage(msg));
      if (err instanceof Error && err.name === 'AbortError') {
        error.name = 'AbortError';
      }
      throw error;
    } finally {
      clearTimeout(timer);
      options?.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async getMe(): Promise<TelegramUserProfile> {
    return this.callJson<TelegramUserProfile>('getMe', {});
  }

  async registerCommands(): Promise<void> {
    await this.callJson<boolean>('setMyCommands', {
      commands: TELEGRAM_BOT_COMMANDS
    });
  }

  async setChatMenuButton(miniAppUrl: string | null): Promise<void> {
    const cleanUrl = isHttpsWebAppUrl(miniAppUrl);
    await this.callJson<boolean>('setChatMenuButton', {
      menu_button: cleanUrl
        ? {
            type: 'web_app',
            text: 'Buka App',
            web_app: { url: cleanUrl }
          }
        : {
            type: 'commands'
          }
    });
  }

  async setWebhook(url: string, secretToken: string): Promise<void> {
    await this.callJson<boolean>('setWebhook', {
      url,
      secret_token: secretToken,
      allowed_updates: ['message', 'callback_query']
    });
  }

  async deleteWebhook(dropPendingUpdates = false): Promise<void> {
    await this.callJson<boolean>('deleteWebhook', {
      drop_pending_updates: dropPendingUpdates
    });
  }

  async getUpdates(
    offset: number,
    timeoutSec = 25,
    signal?: AbortSignal
  ): Promise<TelegramRawUpdate[]> {
    return this.callJson<TelegramRawUpdate[]>(
      'getUpdates',
      {
        offset,
        timeout: timeoutSec,
        allowed_updates: ['message', 'callback_query']
      },
      {
        timeoutMs: Math.max(this.timeoutMs, (timeoutSec + 10) * 1000),
        ...(signal ? { signal } : {})
      }
    );
  }

  async answerCallback(callbackQueryId: string, text?: string): Promise<void> {
    if (!callbackQueryId) return;
    await this.callJson<boolean>('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text: text.slice(0, 200) } : {})
    });
  }

  async sendText(chatId: string, text: string, options?: SendTextOptions): Promise<void> {
    const cleanChatId = stripTelegramChatPrefix(chatId);
    const chunks = splitTelegramText(text, MAX_TELEGRAM_TEXT_LEN);
    const replyMarkup = buildTelegramReplyMarkup(options?.buttons);

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i]!;
      const attachMarkup = replyMarkup && i === chunks.length - 1 ? { reply_markup: replyMarkup } : {};
      try {
        await this.callJson('sendMessage', {
          chat_id: cleanChatId,
          text: formatWhatsAppMarkdownToTelegramHtml(chunk),
          parse_mode: 'HTML',
          ...attachMarkup
        });
      } catch (err) {
        if (!looksLikeEntityParseError(err)) {
          throw err;
        }
        await this.callJson('sendMessage', {
          chat_id: cleanChatId,
          text: chunk,
          ...attachMarkup
        });
      }
    }
  }

  async sendImage(chatId: string, buffer: Buffer, mime: string, caption?: string): Promise<void> {
    const cleanChatId = stripTelegramChatPrefix(chatId);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 30_000));

    try {
      const form = new FormData();
      form.append('chat_id', cleanChatId);
      const ext = extensionForMime(mime);
      form.append('photo', new Blob([new Uint8Array(buffer)], { type: mime }), `image.${ext}`);
      if (caption && caption.trim() !== '') {
        form.append('caption', formatWhatsAppMarkdownToTelegramHtml(caption).slice(0, 1024));
        form.append('parse_mode', 'HTML');
      }

      const res = await this.fetchImpl(`${this.apiBaseUrl}/bot${this.token}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: controller.signal
      });
      if (!res.ok) {
        const bodyText = await res.text();
        throw new TelegramApiError(
          res.status,
          this.sanitizeMessage(`Telegram sendPhoto failed (HTTP ${res.status}): ${bodyText}`)
        );
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async downloadMedia(envelope: InboundEnvelope): Promise<{ buffer: Buffer; mime: string }> {
    const fileId = envelope.mediaFileId?.trim();
    if (!fileId) {
      throw new Error('Lampiran media Telegram tidak memiliki file_id yang dapat diunduh.');
    }

    const fileMeta = await this.callJson<{
      file_id: string;
      file_size?: number;
      file_path?: string;
    }>('getFile', { file_id: fileId });

    if (typeof fileMeta.file_size === 'number' && fileMeta.file_size > MAX_MEDIA_BYTES) {
      throw new Error('Ukuran media melebihi batas maksimum 10 MB.');
    }
    if (!fileMeta.file_path) {
      throw new Error('Telegram getFile tidak mengembalikan file_path.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await this.fetchImpl(
        `${this.apiBaseUrl}/file/bot${this.token}/${fileMeta.file_path}`,
        { method: 'GET', signal: controller.signal }
      );
      if (!res.ok) {
        throw new TelegramApiError(
          res.status,
          this.sanitizeMessage(`Gagal mengunduh media Telegram (HTTP ${res.status}).`)
        );
      }

      const ab = await res.arrayBuffer();
      const buffer = Buffer.from(ab);
      if (buffer.length === 0) {
        throw new Error('File media Telegram kosong.');
      }
      if (buffer.length > MAX_MEDIA_BYTES) {
        throw new Error('Ukuran media melebihi batas maksimum 10 MB.');
      }

      const headerMime = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      const mime =
        envelope.mediaMime?.startsWith('image/')
          ? envelope.mediaMime
          : headerMime?.startsWith('image/')
            ? headerMime
            : inferImageMimeFromPath(fileMeta.file_path);

      return { buffer, mime };
    } finally {
      clearTimeout(timer);
    }
  }

  async resolvePhoneFromLid(): Promise<string | null> {
    return null;
  }
}
