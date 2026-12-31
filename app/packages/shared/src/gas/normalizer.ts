import { GasServiceName, GasWebhookEnvelope } from '../types/common.js';

function fallbackMeta(
  service: GasServiceName,
  action: string,
  gasCode: string | null
): GasWebhookEnvelope<never>['meta'] {
  return {
    service,
    action,
    gasCode,
    executedAt: new Date().toISOString()
  };
}

function normalizeError(
  rawError: unknown,
  fallbackCode = 'INTERNAL_ERROR',
  fallbackMessage = 'Terjadi kesalahan pada layanan Google Apps Script.'
): { code: string; message: string } {
  if (rawError !== null && typeof rawError === 'object' && !Array.isArray(rawError)) {
    const errRec = rawError as Record<string, unknown>;
    const code =
      typeof errRec.code === 'string' && errRec.code.trim() !== ''
        ? errRec.code.trim()
        : fallbackCode;
    const message =
      typeof errRec.message === 'string' && errRec.message.trim() !== ''
        ? errRec.message
        : fallbackMessage;
    return { code, message };
  }
  return { code: fallbackCode, message: fallbackMessage };
}

/**
 * Normalizes GAS responses into the unified V1 `GasWebhookEnvelope<T>`:
 *   - V1 `Webhook.gs`: `{ ok, data, error, meta }`
 *   - Legacy Opname: `{ success, data, error }`
 *   - Legacy WPL: `{ ok, data, code, message }`
 */
export function normalizeGasEnvelope<T>(
  raw: unknown,
  service: GasServiceName,
  action: string
): GasWebhookEnvelope<T> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      data: null,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Respons Google Apps Script bukan objek JSON valid.'
      },
      meta: fallbackMeta(service, action, 'INTERNAL_ERROR')
    };
  }

  const obj = raw as Record<string, unknown>;

  // 1. V1 Webhook.gs envelope ({ ok, data, error, meta }) or WPL ({ ok, data, code, message })
  if (typeof obj.ok === 'boolean') {
    const rawMeta =
      obj.meta !== null && typeof obj.meta === 'object' && !Array.isArray(obj.meta)
        ? (obj.meta as Record<string, unknown>)
        : null;

    const metaService: GasServiceName =
      rawMeta?.service === 'opname' || rawMeta?.service === 'wpl' ? rawMeta.service : service;
    const metaAction =
      typeof rawMeta?.action === 'string' && rawMeta.action !== '' ? rawMeta.action : action;
    const metaExecutedAt =
      typeof rawMeta?.executedAt === 'string' && rawMeta.executedAt !== ''
        ? rawMeta.executedAt
        : new Date().toISOString();

    if (obj.ok) {
      return {
        ok: true,
        data: (obj.data === undefined ? null : obj.data) as T | null,
        error: null,
        meta: {
          service: metaService,
          action: metaAction,
          gasCode: null,
          executedAt: metaExecutedAt
        }
      };
    }

    const err =
      obj.error !== null && typeof obj.error === 'object'
        ? normalizeError(obj.error)
        : {
            code:
              typeof obj.code === 'string' && obj.code.trim() !== ''
                ? obj.code.trim()
                : 'INTERNAL_ERROR',
            message:
              typeof obj.message === 'string' && obj.message.trim() !== ''
                ? obj.message
                : 'Permintaan ke Google Apps Script gagal.'
          };

    const gasCode =
      typeof rawMeta?.gasCode === 'string' && rawMeta.gasCode !== '' ? rawMeta.gasCode : err.code;

    return {
      ok: false,
      data: null,
      error: err,
      meta: {
        service: metaService,
        action: metaAction,
        gasCode,
        executedAt: metaExecutedAt
      }
    };
  }

  // 2. Opname native envelope ({ success, data, error })
  if (typeof obj.success === 'boolean') {
    if (obj.success) {
      return {
        ok: true,
        data: (obj.data === undefined ? null : obj.data) as T | null,
        error: null,
        meta: fallbackMeta(service, action, null)
      };
    }

    const err = normalizeError(obj.error, 'ERROR', 'Operasi Opname gagal.');
    return {
      ok: false,
      data: null,
      error: err,
      meta: fallbackMeta(service, action, err.code)
    };
  }

  return {
    ok: false,
    data: null,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Format envelope Google Apps Script tidak dikenal.'
    },
    meta: fallbackMeta(service, action, 'INTERNAL_ERROR')
  };
}
