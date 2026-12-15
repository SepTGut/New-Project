import { ApiEnvelope, FaqSearchResult, OperatorBinding } from '@app/shared';

export type WizardModule = 'stock' | 'wpl';

export interface WizardSession {
  chatId: string;
  module: WizardModule;
  step: string;
  state: Record<string, unknown>;
  expiresAt: string;
  updatedAt: string;
}

export interface ResolvedIdentityResult {
  rawFrom: string;
  resolvedPhone: string | null;
  binding: OperatorBinding | null;
  authorized: boolean;
}

export interface BotApiClient {
  resolveIdentity(rawFrom: string, pushName?: string): Promise<ApiEnvelope<ResolvedIdentityResult>>;
  getSession(chatId: string): Promise<ApiEnvelope<{ session: WizardSession | null }>>;
  putSession(
    chatId: string,
    module: WizardModule,
    step: string,
    state: Record<string, unknown>,
    ttlSeconds?: number
  ): Promise<ApiEnvelope<{ session: WizardSession }>>;
  deleteSession(chatId: string): Promise<ApiEnvelope<{ deleted: boolean }>>;
  callOpname<T = unknown>(
    action: string,
    payload?: Record<string, unknown>
  ): Promise<ApiEnvelope<T>>;
  callWpl<T = unknown>(
    action: string,
    payload?: Record<string, unknown>
  ): Promise<ApiEnvelope<T>>;
  searchFaq(query: string, limit?: number): Promise<ApiEnvelope<FaqSearchResult>>;
}

export interface HttpBotApiClientOptions {
  baseUrl: string;
  internalSecret: string;
  defaultTimeoutMs?: number | undefined;
  photoTimeoutMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
}

function isAbortError(err: unknown): boolean {
  return (
    err !== null &&
    typeof err === 'object' &&
    ((err as { name?: unknown }).name === 'AbortError' ||
      (err as { name?: unknown }).name === 'TimeoutError')
  );
}

export class HttpBotApiClient implements BotApiClient {
  private readonly baseUrl: string;
  private readonly internalSecret: string;
  private readonly defaultTimeoutMs: number;
  private readonly photoTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpBotApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.internalSecret = options.internalSecret;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
    this.photoTimeoutMs = options.photoTimeoutMs ?? 65_000;
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== 'function') {
      throw new Error('No fetch implementation available for HttpBotApiClient.');
    }
    this.fetchImpl = fn;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
    timeoutMs = this.defaultTimeoutMs
  ): Promise<ApiEnvelope<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers: Record<string, string> = {
      'X-Internal-Bot-Secret': this.internalSecret
    };
    const init: RequestInit = {
      method,
      headers,
      signal: controller.signal
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      init.body = JSON.stringify(body);
    }

    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, init);
      const text = await res.text();
      try {
        return JSON.parse(text) as ApiEnvelope<T>;
      } catch {
        return {
          ok: false,
          data: null,
          error: {
            code: 'INTERNAL_ERROR',
            message: `Respons API internal tidak valid (HTTP ${res.status}).`
          },
          meta: {
            source: 'gas-live',
            requestId: 'bot-client',
            timestamp: new Date().toISOString()
          }
        };
      }
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: {
          code: isAbortError(err) ? 'TIMEOUT' : 'OFFLINE',
          message: isAbortError(err)
            ? `Permintaan ke API internal timeout (${timeoutMs} ms).`
            : `Gagal terhubung ke API internal: ${err instanceof Error ? err.message : String(err)}`
        },
        meta: {
          source: 'gas-live',
          requestId: 'bot-client',
          timestamp: new Date().toISOString()
        }
      };
    } finally {
      clearTimeout(timer);
    }
  }

  resolveIdentity(
    rawFrom: string,
    pushName?: string
  ): Promise<ApiEnvelope<ResolvedIdentityResult>> {
    const payload: Record<string, unknown> = { rawFrom };
    if (pushName !== undefined && pushName !== '') {
      payload.pushName = pushName;
    }
    return this.request<ResolvedIdentityResult>(
      'POST',
      '/internal/bot/identity/resolve',
      payload
    );
  }

  getSession(chatId: string): Promise<ApiEnvelope<{ session: WizardSession | null }>> {
    return this.request<{ session: WizardSession | null }>(
      'GET',
      `/internal/bot/sessions/${encodeURIComponent(chatId)}`
    );
  }

  putSession(
    chatId: string,
    module: WizardModule,
    step: string,
    state: Record<string, unknown>,
    ttlSeconds?: number
  ): Promise<ApiEnvelope<{ session: WizardSession }>> {
    const payload: Record<string, unknown> = { module, step, state };
    if (ttlSeconds !== undefined) {
      payload.ttlSeconds = ttlSeconds;
    }
    return this.request<{ session: WizardSession }>(
      'PUT',
      `/internal/bot/sessions/${encodeURIComponent(chatId)}`,
      payload
    );
  }

  deleteSession(chatId: string): Promise<ApiEnvelope<{ deleted: boolean }>> {
    return this.request<{ deleted: boolean }>(
      'DELETE',
      `/internal/bot/sessions/${encodeURIComponent(chatId)}`
    );
  }

  callOpname<T = unknown>(
    action: string,
    payload: Record<string, unknown> = {}
  ): Promise<ApiEnvelope<T>> {
    const hasPhoto = Boolean(payload.photo);
    return this.request<T>(
      'POST',
      `/internal/bot/gas/opname/${encodeURIComponent(action)}`,
      payload,
      hasPhoto ? this.photoTimeoutMs : this.defaultTimeoutMs
    );
  }

  callWpl<T = unknown>(
    action: string,
    payload: Record<string, unknown> = {}
  ): Promise<ApiEnvelope<T>> {
    const hasPhoto = Boolean(payload.fotoMulai || payload.fotoSelesai);
    return this.request<T>(
      'POST',
      `/internal/bot/gas/wpl/${encodeURIComponent(action)}`,
      payload,
      hasPhoto ? this.photoTimeoutMs : this.defaultTimeoutMs
    );
  }

  searchFaq(query: string, limit = 5): Promise<ApiEnvelope<FaqSearchResult>> {
    return this.request<FaqSearchResult>('POST', '/internal/bot/faq/search', { query, limit });
  }
}
