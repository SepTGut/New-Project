import { InboundEnvelope, WhatsAppTransport } from '../interface.js';

export interface WahaTransportOptions {
  baseUrl: string;
  apiKey: string;
  session: string;
  timeoutMs?: number | undefined;
  maxMediaBytes?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export const DEFAULT_MAX_MEDIA_BYTES = 10 * 1024 * 1024;

function rewriteContainerMediaUrl(rawUrl: string, baseUrl: string): string {
  const base = new URL(baseUrl);
  if (rawUrl.startsWith('/')) {
    return new URL(rawUrl, base).toString();
  }
  const target = new URL(rawUrl);
  if (
    target.hostname === 'localhost' ||
    target.hostname === '127.0.0.1' ||
    target.hostname === '0.0.0.0'
  ) {
    target.protocol = base.protocol;
    target.host = base.host;
  }
  return target.toString();
}

function extractPhoneDigits(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const beforeAt = raw.split('@')[0] ?? '';
  const digits = beforeAt.replace(/\D/g, '');
  if (digits.length >= 8 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export class WahaTransport implements WhatsAppTransport {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly session: string;
  private readonly timeoutMs: number;
  private readonly maxMediaBytes: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: WahaTransportOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.session = options.session;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxMediaBytes = options.maxMediaBytes ?? DEFAULT_MAX_MEDIA_BYTES;
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== 'function') {
      throw new Error('No fetch implementation available for WahaTransport.');
    }
    this.fetchImpl = fn;
  }

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const headers = new Headers(init.headers);
    headers.set('X-Api-Key', this.apiKey);

    try {
      return await this.fetchImpl(url, {
        ...init,
        headers,
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async sendText(chatId: string, text: string): Promise<void> {
    const res = await this.request(`${this.baseUrl}/api/sendText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        session: this.session,
        chatId,
        text
      })
    });
    if (!res.ok) {
      throw new Error(`WAHA sendText failed (HTTP ${res.status})`);
    }
  }

  async sendImage(
    chatId: string,
    buffer: Buffer,
    mime: string,
    caption?: string
  ): Promise<void> {
    const ext = mime === 'image/png' ? 'png' : 'jpg';
    const body: Record<string, unknown> = {
      session: this.session,
      chatId,
      file: {
        mimetype: mime,
        data: buffer.toString('base64'),
        filename: `attachment.${ext}`
      }
    };
    if (caption !== undefined && caption !== '') {
      body.caption = caption;
    }

    const res = await this.request(`${this.baseUrl}/api/sendImage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      throw new Error(`WAHA sendImage failed (HTTP ${res.status})`);
    }
  }

  async downloadMedia(envelope: InboundEnvelope): Promise<{ buffer: Buffer; mime: string }> {
    if (!envelope.mediaUrl) {
      throw new Error('Pesan tidak memiliki mediaUrl.');
    }
    const resolvedUrl = rewriteContainerMediaUrl(envelope.mediaUrl, this.baseUrl);
    const res = await this.request(resolvedUrl, { method: 'GET' });
    if (!res.ok) {
      throw new Error(`WAHA downloadMedia failed (HTTP ${res.status})`);
    }

    const contentLengthHeader = res.headers.get('content-length');
    if (contentLengthHeader) {
      const len = Number(contentLengthHeader);
      if (Number.isFinite(len) && len > this.maxMediaBytes) {
        throw new Error(`Ukuran media (${len} bytes) melebihi batas ${this.maxMediaBytes} bytes.`);
      }
    }

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length > this.maxMediaBytes) {
      throw new Error(
        `Ukuran media (${buffer.length} bytes) melebihi batas ${this.maxMediaBytes} bytes.`
      );
    }

    const mime =
      res.headers.get('content-type')?.split(';')[0]?.trim() ||
      envelope.mediaMime ||
      'application/octet-stream';

    return { buffer, mime };
  }

  async resolvePhoneFromLid(lid: string): Promise<string | null> {
    const clean = lid.trim();
    if (!clean) return null;
    try {
      const res = await this.request(
        `${this.baseUrl}/api/${encodeURIComponent(this.session)}/lids/${encodeURIComponent(clean)}`
      );
      if (!res.ok) return null;
      const json = (await res.json()) as Record<string, unknown>;
      return (
        extractPhoneDigits(json.pn) ??
        extractPhoneDigits(json.phone) ??
        extractPhoneDigits(json.phoneNumber) ??
        extractPhoneDigits(json.jid)
      );
    } catch {
      return null;
    }
  }
}
