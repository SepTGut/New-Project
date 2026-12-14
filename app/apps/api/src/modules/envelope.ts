import { ApiEnvelope, ApiErrorCode } from '@app/shared';

export type ApiMetaSource = 'gas-live' | 'api-cache' | 'offline-outbox';

export function okEnvelope<T>(
  data: T,
  requestId: string,
  source: ApiMetaSource = 'gas-live'
): ApiEnvelope<T> {
  return {
    ok: true,
    data,
    error: null,
    meta: {
      source,
      requestId,
      timestamp: new Date().toISOString()
    }
  };
}

export function errEnvelope(
  code: ApiErrorCode | string,
  message: string,
  requestId: string,
  options: {
    gasCode?: string | undefined;
    source?: ApiMetaSource | undefined;
  } = {}
): ApiEnvelope<null> {
  const errorObj: NonNullable<ApiEnvelope<null>['error']> = {
    code,
    message
  };
  if (options.gasCode !== undefined && options.gasCode !== '') {
    errorObj.gasCode = options.gasCode;
  }

  return {
    ok: false,
    data: null,
    error: errorObj,
    meta: {
      source: options.source ?? 'gas-live',
      requestId,
      timestamp: new Date().toISOString()
    }
  };
}

const VALIDATION_GAS_CODES = new Set([
  'INVALID_JSON',
  'INVALID_REQUEST',
  'KEY_REQUIRED',
  'BY_REQUIRED',
  'INVALID_QTY',
  'SPEC_REQUIRED',
  'LOKASI_REQUIRED',
  'USER_REQUIRED',
  'STATUS_INVALID',
  'JOB_STATUS_INVALID',
  'ASTATUS_INVALID',
  'MASTER_EMPTY',
  'LOKASI_UNKNOWN',
  'PROGRES_REQUIRED',
  'PROGRES_OUT_OF_RANGE',
  'TANGGAL_MULAI_REQUIRED',
  'WAKTU_TIDAK_VALID',
  'VOLUME_INVALID',
  'TARGET_INVALID',
  'MASTER_EMPTY_SOURCE',
  'MASTER_HEADER_INVALID',
  'NO_ITEMS',
  'UNKNOWN_ACTION',
  'VALIDATION'
]);

const NOT_FOUND_GAS_CODES = new Set([
  'ITEM_NOT_FOUND',
  'PEKERJAAN_UNKNOWN',
  'NOT_FOUND'
]);

export function mapGasErrorToHttpStatus(gasCode?: string | null): number {
  if (!gasCode) return 502;
  if (gasCode === 'TIMEOUT') return 504;
  if (gasCode === 'OFFLINE' || gasCode === 'DRIVE_UNAVAILABLE' || gasCode === 'LOCK_TIMEOUT') {
    return 503;
  }
  if (gasCode === 'DUPLICATE_TXN' || gasCode === 'DUPLICATE_SUBMIT') return 409;
  if (gasCode === 'ACTION_FORBIDDEN' || gasCode === 'SIGNATURE_INVALID') return 403;
  if (NOT_FOUND_GAS_CODES.has(gasCode)) return 404;
  if (VALIDATION_GAS_CODES.has(gasCode)) return 400;
  if (gasCode === 'PHOTO_FAILED' || gasCode.startsWith('PHOTO_')) return 422;
  return 502;
}
