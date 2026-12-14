import { DatabaseSync } from 'node:sqlite';
import { ApiEnvelope, GasWebhookEnvelope } from '@app/shared';
import { AuditChannel, recordAuditEvent } from '../../db/repositories/auditRepo.js';
import {
  getIdempotencyEntry,
  saveIdempotencyEntry
} from '../../db/repositories/idempotencyRepo.js';
import { getReadCache, setReadCache } from '../../db/repositories/readCacheRepo.js';
import { errEnvelope, mapGasErrorToHttpStatus, okEnvelope } from '../envelope.js';

export interface GasBridgeResult<T> {
  status: number;
  envelope: ApiEnvelope<T>;
}

export interface IdempotentWriteParams<T> {
  txnId: string;
  action: string;
  actor: string;
  channel: AuditChannel;
  target?: string | null | undefined;
  execute: () => Promise<GasWebhookEnvelope<T>>;
  requestId: string;
  ttlSeconds?: number | undefined;
}

export class GasBridge {
  constructor(private readonly db: DatabaseSync) {}

  async callReadDirect<T>(
    fetcher: () => Promise<GasWebhookEnvelope<T>>,
    requestId: string
  ): Promise<GasBridgeResult<T | null>> {
    const res = await fetcher();
    if (res.ok && res.data !== null) {
      return {
        status: 200,
        envelope: okEnvelope(res.data, requestId, 'gas-live')
      };
    }

    const code = res.error?.code ?? 'INTERNAL_ERROR';
    const gasCode = res.meta.gasCode ?? code;
    return {
      status: mapGasErrorToHttpStatus(gasCode),
      envelope: errEnvelope(
        code,
        res.error?.message ?? 'Gagal membaca data dari Google Apps Script.',
        requestId,
        { gasCode }
      )
    };
  }

  async callReadWithCache<T>(
    cacheKey: string,
    fetcher: () => Promise<GasWebhookEnvelope<T>>,
    requestId: string,
    ttlSeconds = 300
  ): Promise<GasBridgeResult<T | null>> {
    const res = await fetcher();
    if (res.ok && res.data !== null) {
      setReadCache(this.db, cacheKey, res.data, ttlSeconds);
      return {
        status: 200,
        envelope: okEnvelope(res.data, requestId, 'gas-live')
      };
    }

    const code = res.error?.code ?? 'INTERNAL_ERROR';
    if (code === 'TIMEOUT' || code === 'OFFLINE') {
      const cached = getReadCache<T>(this.db, cacheKey);
      if (cached) {
        return {
          status: 200,
          envelope: okEnvelope(cached.data, requestId, 'api-cache')
        };
      }
    }

    const gasCode = res.meta.gasCode ?? code;
    return {
      status: mapGasErrorToHttpStatus(gasCode),
      envelope: errEnvelope(
        code,
        res.error?.message ?? 'Gagal membaca data dari Google Apps Script.',
        requestId,
        { gasCode }
      )
    };
  }

  async executeIdempotentWrite<T>(
    params: IdempotentWriteParams<T>
  ): Promise<GasBridgeResult<T | null>> {
    const cached = getIdempotencyEntry<T>(this.db, params.txnId, params.action);
    if (cached) {
      return {
        status: 200,
        envelope: okEnvelope(cached.response, params.requestId, 'api-cache')
      };
    }

    const res = await params.execute();
    if (res.ok && res.data !== null) {
      saveIdempotencyEntry(
        this.db,
        params.txnId,
        params.action,
        res.data,
        params.ttlSeconds ?? 86400
      );
      recordAuditEvent(this.db, {
        actor: params.actor,
        channel: params.channel,
        action: params.action,
        target: params.target ?? params.txnId,
        ok: true,
        detail: { txnId: params.txnId }
      });
      return {
        status: 200,
        envelope: okEnvelope(res.data, params.requestId, 'gas-live')
      };
    }

    const code = res.error?.code ?? 'INTERNAL_ERROR';
    const gasCode = res.meta.gasCode ?? code;

    recordAuditEvent(this.db, {
      actor: params.actor,
      channel: params.channel,
      action: params.action,
      target: params.target ?? params.txnId,
      ok: false,
      detail: { txnId: params.txnId, code, gasCode }
    });

    if (
      code === 'DUPLICATE_TXN' ||
      code === 'DUPLICATE_SUBMIT' ||
      gasCode === 'DUPLICATE_TXN' ||
      gasCode === 'DUPLICATE_SUBMIT'
    ) {
      const cachedOnDup = getIdempotencyEntry<T>(this.db, params.txnId, params.action);
      if (cachedOnDup) {
        return {
          status: 200,
          envelope: okEnvelope(cachedOnDup.response, params.requestId, 'api-cache')
        };
      }
      return {
        status: 409,
        envelope: errEnvelope(
          code,
          res.error?.message ?? 'Transaksi ini sudah diproses sebelumnya.',
          params.requestId,
          { gasCode }
        )
      };
    }

    return {
      status: mapGasErrorToHttpStatus(gasCode),
      envelope: errEnvelope(
        code,
        res.error?.message ?? 'Operasi tulis ke Google Apps Script gagal.',
        params.requestId,
        { gasCode }
      )
    };
  }
}
