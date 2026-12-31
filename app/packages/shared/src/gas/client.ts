import { GasServiceName, GasWebhookEnvelope } from '../types/common.js';
import { normalizeGasEnvelope } from './normalizer.js';
import { GAS_MIN_SECRET_LENGTH, signGasRequest } from './signer.js';

export const DEFAULT_GAS_READ_TIMEOUT_MS = 25_000;
export const DEFAULT_GAS_PHOTO_TIMEOUT_MS = 60_000;
export const DEFAULT_GAS_MAX_RETRIES = 2;
export const DEFAULT_GAS_BACKOFF_MS = 300;

export const READ_ONLY_GAS_ACTIONS: ReadonlySet<string> = new Set([
  'opname.health',
  'opname.list',
  'opname.get',
  'opname.search',
  'opname.logs',
  'wpl.health',
  'wpl.bootstrap',
  'wpl.master.list',
  'wpl.master.config',
  'wpl.operators.list',
  'wpl.jobs.list',
  'wpl.jobs.detail',
  'wpl.volume.calc',
  'wpl.report.recent',
  'wpl.report.search',
  'wpl.rekap'
]);

export const IDEMPOTENT_MUTATION_GAS_ACTIONS: ReadonlySet<string> = new Set([
  'opname.apply',
  'opname.add',
  'wpl.report.submit'
]);

export interface GasHttpClientOptions {
  service: GasServiceName;
  execUrl: string;
  secret: string;
  defaultReadTimeoutMs?: number | undefined;
  defaultPhotoTimeoutMs?: number | undefined;
  maxRetries?: number | undefined;
  baseBackoffMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
  sleepImpl?: ((ms: number) => Promise<void>) | undefined;
  randomImpl?: (() => number) | undefined;
}

