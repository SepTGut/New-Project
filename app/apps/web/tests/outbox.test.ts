import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearOutbox,
  enqueueOutboxEntry,
  listOutboxEntries,
  replayOutbox
} from '../src/outbox/idbOutbox';

describe('IndexedDB Offline Outbox & Idempotent Replay', () => {
  beforeEach(async () => {
    await clearOutbox();
  });

  it('enqueues entries with WEB_ ULID and replays chronologically, reconciling DUPLICATE_TXN & DUPLICATE_SUBMIT', async () => {
    const e1 = await enqueueOutboxEntry({
      module: 'opname',
      action: 'opname.apply',
      payload: { id: '00042', qty: '+5' },
      label: 'Item 00042 +5',
      createdAt: '2026-12-14T10:00:00.000Z'
    });
    const e2 = await enqueueOutboxEntry({
      module: 'wpl',
      action: 'wpl.report.submit',
      payload: { lokasi: 'GSG-ELE-001', progres: 75 },
      label: 'WPL GSG 75%',
      createdAt: '2026-12-14T10:01:00.000Z'
    });
    const e3 = await enqueueOutboxEntry({
      module: 'opname',
      action: 'opname.add',
      payload: { lokasi: 'R-A1', spesification: 'MCB', qty: 10 },
      label: 'New MCB',
      createdAt: '2026-12-14T10:02:00.000Z'
    });

    expect(e1.txnId).toMatch(/^WEB_[0-9A-HJKMNP-TV-Z]{26}$/);
    const sentOrder: string[] = [];

    const summary = await replayOutbox(async (entry) => {
      sentOrder.push(entry.txnId);
      if (entry.txnId === e1.txnId) {
        return {
          ok: true,
          data: {},
          error: null,
          meta: { source: 'gas-live', requestId: '1', timestamp: '2026-12-14T10:05:00Z' }
        };
      }
      if (entry.txnId === e2.txnId) {
        return {
          ok: false,
          data: null,
          error: { code: 'DUPLICATE_SUBMIT', message: 'Sudah tercatat', gasCode: 'DUPLICATE_SUBMIT' },
          meta: { source: 'gas-live', requestId: '2', timestamp: '2026-12-14T10:05:01Z' }
        };
      }
      return {
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_TXN', message: 'Sudah tercatat', gasCode: 'DUPLICATE_TXN' },
        meta: { source: 'gas-live', requestId: '3', timestamp: '2026-12-14T10:05:02Z' }
      };
    });

    expect(sentOrder).toEqual([e1.txnId, e2.txnId, e3.txnId]);
    expect(summary).toEqual({
      synced: 1,
      reconciled: 2,
      failed: 0,
      pausedOffline: false
    });
    expect(await listOutboxEntries()).toHaveLength(0);
  });

  it('pauses on OFFLINE/TIMEOUT keeping pending items and isolates permanent VALIDATION failures', async () => {
    const bad = await enqueueOutboxEntry({
      module: 'opname',
      action: 'opname.apply',
      payload: { id: '99999', qty: '+1' },
      label: 'Bad Item',
      createdAt: '2026-12-14T10:00:00.000Z'
    });
    const goodLater = await enqueueOutboxEntry({
      module: 'wpl',
      action: 'wpl.report.submit',
      payload: { lokasi: 'GSG-ELE-001', progres: 50 },
      label: 'Valid WPL',
      createdAt: '2026-12-14T10:01:00.000Z'
    });
    const third = await enqueueOutboxEntry({
      module: 'opname',
      action: 'opname.apply',
      payload: { id: '00042', qty: '+2' },
      label: 'Third Item',
      createdAt: '2026-12-14T10:02:00.000Z'
    });

    const summary = await replayOutbox(async (entry) => {
      if (entry.txnId === bad.txnId) {
        return {
          ok: false,
          data: null,
          error: { code: 'VALIDATION', message: 'Item tidak ada' },
          meta: { source: 'gas-live', requestId: '1', timestamp: '2026-12-14T10:05:00Z' }
        };
      }
      if (entry.txnId === goodLater.txnId) {
        return {
          ok: false,
          data: null,
          error: { code: 'OFFLINE', message: 'Network lost' },
          meta: { source: 'offline-outbox', requestId: '2', timestamp: '2026-12-14T10:05:01Z' }
        };
      }
      throw new Error('Should not run after OFFLINE pause');
    });

    expect(summary).toEqual({
      synced: 0,
      reconciled: 0,
      failed: 1,
      pausedOffline: true
    });

    const remaining = await listOutboxEntries();
    expect(remaining).toHaveLength(3);
    expect(remaining[0]?.txnId).toBe(bad.txnId);
    expect(remaining[0]?.status).toBe('failed');
    expect(remaining[1]?.txnId).toBe(goodLater.txnId);
    expect(remaining[1]?.status).toBe('pending');
    expect(remaining[2]?.txnId).toBe(third.txnId);
    expect(remaining[2]?.status).toBe('pending');
  });
});
