import {
  ApiEnvelope,
  AppRole,
  FaqSearchResult,
  FaqSopCreateInput,
  FaqSopItem,
  FaqSopUpdateInput,
  OpnameAddResult,
  OpnameApplyResult,
  OpnameCreateItemInput,
  OpnameGetData,
  OpnameListData,
  OpnameLogsData,
  OpnameMovementInput,
  OpnameSearchData,
  OpnameSetBadInput,
  OpnameSetBadResult,
  ProcurementImportRow,
  WplBootstrapData,
  WplBuildingRekap,
  WplJobDetailData,
  WplMasterFilter,
  WplMasterPoint,
  WplMasterSyncResult,
  WplReportInput,
  WplReportRow,
  WplReportSubmitResult,
  WplWorkItem
} from '@app/shared/browser';

export interface PublicUser {
  id: number;
  username: string;
  displayName: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  isSharedKiosk: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PhoneBindingItem {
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

export interface PendingLidItem {
  lid: string;
  phoneE164: string | null;
  pushName: string | null;
  source: string;
  seenAt: string;
  updatedAt: string;
}

export interface AuditEventItem {
  id: number;
  actor: string;
  channel: string;
  action: string;
  target: string | null;
  ok: boolean;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

export interface WahaBotStatusData {
  enabled?: boolean | undefined;
  name: string;
  status: string;
  me?: { id?: string; pushName?: string } | null;
}

export interface TelegramStatusData {
  enabled: boolean;
  mode: 'polling' | 'webhook';
  ok: boolean;
  bot: {
    id: number;
    username: string | null;
    firstName: string;
  } | null;
  webhookUrl: string | null;
  pendingUpdateCount?: number | undefined;
  error?: string | undefined;
  source?: 'admin_db' | 'env' | undefined;
  hasToken?: boolean | undefined;
  maskedToken?: string | null | undefined;
  allowGroups?: boolean | undefined;
  miniAppUrl?: string | null | undefined;
  updatedAt?: string | null | undefined;
  updatedBy?: string | null | undefined;
}

export interface TelegramConfigSaveResult {
  status: TelegramStatusData;
  botReloaded: boolean;
  botReloadError?: string | undefined;
}

export interface TelegramConfigResetResult extends TelegramConfigSaveResult {
  reset: boolean;
}

export interface TelegramBindingItem {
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

export interface PendingTelegramUserItem {
  telegramUserId: string;
  chatId: string;
  username: string | null;
  displayName: string | null;
  seenAt: string;
  updatedAt: string;
}

export interface DeepHealthData {
  sqlite: { ok: boolean };
  opname: { ok: boolean; data?: unknown; error?: { code?: string; message?: string } | null };
  wpl: { ok: boolean; data?: unknown; error?: { code?: string; message?: string } | null };
  waha: { enabled?: boolean; ok: boolean; status: string; me?: { id?: string; pushName?: string } | null };
  telegram?: TelegramStatusData | undefined;
}

function makeClientErrorEnvelope(code: 'OFFLINE' | 'TIMEOUT' | 'INTERNAL_ERROR', message: string): ApiEnvelope<never> {
  return {
    ok: false,
    data: null,
    error: { code, message },
    meta: {
      source: 'offline-outbox',
      requestId: 'browser-client',
      timestamp: new Date().toISOString()
    }
  };
}

function isAbortError(err: unknown): boolean {
  return (
    err !== null &&
    typeof err === 'object' &&
    ((err as { name?: unknown }).name === 'AbortError' ||
      (err as { name?: unknown }).name === 'TimeoutError')
  );
}

export class ApiHttpClient {
  private accessToken: string | null = null;
  private refreshPromise: Promise<boolean> | null = null;

  constructor(private readonly fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)) {}

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    opts: {
      body?: unknown;
      timeoutMs?: number;
      skipAuthRefresh?: boolean;
    } = {}
  ): Promise<ApiEnvelope<T>> {
    const timeoutMs = opts.timeoutMs ?? 25_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers: Record<string, string> = {};
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }
    if (method !== 'GET') {
      headers['X-Requested-With'] = 'opname-pwa';
    }

    const init: RequestInit = {
      method,
      headers,
      credentials: 'include',
      signal: controller.signal
    };

    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      init.body = JSON.stringify(opts.body);
    }

    try {
      const response = await this.fetchImpl(url, init);
      if (
        response.status === 401 &&
        !opts.skipAuthRefresh &&
        url !== '/api/auth/login' &&
        url !== '/api/auth/refresh'
      ) {
        const refreshed = await this.tryRefreshOnce();
        if (refreshed) {
          clearTimeout(timer);
          return this.request<T>(method, url, { ...opts, skipAuthRefresh: true });
        }
      }

      const text = await response.text();
      try {
        return JSON.parse(text) as ApiEnvelope<T>;
      } catch {
        return makeClientErrorEnvelope(
          'INTERNAL_ERROR',
          `Respons server tidak valid (HTTP ${response.status}).`
        );
      }
    } catch (err) {
      if (isAbortError(err)) {
        return makeClientErrorEnvelope(
          'TIMEOUT',
          `Permintaan ke server timeout setelah ${Math.round(timeoutMs / 1000)} detik.`
        );
      }
      return makeClientErrorEnvelope(
        'OFFLINE',
        'Koneksi ke server terputus atau perangkat sedang offline.'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async tryRefreshOnce(): Promise<boolean> {
    if (!this.refreshPromise) {
      this.refreshPromise = (async () => {
        const res = await this.request<{ user: PublicUser; accessToken: string }>(
          'POST',
          '/api/auth/refresh',
          { body: {}, skipAuthRefresh: true }
        );
        if (res.ok && res.data?.accessToken) {
          this.accessToken = res.data.accessToken;
          return true;
        }
        this.accessToken = null;
        return false;
      })().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  // ── Auth ───────────────────────────────────────────────────────────────────
  login(username: string, password: string) {
    return this.request<{ user: PublicUser; accessToken: string }>('POST', '/api/auth/login', {
      body: { username, password },
      skipAuthRefresh: true
    });
  }

  loginWithTelegramWebApp(initData: string) {
    return this.request<{ user: PublicUser; accessToken: string }>(
      'POST',
      '/api/auth/telegram-webapp',
      {
        body: { initData },
        skipAuthRefresh: true
      }
    );
  }

  logout() {
    return this.request<{ loggedOut: boolean }>('POST', '/api/auth/logout', {
      body: {},
      skipAuthRefresh: true
    });
  }

  me() {
    return this.request<{ user: PublicUser }>('GET', '/api/auth/me');
  }

  // ── Stock Opname ───────────────────────────────────────────────────────────
  listOpnameItems(query = '', limit?: number) {
    const params = new URLSearchParams();
    if (query.trim()) params.set('query', query.trim());
    if (limit !== undefined) params.set('limit', String(limit));
    const qs = params.toString();
    return this.request<OpnameListData | OpnameSearchData>(
      'GET',
      `/api/opname/items${qs ? `?${qs}` : ''}`
    );
  }

  getOpnameItem(key: string) {
    return this.request<OpnameGetData>('GET', `/api/opname/items/${encodeURIComponent(key)}`);
  }

  listOpnameLogs(limit = 100) {
    return this.request<OpnameLogsData>('GET', `/api/opname/logs?limit=${limit}`);
  }

  applyOpnameMovement(input: Omit<OpnameMovementInput, 'by'> & { by?: string | undefined }) {
    return this.request<OpnameApplyResult>('POST', '/api/opname/movements', {
      body: input,
      timeoutMs: input.photo ? 60_000 : 25_000
    });
  }

  createOpnameItem(input: Omit<OpnameCreateItemInput, 'by'> & { by?: string | undefined }) {
    return this.request<OpnameAddResult>('POST', '/api/opname/items', {
      body: input,
      timeoutMs: input.photo ? 60_000 : 25_000
    });
  }

  setOpnameBadFlag(input: Omit<OpnameSetBadInput, 'by'> & { by?: string | undefined }) {
    return this.request<OpnameSetBadResult>('POST', '/api/opname/bad-flag', {
      body: input
    });
  }

  // ── WPL ────────────────────────────────────────────────────────────────────
  getWplBootstrap() {
    return this.request<WplBootstrapData>('GET', '/api/wpl/bootstrap');
  }

  listWplMaster(filter: WplMasterFilter = {}) {
    const params = new URLSearchParams();
    if (filter.gedung) params.set('gedung', filter.gedung);
    if (filter.sub) params.set('sub', filter.sub);
    if (filter.query) params.set('query', filter.query);
    const qs = params.toString();
    return this.request<WplMasterPoint[]>('GET', `/api/wpl/master${qs ? `?${qs}` : ''}`);
  }

  listWplJobs(onlyOpen = true) {
    return this.request<WplWorkItem[]>('GET', `/api/wpl/jobs?onlyOpen=${onlyOpen ? 'true' : 'false'}`);
  }

  getWplJobDetail(idPekerjaan: string) {
    return this.request<WplJobDetailData>('GET', `/api/wpl/jobs/${encodeURIComponent(idPekerjaan)}`);
  }

  listWplReports(query = '', limit = 50) {
    const params = new URLSearchParams();
    if (query.trim()) params.set('query', query.trim());
    params.set('limit', String(limit));
    return this.request<WplReportRow[]>('GET', `/api/wpl/reports?${params.toString()}`);
  }

  getWplRekap() {
    return this.request<WplBuildingRekap[]>('GET', '/api/wpl/rekap');
  }

  submitWplReport(
    input: Omit<WplReportInput, 'user' | 'source'> & { user?: string | undefined }
  ) {
    return this.request<WplReportSubmitResult>('POST', '/api/wpl/reports', {
      body: input,
      timeoutMs: input.fotoMulai || input.fotoSelesai ? 60_000 : 25_000
    });
  }

  syncWplMaster(urlOrId: string, tabName?: string) {
    const body: Record<string, unknown> = { urlOrId };
    if (tabName !== undefined && tabName.trim() !== '') {
      body.tabName = tabName.trim();
    }
    return this.request<WplMasterSyncResult>('POST', '/api/admin/wpl/master/sync', {
      body,
      timeoutMs: 60_000
    });
  }

  // ── Admin ──────────────────────────────────────────────────────────────────
  listUsers() {
    return this.request<PublicUser[]>('GET', '/api/admin/users');
  }

  createUser(input: {
    username: string;
    displayName: string;
    password: string;
    role: AppRole;
    allowOpname: boolean;
    allowWpl: boolean;
    isSharedKiosk?: boolean;
  }) {
    return this.request<PublicUser>('POST', '/api/admin/users', { body: input });
  }

  listPhoneBindings() {
    return this.request<PhoneBindingItem[]>('GET', '/api/admin/phone-bindings');
  }

  upsertPhoneBinding(input: {
    phoneE164: string;
    operatorName: string;
    role: AppRole;
    allowOpname: boolean;
    allowWpl: boolean;
    active: boolean;
  }) {
    return this.request<PhoneBindingItem>('POST', '/api/admin/phone-bindings', { body: input });
  }

  updatePhoneBinding(
    phoneE164: string,
    patch: Partial<{
      operatorName: string;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
      active: boolean;
    }>
  ) {
    return this.request<PhoneBindingItem>(
      'PATCH',
      `/api/admin/phone-bindings/${encodeURIComponent(phoneE164)}`,
      { body: patch }
    );
  }

  deletePhoneBinding(phoneE164: string) {
    return this.request<{ deleted: boolean }>(
      'DELETE',
      `/api/admin/phone-bindings/${encodeURIComponent(phoneE164)}`
    );
  }

  listPendingLids() {
    return this.request<PendingLidItem[]>('GET', '/api/admin/lids/pending');
  }

  linkLid(lid: string, phoneE164: string) {
    return this.request<PendingLidItem>('POST', `/api/admin/lids/${encodeURIComponent(lid)}/link`, {
      body: { phoneE164 }
    });
  }

  getBotStatus() {
    return this.request<WahaBotStatusData>('GET', '/api/admin/bot/status');
  }

  getBotQr() {
    return this.request<{ contentType: string; dataUrl: string }>('GET', '/api/admin/bot/qr');
  }

  requestBotPairingCode(phoneNumber: string) {
    return this.request<{ code: string }>('POST', '/api/admin/bot/pairing-code', {
      body: { phoneNumber }
    });
  }

  resetBotSession() {
    return this.request<{ restarted: boolean; status?: string }>('POST', '/api/admin/bot/reset-session', {
      body: {}
    });
  }

  getTelegramStatus() {
    return this.request<TelegramStatusData>('GET', '/api/admin/telegram/status');
  }

  updateTelegramConfig(input: {
    enabled: boolean;
    botToken?: string;
    allowGroups?: boolean;
    miniAppUrl?: string;
  }) {
    return this.request<TelegramConfigSaveResult>('PUT', '/api/admin/telegram/config', {
      body: input
    });
  }

  resetTelegramConfig() {
    return this.request<TelegramConfigResetResult>('DELETE', '/api/admin/telegram/config');
  }

  listTelegramBindings() {
    return this.request<TelegramBindingItem[]>('GET', '/api/admin/telegram/bindings');
  }

  upsertTelegramBinding(input: {
    telegramUserId: string;
    operatorName: string;
    role: AppRole;
    allowOpname: boolean;
    allowWpl: boolean;
    active: boolean;
    username?: string | null;
    displayName?: string | null;
  }) {
    return this.request<TelegramBindingItem>('POST', '/api/admin/telegram/bindings', {
      body: input
    });
  }

  updateTelegramBinding(
    telegramUserId: string,
    patch: Partial<{
      operatorName: string;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
      active: boolean;
    }>
  ) {
    return this.request<TelegramBindingItem>(
      'PATCH',
      `/api/admin/telegram/bindings/${encodeURIComponent(telegramUserId)}`,
      { body: patch }
    );
  }

  deleteTelegramBinding(telegramUserId: string) {
    return this.request<{ deleted: boolean; telegramUserId: string }>(
      'DELETE',
      `/api/admin/telegram/bindings/${encodeURIComponent(telegramUserId)}`
    );
  }

  listPendingTelegramUsers() {
    return this.request<PendingTelegramUserItem[]>('GET', '/api/admin/telegram/pending');
  }

  approvePendingTelegramUser(
    telegramUserId: string,
    input: {
      operatorName?: string;
      role: AppRole;
      allowOpname: boolean;
      allowWpl: boolean;
    }
  ) {
    return this.request<TelegramBindingItem>(
      'POST',
      `/api/admin/telegram/pending/${encodeURIComponent(telegramUserId)}/approve`,
      { body: input }
    );
  }

  dismissPendingTelegramUser(telegramUserId: string) {
    return this.request<{ deleted: boolean; telegramUserId: string }>(
      'DELETE',
      `/api/admin/telegram/pending/${encodeURIComponent(telegramUserId)}`
    );
  }

  getDeepHealth() {
    return this.request<DeepHealthData>('GET', '/api/admin/health/deep');
  }

  listAuditEvents(limit = 50) {
    return this.request<AuditEventItem[]>('GET', `/api/admin/audit?limit=${limit}`);
  }

  // ── Dual-Engine FAQ & Procurement ──────────────────────────────────────────
  searchFaq(query = '', limit = 100) {
    const params = new URLSearchParams();
    if (query.trim()) params.set('query', query.trim());
    params.set('limit', String(limit));
    return this.request<FaqSearchResult>('GET', `/api/faq/search?${params.toString()}`);
  }

  listAdminSopFaqs() {
    return this.request<FaqSopItem[]>('GET', '/api/admin/faq/sop');
  }

  createAdminSopFaq(input: FaqSopCreateInput) {
    return this.request<FaqSopItem>('POST', '/api/admin/faq/sop', { body: input });
  }

  updateAdminSopFaq(id: number, patch: FaqSopUpdateInput) {
    return this.request<FaqSopItem>('PATCH', `/api/admin/faq/sop/${id}`, { body: patch });
  }

  deleteAdminSopFaq(id: number) {
    return this.request<{ deleted: boolean }>('DELETE', `/api/admin/faq/sop/${id}`);
  }

  importAdminProcurement(items: ProcurementImportRow[]) {
    return this.request<{ imported: number }>('POST', '/api/admin/faq/import-procurement', {
      body: { items },
      timeoutMs: 60_000
    });
  }
}

export const httpClient = new ApiHttpClient();
