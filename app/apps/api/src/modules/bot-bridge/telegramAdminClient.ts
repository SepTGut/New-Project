export interface TelegramBotProfile {
  id: number;
  username: string | null;
  firstName: string;
}

export interface TelegramAdminStatus {
  enabled: boolean;
  mode: 'polling' | 'webhook';
  ok: boolean;
  bot: TelegramBotProfile | null;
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

export interface TelegramAdminClient {
  getStatus(): Promise<TelegramAdminStatus>;
}

export class DisabledTelegramAdminClient implements TelegramAdminClient {
  async getStatus(): Promise<TelegramAdminStatus> {
    return {
      enabled: false,
      mode: 'polling',
      ok: true,
      bot: null,
      webhookUrl: null
    };
  }
}

export interface HttpTelegramAdminClientOptions {
  token: string;
  mode: 'polling' | 'webhook';
  webhookUrl?: string | undefined;
  apiBaseUrl?: string | undefined;
  timeoutMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

export class HttpTelegramAdminClient implements TelegramAdminClient {
  private readonly token: string;
  private readonly mode: 'polling' | 'webhook';
  private readonly configuredWebhookUrl: string | null;
  private readonly apiBaseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpTelegramAdminClientOptions) {
    this.token = options.token;
    this.mode = options.mode;
    this.configuredWebhookUrl = options.webhookUrl?.trim() ? options.webhookUrl.trim() : null;
    this.apiBaseUrl = (options.apiBaseUrl ?? 'https://api.telegram.org').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 5_000;
    const fn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fn !== 'function') {
      throw new Error('No fetch implementation available for HttpTelegramAdminClient.');
    }
    this.fetchImpl = fn;
  }

  private sanitizeMessage(message: string): string {
    return this.token ? message.split(this.token).join('[REDACTED]') : message;
  }

  private async callApi<T>(method: string): Promise<TelegramApiResponse<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(`${this.apiBaseUrl}/bot${this.token}/${method}`, {
        method: 'GET',
        signal: controller.signal
      });
      const json = (await res.json()) as TelegramApiResponse<T>;
      if (!res.ok || !json.ok) {
        return {
          ok: false,
          description: this.sanitizeMessage(json.description ?? `Telegram HTTP ${res.status}`)
        };
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  async getStatus(): Promise<TelegramAdminStatus> {
    try {
      const me = await this.callApi<{ id: number; username?: string; first_name?: string }>('getMe');
      if (!me.ok || !me.result) {
        return {
          enabled: true,
          mode: this.mode,
          ok: false,
          bot: null,
          webhookUrl: this.configuredWebhookUrl,
          error: me.description ?? 'Gagal menghubungi API Telegram.'
        };
      }

      let webhookUrl = this.configuredWebhookUrl;
      let pendingUpdateCount: number | undefined;
      if (this.mode === 'webhook') {
        const info = await this.callApi<{ url?: string; pending_update_count?: number }>(
          'getWebhookInfo'
        );
        if (info.ok && info.result) {
          webhookUrl = info.result.url?.trim() ? info.result.url.trim() : webhookUrl;
          pendingUpdateCount = info.result.pending_update_count;
        }
      }

      return {
        enabled: true,
        mode: this.mode,
        ok: true,
        bot: {
          id: me.result.id,
          username: me.result.username ?? null,
          firstName: me.result.first_name ?? 'Telegram Bot'
        },
        webhookUrl,
        ...(pendingUpdateCount !== undefined ? { pendingUpdateCount } : {})
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        enabled: true,
        mode: this.mode,
        ok: false,
        bot: null,
        webhookUrl: this.configuredWebhookUrl,
        error: this.sanitizeMessage(`Layanan Telegram tidak dapat dihubungi: ${detail}`)
      };
    }
  }
}
