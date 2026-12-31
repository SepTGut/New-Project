export interface WahaSessionStatus {
  name: string;
  status: string;
  me?: {
    id?: string | undefined;
    pushName?: string | undefined;
  } | undefined;
  raw?: unknown;
}

export interface WahaQrResult {
  contentType: string;
  dataUrl: string;
}

export interface WahaClient {
  getStatus(): Promise<WahaSessionStatus>;
  getQr(): Promise<WahaQrResult>;
  requestPairingCode(phoneNumber: string): Promise<{ code: string }>;
  resetSession(): Promise<{ restarted: boolean; status?: string | undefined }>;
  resolveLid(lid: string): Promise<string | null>;
}

export interface HttpWahaClientOptions {
  baseUrl: string;
  apiKey: string;
  session: string;
  timeoutMs?: number | undefined;
  qrRetryDelayMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export class WahaHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'WahaHttpError';
  }
}

function normalizePhoneFromJidOrRaw(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const beforeAt = raw.split('@')[0] ?? '';
  const digits = beforeAt.replace(/\D/g, '');
  if (digits.length >= 8 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export class HttpWahaClient implements WahaClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly session: string;
  private readonly timeoutMs: number;
  private readonly qrRetryDelayMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpWahaClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.session = options.session;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.qrRetryDelayMs =
      typeof options.qrRetryDelayMs === 'number' && options.qrRetryDelayMs >= 0
        ? options.qrRetryDelayMs
        : 1_500;
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== 'function') {
      throw new Error('No fetch implementation available for HttpWahaClient.');
    }
    this.fetchImpl = fn;
  }

  private async sleep(ms: number): Promise<void> {
    if (ms <= 0) return;
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  private async ensureSessionStarted(): Promise<void> {
    const startRes = await this.request(
      `/api/sessions/${encodeURIComponent(this.session)}/start`,
      { method: 'POST' }
    );
    if (startRes.ok || startRes.status === 409 || startRes.status === 422) {
      return;
    }
    if (startRes.status === 404) {
      const createRes = await this.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: this.session, start: true })
      });
      if (!createRes.ok && createRes.status !== 409 && createRes.status !== 422) {
        throw new WahaHttpError(
          createRes.status,
          `WAHA start session failed (HTTP ${createRes.status})`
        );
      }
      return;
    }
    throw new WahaHttpError(
      startRes.status,
      `WAHA start session failed (HTTP ${startRes.status})`
    );
  }

  private async parseQrResponse(res: Response): Promise<WahaQrResult> {
    const contentType = res.headers.get('content-type') ?? 'image/png';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as { mimetype?: string; data?: string };
      const mime = json.mimetype || 'image/png';
      const b64 = json.data || '';
      return {
        contentType: mime,
        dataUrl: b64.startsWith('data:') ? b64 : `data:${mime};base64,${b64}`
      };
    }

    const arrayBuf = await res.arrayBuffer();
    const b64 = Buffer.from(arrayBuf).toString('base64');
    return {
      contentType,
      dataUrl: `data:${contentType};base64,${b64}`
    };
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const headers = new Headers(init.headers);
    headers.set('X-Api-Key', this.apiKey);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal
      });
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  async getStatus(): Promise<WahaSessionStatus> {
    const res = await this.request(`/api/sessions/${encodeURIComponent(this.session)}`);
    if (res.status === 404) {
      return {
        name: this.session,
        status: 'STOPPED'
      };
    }
    if (!res.ok) {
      throw new WahaHttpError(res.status, `WAHA getStatus failed (HTTP ${res.status})`);
    }
    const json = (await res.json()) as Record<string, unknown>;
    const meRaw = json.me;
    const result: WahaSessionStatus = {
      name: typeof json.name === 'string' ? json.name : this.session,
      status: typeof json.status === 'string' ? json.status : 'UNKNOWN',
      raw: json
    };

    if (meRaw !== null && typeof meRaw === 'object' && !Array.isArray(meRaw)) {
      const meObj = meRaw as Record<string, unknown>;
      result.me = {
        ...(typeof meObj.id === 'string' ? { id: meObj.id } : {}),
        ...(typeof meObj.pushName === 'string' ? { pushName: meObj.pushName } : {})
      };
    }

    return result;
  }

  async getQr(): Promise<WahaQrResult> {
    const qrPath = `/api/${encodeURIComponent(this.session)}/auth/qr?format=image`;
    const res = await this.request(qrPath);
    if (res.ok) {
      return this.parseQrResponse(res);
    }

    if (res.status === 404 || res.status === 422) {
      const status = await this.getStatus().catch(() => null);
      if (status?.status === 'WORKING') {
        throw new WahaHttpError(
          409,
          'Sesi WhatsApp sudah aktif (WORKING), tidak perlu scan QR lagi.'
        );
      }
      if (!status || status.status === 'STOPPED' || status.status === 'FAILED') {
        await this.ensureSessionStarted();
      }

      for (let attempt = 0; attempt < 4; attempt += 1) {
        await this.sleep(this.qrRetryDelayMs);
        const retryRes = await this.request(qrPath);
        if (retryRes.ok) {
          return this.parseQrResponse(retryRes);
        }
      }

      const latest = await this.getStatus().catch(() => null);
      if (latest?.status === 'WORKING') {
        throw new WahaHttpError(
          409,
          'Sesi WhatsApp sudah aktif (WORKING), tidak perlu scan QR lagi.'
        );
      }
      throw new WahaHttpError(
        res.status,
        `Sesi WhatsApp belum siap menampilkan QR (status: ${latest?.status ?? 'UNKNOWN'}). Tunggu 3-5 detik lalu klik Tampilkan QR Pairing lagi.`
      );
    }

    throw new WahaHttpError(res.status, `WAHA getQr failed (HTTP ${res.status})`);
  }

  async requestPairingCode(phoneNumber: string): Promise<{ code: string }> {
    const cleanDigits = phoneNumber.replace(/\D/g, '');
    const path = `/api/${encodeURIComponent(this.session)}/auth/request-code`;
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: cleanDigits })
    };

    const res = await this.request(path, init);
    if (res.ok) {
      const json = (await res.json()) as { code?: unknown };
      return { code: typeof json.code === 'string' ? json.code : '' };
    }

    if (res.status === 404 || res.status === 422) {
      const status = await this.getStatus().catch(() => null);
      if (status?.status === 'WORKING') {
        throw new WahaHttpError(
          409,
          'Sesi WhatsApp sudah aktif (WORKING), tidak perlu pairing code lagi.'
        );
      }
      if (!status || status.status === 'STOPPED' || status.status === 'FAILED') {
        await this.ensureSessionStarted();
      }
      await this.sleep(this.qrRetryDelayMs);
      const retryRes = await this.request(path, init);
      if (retryRes.ok) {
        const json = (await retryRes.json()) as { code?: unknown };
        return { code: typeof json.code === 'string' ? json.code : '' };
      }
      throw new WahaHttpError(
        retryRes.status,
        `WAHA requestPairingCode failed (HTTP ${retryRes.status})`
      );
    }

    throw new WahaHttpError(res.status, `WAHA requestPairingCode failed (HTTP ${res.status})`);
  }

  async resetSession(): Promise<{ restarted: boolean; status?: string | undefined }> {
    const logoutRes = await this.request(
      `/api/sessions/${encodeURIComponent(this.session)}/logout`,
      { method: 'POST' }
    );
    if (!logoutRes.ok && logoutRes.status !== 404 && logoutRes.status !== 422) {
      throw new WahaHttpError(
        logoutRes.status,
        `WAHA logout failed (HTTP ${logoutRes.status})`
      );
    }

    const restartRes = await this.request(
      `/api/sessions/${encodeURIComponent(this.session)}/restart`,
      { method: 'POST' }
    );
    if (restartRes.status === 404) {
      await this.ensureSessionStarted();
      return { restarted: true, status: 'STARTING' };
    }
    if (!restartRes.ok) {
      throw new WahaHttpError(
        restartRes.status,
        `WAHA restart failed (HTTP ${restartRes.status})`
      );
    }

    try {
      const json = (await restartRes.json()) as { status?: unknown };
      return {
        restarted: true,
        ...(typeof json.status === 'string' ? { status: json.status } : {})
      };
    } catch {
      return { restarted: true };
    }
  }

  async resolveLid(lid: string): Promise<string | null> {
    const cleanLid = lid.trim();
    if (!cleanLid) return null;

    try {
      const res = await this.request(
        `/api/${encodeURIComponent(this.session)}/lids/${encodeURIComponent(cleanLid)}`
      );
      if (!res.ok) return null;
      const json = (await res.json()) as Record<string, unknown>;
      return (
        normalizePhoneFromJidOrRaw(json.pn) ??
        normalizePhoneFromJidOrRaw(json.phone) ??
        normalizePhoneFromJidOrRaw(json.phoneNumber) ??
        normalizePhoneFromJidOrRaw(json.jid)
      );
    } catch {
      return null;
    }
  }
}

export class DisabledWahaClient implements WahaClient {
  constructor(private readonly session = 'default') {}

  async getStatus(): Promise<WahaSessionStatus> {
    return {
      name: this.session,
      status: 'DISABLED'
    };
  }

  async getQr(): Promise<WahaQrResult> {
    throw new WahaHttpError(400, 'Channel WhatsApp (WAHA) sedang dinonaktifkan.');
  }

  async requestPairingCode(): Promise<{ code: string }> {
    throw new WahaHttpError(400, 'Channel WhatsApp (WAHA) sedang dinonaktifkan.');
  }

  async resetSession(): Promise<{ restarted: boolean; status?: string | undefined }> {
    throw new WahaHttpError(400, 'Channel WhatsApp (WAHA) sedang dinonaktifkan.');
  }

  async resolveLid(): Promise<string | null> {
    return null;
  }
}
