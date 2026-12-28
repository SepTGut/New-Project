import {
  ApiEnvelope,
  AppRole,
  BotChannel,
  BotOperatorBinding,
  FaqSearchResult
} from '@app/shared';

export type WizardModule = 'stock' | 'wpl';

export interface BotAdminActor {
  channel: BotChannel;
  actorId: string;
}

export interface BotAdminSummary {
  sqliteOk: boolean;
  waEnabled: boolean;
  waha: { ok: boolean; status: string };
  telegram: {
    enabled: boolean;
    mode: 'polling' | 'webhook';
    ok: boolean;
    bot: { id: number; username: string | null; firstName: string } | null;
    webhookUrl: string | null;
    error?: string | undefined;
    source?: 'admin_db' | 'env' | undefined;
    hasToken?: boolean | undefined;
    maskedToken?: string | null | undefined;
    allowGroups?: boolean | undefined;
  };
  opnameHealthy: boolean;
  wplHealthy: boolean;
  counts: {
    pendingTelegram: number;
    pendingLids: number;
    telegramBindings: number;
    activeTelegramBindings: number;
    phoneBindings: number;
    activePhoneBindings: number;
  };
}

export interface BotPendingTelegramUser {
  telegramUserId: string;
  chatId: string;
  username: string | null;
  displayName: string | null;
  seenAt: string;
  updatedAt: string;
}

