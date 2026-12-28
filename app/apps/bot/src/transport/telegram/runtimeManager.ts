import { BotApiClient, TelegramRuntimeConfig } from '../../apiClient.js';
import { CommandRouter } from '../../router/commandRouter.js';
import { TelegramTransport } from './client.js';
import { TelegramPoller, TelegramPollerLogger } from './poller.js';

export interface TelegramRuntimeState {
  enabled: boolean;
  mode: 'polling' | 'webhook';
  allowGroups: boolean;
  miniAppUrl?: string | null | undefined;
  botUsername?: string | undefined;
  webhookSecret?: string | undefined;
}

export interface TelegramReloadResult {
  enabled: boolean;
  mode: 'polling' | 'webhook' | null;
  botUsername: string | null;
}

export interface TelegramRuntimeManagerOptions {
  apiClient: BotApiClient;
  router: CommandRouter;
  logger?: TelegramPollerLogger | undefined;
  fetchImpl?: typeof fetch | undefined;
}

function normalizeHttpsMiniAppUrl(raw?: string | null): string | null {
  const trimmed = raw?.trim().replace(/\/+$/, '') ?? '';
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class TelegramRuntimeManager {
  private readonly apiClient: BotApiClient;
  private readonly router: CommandRouter;
  private readonly logger: TelegramPollerLogger | undefined;
  private readonly fetchImpl: typeof fetch | undefined;

  private poller: TelegramPoller | null = null;
  private state: TelegramRuntimeState = {
    enabled: false,
    mode: 'polling',
    allowGroups: false,
    miniAppUrl: null
  };
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: TelegramRuntimeManagerOptions) {
    this.apiClient = options.apiClient;
    this.router = options.router;
    this.logger = options.logger;
    this.fetchImpl = options.fetchImpl;
  }

  getState(): TelegramRuntimeState {
    return { ...this.state };
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async applyConfig(cfg: TelegramRuntimeConfig): Promise<TelegramReloadResult> {
    return this.enqueue(async () => {
      if (this.poller) {
        await this.poller.stop();
        this.poller = null;
      }

      const cleanToken = cfg.botToken.trim();
      const cleanMiniAppUrl = normalizeHttpsMiniAppUrl(cfg.miniAppUrl);
      if (!cfg.enabled || !cleanToken) {
        this.router.setTransport('telegram', null);
        this.router.setMiniAppUrl(null);
        this.state = {
          enabled: false,
          mode: cfg.mode,
          allowGroups: cfg.allowGroups,
          miniAppUrl: null
        };
        this.logger?.info({}, 'Telegram runtime disabled');
        return {
          enabled: false,
          mode: null,
          botUsername: null
        };
      }

      const transport = new TelegramTransport({
        token: cleanToken,
        ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {})
      });
      this.router.setTransport('telegram', transport);
      this.router.setMiniAppUrl(cleanMiniAppUrl);

      let botUsername: string | undefined;
      if (cfg.mode === 'webhook') {
        try {
          const me = await transport.getMe();
          botUsername = me.username;
        } catch (err) {
          this.logger?.warn(
            { err: err instanceof Error ? err.message : String(err) },
            'Telegram getMe failed during webhook reload'
          );
        }

        await transport.registerCommands().catch((err) => {
          this.logger?.warn(
            { err: err instanceof Error ? err.message : String(err) },
            'Telegram setMyCommands failed'
          );
        });

        await transport.setChatMenuButton(cleanMiniAppUrl).catch((err) => {
          this.logger?.warn(
            { err: err instanceof Error ? err.message : String(err) },
            'Telegram setChatMenuButton failed'
          );
        });

        await transport.setWebhook(cfg.webhookUrl, cfg.webhookSecret);
        this.state = {
          enabled: true,
          mode: 'webhook',
          allowGroups: cfg.allowGroups,
          miniAppUrl: cleanMiniAppUrl,
          botUsername,
          webhookSecret: cfg.webhookSecret
        };
      } else {
        const poller = new TelegramPoller({
          transport,
          router: this.router,
          allowGroups: cfg.allowGroups,
          logger: this.logger
        });
        await poller.start();
        await transport.setChatMenuButton(cleanMiniAppUrl).catch((err) => {
          this.logger?.warn(
            { err: err instanceof Error ? err.message : String(err) },
            'Telegram setChatMenuButton failed'
          );
        });
        botUsername = poller.getBotUsername();
        this.poller = poller;
        this.state = {
          enabled: true,
          mode: 'polling',
          allowGroups: cfg.allowGroups,
          miniAppUrl: cleanMiniAppUrl,
          botUsername,
          webhookSecret: cfg.webhookSecret
        };
      }

      return {
        enabled: true,
        mode: this.state.mode,
        botUsername: botUsername ?? null
      };
    });
  }

  async syncFromApi(options: { retries?: number; retryDelayMs?: number } = {}): Promise<TelegramReloadResult> {
    if (!this.apiClient.getTelegramRuntimeConfig) {
      throw new Error('BotApiClient does not support getTelegramRuntimeConfig().');
    }

    const maxRetries = Math.max(0, options.retries ?? 0);
    const delayMs = options.retryDelayMs ?? 1_500;
    let lastError = 'Gagal mengambil konfigurasi Telegram dari API gateway.';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const res = await this.apiClient.getTelegramRuntimeConfig();
      if (res.ok && res.data) {
        return this.applyConfig(res.data);
      }
      lastError = res.error?.message ?? lastError;
      if (attempt < maxRetries) {
        await sleep(delayMs);
      }
    }

    throw new Error(lastError);
  }

  async stop(): Promise<void> {
    await this.enqueue(async () => {
      if (this.poller) {
        await this.poller.stop();
        this.poller = null;
      }
    });
  }
}