export interface GasCallOptions {
  hasPhoto?: boolean | undefined;
  timeoutMs?: number | undefined;
  retryable?: boolean | undefined;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortError(err: unknown): boolean {
  if (err === null || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

function isRetryableCall(
  action: string,
  payload: Record<string, unknown>,
  explicitRetryable: boolean | undefined
): boolean {
  if (explicitRetryable !== undefined) return explicitRetryable;
  if (READ_ONLY_GAS_ACTIONS.has(action)) return true;
  if (IDEMPOTENT_MUTATION_GAS_ACTIONS.has(action)) {
    return typeof payload.txnId === 'string' && payload.txnId.trim().length >= 8;
  }
  return false;
}

/**
 * Signed HTTP client for Google Apps Script `/exec` Web Apps.
 *
 * Key guarantees:
 *   - Uses `redirect: 'follow'` (GAS `/exec` always responds to POST with HTTP 302
 *     toward `script.googleusercontent.com`) and NEVER sends `Authorization` headers.
 *   - Enforces `AbortController` timeouts (25s standard / 60s photo payloads).
 *   - Retries only transient failures for read-only actions or mutations carrying
 *     an idempotency `txnId`, re-signing `{ ts, nonce, sig }` on every attempt.
 */
export class GasHttpClient {
  readonly service: GasServiceName;
  readonly execUrl: string;
  private readonly secret: string;
  private readonly defaultReadTimeoutMs: number;
  private readonly defaultPhotoTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly randomImpl: () => number;

  constructor(options: GasHttpClientOptions) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(options.execUrl);
    } catch {
      throw new Error(`Invalid GAS execUrl for service "${options.service}".`);
    }
    if ((parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') || /<[^>]+>/.test(options.execUrl)) {
      throw new Error(`Invalid GAS execUrl protocol/placeholder for service "${options.service}".`);
    }
    if (typeof options.secret !== 'string' || options.secret.length < GAS_MIN_SECRET_LENGTH) {
      throw new Error(
        `GAS webhook secret for "${options.service}" must be at least ${GAS_MIN_SECRET_LENGTH} characters.`
      );
    }

    const fetchFn = options.fetchImpl ?? globalThis.fetch;
    if (typeof fetchFn !== 'function') {
      throw new Error('No fetch implementation available for GasHttpClient.');
    }

    this.service = options.service;
    this.execUrl = options.execUrl;
    this.secret = options.secret;
    this.defaultReadTimeoutMs = options.defaultReadTimeoutMs ?? DEFAULT_GAS_READ_TIMEOUT_MS;
    this.defaultPhotoTimeoutMs = options.defaultPhotoTimeoutMs ?? DEFAULT_GAS_PHOTO_TIMEOUT_MS;
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_GAS_MAX_RETRIES);
    this.baseBackoffMs = Math.max(0, options.baseBackoffMs ?? DEFAULT_GAS_BACKOFF_MS);
    this.fetchImpl = fetchFn;
    this.sleepImpl = options.sleepImpl ?? defaultSleep;
    this.randomImpl = options.randomImpl ?? Math.random;
  }

  private failureEnvelope<TData>(
    action: string,
    code: string,
    message: string
  ): GasWebhookEnvelope<TData> {
    return {
      ok: false,
      data: null,
      error: { code, message },
      meta: {
        service: this.service,
        action,
        gasCode: code,
        executedAt: new Date().toISOString()
      }
    };
  }

  async call<TData = unknown>(
    action: string,
    payload: Record<string, unknown> = {},
    opts: GasCallOptions = {}
  ): Promise<GasWebhookEnvelope<TData>> {
    const cleanAction = action.trim();
    const cleanPayload = payload ?? {};
    const canRetry = isRetryableCall(cleanAction, cleanPayload, opts.retryable);
    const maxAttempts = canRetry ? this.maxRetries + 1 : 1;
    const timeoutMs =
      opts.timeoutMs ?? (opts.hasPhoto ? this.defaultPhotoTimeoutMs : this.defaultReadTimeoutMs);

    let lastFailure: GasWebhookEnvelope<TData> | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      // Fresh ts, nonce, and sig per attempt while preserving payload.txnId.
      const signedBody = signGasRequest(cleanAction, cleanPayload, this.secret);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let transient = false;
      let failure: GasWebhookEnvelope<TData> | null = null;

      try {
        const response = await this.fetchImpl(this.execUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: {
            'Content-Type': 'application/json; charset=utf-8'
          },
          body: JSON.stringify(signedBody),
          signal: controller.signal
        });

        const rawText = await response.text();

        if (response.status >= 500 || response.status === 429) {
          transient = true;
          failure = this.failureEnvelope(
            cleanAction,
            'INTERNAL_ERROR',
            `GAS HTTP ${response.status} sementara tidak tersedia.`
          );
        } else {
          let parsedJson: unknown;
          let jsonValid = false;
          try {
            parsedJson = JSON.parse(rawText);
            jsonValid = true;
          } catch {
            jsonValid = false;
          }

          if (!jsonValid) {
            if (response.ok) {
              // Google gateway HTML error/interstitial page returned with HTTP 200
              transient = true;
            }
            failure = this.failureEnvelope(
              cleanAction,
              'INTERNAL_ERROR',
              `Respons GAS bukan JSON valid (HTTP ${response.status}).`
            );
          } else {
            // Any valid JSON envelope from GAS (including ok: false) is authoritative; never retry.
            return normalizeGasEnvelope<TData>(parsedJson, this.service, cleanAction);
          }
        }
      } catch (err) {
        transient = true;
        if (isAbortError(err)) {
          failure = this.failureEnvelope(
            cleanAction,
            'TIMEOUT',
            `Permintaan GAS "${cleanAction}" timeout setelah ${timeoutMs} ms.`
          );
        } else {
          const detail = err instanceof Error ? err.message : String(err);
          failure = this.failureEnvelope(
            cleanAction,
            'OFFLINE',
            `Gagal terhubung ke GAS "${cleanAction}": ${detail}`
          );
        }
      } finally {
        clearTimeout(timer);
      }

      lastFailure = failure;
      if (!transient || !canRetry || attempt >= maxAttempts - 1) {
        return lastFailure;
      }

      const jitter = Math.floor(this.randomImpl() * Math.max(1, Math.floor(this.baseBackoffMs * 0.5)));
      const backoffMs = this.baseBackoffMs * Math.pow(2, attempt) + jitter;
      if (backoffMs > 0) {
        await this.sleepImpl(backoffMs);
      }
    }

    return (
      lastFailure ??
      this.failureEnvelope(cleanAction, 'INTERNAL_ERROR', 'Gagal menghubungi Google Apps Script.')
    );
  }
}
