import { CommandRouter } from '../../router/commandRouter.js';
import { TelegramApiError, TelegramTransport } from './client.js';
import { parseTelegramUpdate } from './parser.js';

export interface TelegramPollerLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
  error(obj: Record<string, unknown>, msg: string): void;
}

export interface TelegramPollerOptions {
  transport: TelegramTransport;
  router: CommandRouter;
  allowGroups: boolean;
  pollTimeoutSec?: number | undefined;
  backoffStepsMs?: readonly number[] | undefined;
  logger?: TelegramPollerLogger | undefined;
}

const DEFAULT_BACKOFF_MS = [1_000, 2_000, 5_000, 15_000] as const;

export class TelegramPoller {
  private readonly transport: TelegramTransport;
  private readonly router: CommandRouter;
  private readonly allowGroups: boolean;
  private readonly pollTimeoutSec: number;
  private readonly backoffStepsMs: readonly number[];
  private readonly logger: TelegramPollerLogger | undefined;

  private stopped = false;
  private offset = 0;
  private errorStreak = 0;
  private botUsername: string | undefined;
  private loopPromise: Promise<void> | null = null;
  private activeAbort: AbortController | null = null;

  constructor(options: TelegramPollerOptions) {
    this.transport = options.transport;
    this.router = options.router;
    this.allowGroups = options.allowGroups;
    this.pollTimeoutSec = options.pollTimeoutSec ?? 25;
    this.backoffStepsMs = options.backoffStepsMs ?? DEFAULT_BACKOFF_MS;
    this.logger = options.logger;
  }

  private async sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (ms <= 0 || this.stopped) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  async start(): Promise<void> {
    if (this.loopPromise) return;
    this.stopped = false;

    try {
      await this.transport.deleteWebhook(false);
    } catch (err) {
      this.logger?.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Failed to clear Telegram webhook before starting polling'
      );
    }

    try {
      const me = await this.transport.getMe();
      this.botUsername = me.username;
      this.logger?.info({ botUsername: me.username ?? null, botId: me.id }, 'Telegram poller connected');
    } catch (err) {
      this.logger?.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Telegram getMe failed during poller startup; continuing loop'
      );
    }

    try {
      await this.transport.registerCommands();
    } catch (err) {
      this.logger?.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Failed to register Telegram commands'
      );
    }

    this.loopPromise = this.runLoop();
  }

  private async runLoop(): Promise<void> {
    while (!this.stopped) {
      const controller = new AbortController();
      this.activeAbort = controller;

      try {
        const updates = await this.transport.getUpdates(
          this.offset,
          this.pollTimeoutSec,
          controller.signal
        );
        this.errorStreak = 0;

        for (const update of updates) {
          if (typeof update.update_id === 'number' && update.update_id >= this.offset) {
            this.offset = update.update_id + 1;
          }
          const parsed = parseTelegramUpdate(update, {
            allowGroups: this.allowGroups,
            botUsername: this.botUsername
          });
          if (parsed.kind === 'ignored') continue;

          try {
            await this.router.handleEnvelope(parsed.envelope);
          } catch (handlerErr) {
            this.logger?.error(
              {
                updateId: update.update_id,
                err: handlerErr instanceof Error ? handlerErr.message : String(handlerErr)
              },
              'Unhandled error processing Telegram update'
            );
          }
        }
      } catch (err) {
        if (this.stopped || (err instanceof Error && err.name === 'AbortError')) {
          break;
        }
        const retrySec =
          err instanceof TelegramApiError && err.retryAfterSec ? err.retryAfterSec * 1000 : null;
        const stepIdx = Math.min(this.errorStreak, this.backoffStepsMs.length - 1);
        const delayMs = retrySec ?? (this.backoffStepsMs[stepIdx] ?? 1_000);
        this.errorStreak++;

        this.logger?.warn(
          {
            delayMs,
            err: err instanceof Error ? err.message : String(err)
          },
          'Telegram getUpdates error; backing off'
        );
        await this.sleep(delayMs, controller.signal);
      } finally {
        if (this.activeAbort === controller) {
          this.activeAbort = null;
        }
      }
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.activeAbort?.abort();
    if (this.loopPromise) {
      await this.loopPromise;
      this.loopPromise = null;
    }
  }

  getBotUsername(): string | undefined {
    return this.botUsername;
  }
}