export interface BotTelegramBindingItem {
  telegramUserId: string;
  username: string | null;
  displayName: string | null;
  operatorName: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  active: boolean;
  boundBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BotPhoneBindingItem {
  phoneE164: string;
  operatorName: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  active: boolean;
  boundBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BotPendingLidItem {
  lid: string;
  phoneE164: string | null;
  pushName: string | null;
  source: string;
  seenAt: string;
  updatedAt: string;
}

export interface BotAuditEventItem {
  id: number;
  actor: string;
  channel: string;
  action: string;
  target: string | null;
  ok: boolean;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

export interface WizardSession {
  chatId: string;
  module: WizardModule;
  step: string;
  state: Record<string, unknown>;
  expiresAt: string;
  updatedAt: string;
}

export interface ResolvedIdentityResult {
  channel?: BotChannel | undefined;
  rawFrom: string;
  resolvedPhone: string | null;
  telegramUserId?: string | null | undefined;
  binding: BotOperatorBinding | null;
  authorized: boolean;
}

export interface ResolveIdentityOptions {
  channel?: BotChannel | undefined;
  telegramUserId?: string | undefined;
  username?: string | undefined;
}

export interface TelegramRuntimeConfig {
  enabled: boolean;
  botToken: string;
  mode: 'polling' | 'webhook';
  webhookUrl: string;
  webhookSecret: string;
  allowGroups: boolean;
  miniAppUrl?: string | undefined;
  source?: 'admin_db' | 'env' | undefined;
}

export interface BotApiClient {
  resolveIdentity(
    rawFrom: string,
    pushName?: string,
    options?: ResolveIdentityOptions
  ): Promise<ApiEnvelope<ResolvedIdentityResult>>;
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
    payload?: Record<string, unknown>,
    channel?: BotChannel
  ): Promise<ApiEnvelope<T>>;
  callWpl<T = unknown>(
    action: string,
    payload?: Record<string, unknown>,
    channel?: BotChannel
  ): Promise<ApiEnvelope<T>>;
  searchFaq(query: string, limit?: number): Promise<ApiEnvelope<FaqSearchResult>>;
  getTelegramRuntimeConfig?(): Promise<ApiEnvelope<TelegramRuntimeConfig>>;
  adminGetSummary?(actor: BotAdminActor): Promise<ApiEnvelope<BotAdminSummary>>;
  adminListPendingTelegram?(actor: BotAdminActor): Promise<ApiEnvelope<BotPendingTelegramUser[]>>;
  adminApprovePendingTelegram?(
    actor: BotAdminActor,
    telegramUserId: string,
    input: {
      operatorName?: string | undefined;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
    }
  ): Promise<ApiEnvelope<BotTelegramBindingItem>>;
  adminDismissPendingTelegram?(
    actor: BotAdminActor,
    telegramUserId: string
  ): Promise<ApiEnvelope<{ deleted: boolean; telegramUserId: string }>>;
  adminListTelegramBindings?(actor: BotAdminActor): Promise<ApiEnvelope<BotTelegramBindingItem[]>>;
  adminUpdateTelegramBinding?(
    actor: BotAdminActor,
    telegramUserId: string,
    patch: Partial<{
      active: boolean;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
    }>
  ): Promise<ApiEnvelope<BotTelegramBindingItem>>;
  adminListPhoneBindings?(
    actor: BotAdminActor
  ): Promise<ApiEnvelope<{ bindings: BotPhoneBindingItem[]; pendingLids: BotPendingLidItem[] }>>;
  adminUpdatePhoneBinding?(
    actor: BotAdminActor,
    phoneE164: string,
    patch: Partial<{
      active: boolean;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
    }>
  ): Promise<ApiEnvelope<BotPhoneBindingItem>>;
  adminListAudit?(actor: BotAdminActor, limit?: number): Promise<ApiEnvelope<BotAuditEventItem[]>>;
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

  async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    timeoutMs = this.defaultTimeoutMs,
    extraHeaders?: Record<string, string>
  ): Promise<ApiEnvelope<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers: Record<string, string> = {
      'X-Internal-Bot-Secret': this.internalSecret,
      ...(extraHeaders ?? {})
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
    pushName?: string,
    options?: ResolveIdentityOptions
  ): Promise<ApiEnvelope<ResolvedIdentityResult>> {
    const payload: Record<string, unknown> = {
      rawFrom,
      channel: options?.channel ?? (rawFrom.startsWith('tg:') ? 'telegram' : 'whatsapp')
    };
    if (pushName !== undefined && pushName !== '') {
      payload.pushName = pushName;
    }
    if (options?.telegramUserId !== undefined && options.telegramUserId !== '') {
      payload.telegramUserId = options.telegramUserId;
    }
    if (options?.username !== undefined && options.username !== '') {
      payload.username = options.username;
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
    payload: Record<string, unknown> = {},
    channel: BotChannel = 'whatsapp'
  ): Promise<ApiEnvelope<T>> {
    const hasPhoto = Boolean(payload.photo);
    return this.request<T>(
      'POST',
      `/internal/bot/gas/opname/${encodeURIComponent(action)}`,
      payload,
      hasPhoto ? this.photoTimeoutMs : this.defaultTimeoutMs,
      { 'X-Bot-Channel': channel }
    );
  }

  callWpl<T = unknown>(
    action: string,
    payload: Record<string, unknown> = {},
    channel: BotChannel = 'whatsapp'
  ): Promise<ApiEnvelope<T>> {
    const hasPhoto = Boolean(payload.fotoMulai || payload.fotoSelesai);
    return this.request<T>(
      'POST',
      `/internal/bot/gas/wpl/${encodeURIComponent(action)}`,
      payload,
      hasPhoto ? this.photoTimeoutMs : this.defaultTimeoutMs,
      { 'X-Bot-Channel': channel }
    );
  }

  searchFaq(query: string, limit = 5): Promise<ApiEnvelope<FaqSearchResult>> {
    return this.request<FaqSearchResult>('POST', '/internal/bot/faq/search', { query, limit });
  }

  getTelegramRuntimeConfig(): Promise<ApiEnvelope<TelegramRuntimeConfig>> {
    return this.request<TelegramRuntimeConfig>('GET', '/internal/bot/telegram/config');
  }

  private adminHeaders(actor: BotAdminActor): Record<string, string> {
    return {
      'X-Bot-Channel': actor.channel,
      'X-Bot-Actor-Channel': actor.channel,
      'X-Bot-Actor-Id': actor.actorId
    };
  }

  adminGetSummary(actor: BotAdminActor): Promise<ApiEnvelope<BotAdminSummary>> {
    return this.request<BotAdminSummary>(
      'GET',
      '/internal/bot/admin/summary',
      undefined,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }

  adminListPendingTelegram(
    actor: BotAdminActor
  ): Promise<ApiEnvelope<BotPendingTelegramUser[]>> {
    return this.request<BotPendingTelegramUser[]>(
      'GET',
      '/internal/bot/admin/pending-telegram',
      undefined,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }

  adminApprovePendingTelegram(
    actor: BotAdminActor,
    telegramUserId: string,
    input: {
      operatorName?: string | undefined;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
    }
  ): Promise<ApiEnvelope<BotTelegramBindingItem>> {
    return this.request<BotTelegramBindingItem>(
      'POST',
      `/internal/bot/admin/pending-telegram/${encodeURIComponent(telegramUserId)}/approve`,
      input,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }

  adminDismissPendingTelegram(
    actor: BotAdminActor,
    telegramUserId: string
  ): Promise<ApiEnvelope<{ deleted: boolean; telegramUserId: string }>> {
    return this.request<{ deleted: boolean; telegramUserId: string }>(
      'DELETE',
      `/internal/bot/admin/pending-telegram/${encodeURIComponent(telegramUserId)}`,
      undefined,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }

  adminListTelegramBindings(
    actor: BotAdminActor
  ): Promise<ApiEnvelope<BotTelegramBindingItem[]>> {
    return this.request<BotTelegramBindingItem[]>(
      'GET',
      '/internal/bot/admin/telegram-bindings',
      undefined,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }

  adminUpdateTelegramBinding(
    actor: BotAdminActor,
    telegramUserId: string,
    patch: Partial<{
      active: boolean;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
    }>
  ): Promise<ApiEnvelope<BotTelegramBindingItem>> {
    return this.request<BotTelegramBindingItem>(
      'PATCH',
      `/internal/bot/admin/telegram-bindings/${encodeURIComponent(telegramUserId)}`,
      patch,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }

  adminListPhoneBindings(
    actor: BotAdminActor
  ): Promise<ApiEnvelope<{ bindings: BotPhoneBindingItem[]; pendingLids: BotPendingLidItem[] }>> {
    return this.request<{ bindings: BotPhoneBindingItem[]; pendingLids: BotPendingLidItem[] }>(
      'GET',
      '/internal/bot/admin/phone-bindings',
      undefined,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }

  adminUpdatePhoneBinding(
    actor: BotAdminActor,
    phoneE164: string,
    patch: Partial<{
      active: boolean;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
    }>
  ): Promise<ApiEnvelope<BotPhoneBindingItem>> {
    return this.request<BotPhoneBindingItem>(
      'PATCH',
      `/internal/bot/admin/phone-bindings/${encodeURIComponent(phoneE164)}`,
      patch,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }

  adminListAudit(actor: BotAdminActor, limit = 15): Promise<ApiEnvelope<BotAuditEventItem[]>> {
    return this.request<BotAuditEventItem[]>(
      'GET',
      `/internal/bot/admin/audit?limit=${encodeURIComponent(String(limit))}`,
      undefined,
      this.defaultTimeoutMs,
      this.adminHeaders(actor)
    );
  }
}
