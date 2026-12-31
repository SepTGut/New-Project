import { ApiEnvelope } from '@app/shared/browser';
import { IDBPDatabase, openDB } from 'idb';
import { ulid } from 'ulid';

export type OutboxAction = 'opname.apply' | 'opname.add' | 'wpl.report.submit';

export interface OutboxEntry {
  txnId: string;
  module: 'opname' | 'wpl';
  action: OutboxAction;
  payload: Record<string, unknown>;
  label: string;
  createdAt: string;
  status: 'pending' | 'syncing' | 'failed';
  attempts: number;
  lastError: string | null;
}

export interface OutboxReplaySummary {
  synced: number;
  reconciled: number;
  failed: number;
  pausedOffline: boolean;
}

const DB_NAME = 'opname-wpl-outbox';
const DB_VERSION = 1;
const STORE_NAME = 'outbox';

async function getOutboxDb(): Promise<IDBPDatabase> {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'txnId' });
        store.createIndex('createdAt', 'createdAt');
      }
    }
  });
}

export function generateWebTxnId(): string {
  return `WEB_${ulid()}`;
}

export async function enqueueOutboxEntry(input: {
  txnId?: string | undefined;
  module: 'opname' | 'wpl';
  action: OutboxAction;
  payload: Record<string, unknown>;
  label: string;
  createdAt?: string | undefined;
}): Promise<OutboxEntry> {
  const txnId = input.txnId ?? generateWebTxnId();
  const entry: OutboxEntry = {
    txnId,
    module: input.module,
    action: input.action,
    payload: { ...input.payload, txnId },
    label: input.label,
    createdAt: input.createdAt ?? new Date().toISOString(),
    status: 'pending',
    attempts: 0,
    lastError: null
  };

  const db = await getOutboxDb();
  try {
    await db.put(STORE_NAME, entry);
  } finally {
    db.close();
  }
  return entry;
}

export async function listOutboxEntries(): Promise<OutboxEntry[]> {
  const db = await getOutboxDb();
  try {
    const all = (await db.getAll(STORE_NAME)) as OutboxEntry[];
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } finally {
    db.close();
  }
}

export async function updateOutboxEntry(
  txnId: string,
  patch: Partial<Pick<OutboxEntry, 'status' | 'attempts' | 'lastError'>>
): Promise<OutboxEntry | null> {
  const db = await getOutboxDb();
  try {
    const existing = (await db.get(STORE_NAME, txnId)) as OutboxEntry | undefined;
    if (!existing) return null;
    const updated: OutboxEntry = {
      ...existing,
      ...patch
    };
    await db.put(STORE_NAME, updated);
    return updated;
  } finally {
    db.close();
  }
}

export async function removeOutboxEntry(txnId: string): Promise<void> {
  const db = await getOutboxDb();
  try {
    await db.delete(STORE_NAME, txnId);
  } finally {
    db.close();
  }
}

export async function clearOutbox(): Promise<void> {
  const db = await getOutboxDb();
  try {
    await db.clear(STORE_NAME);
  } finally {
    db.close();
  }
}

function isDuplicateCode(res: ApiEnvelope<unknown>): boolean {
  const code = res.error?.code;
  const gasCode = res.error?.gasCode;
  return (
    code === 'DUPLICATE_TXN' ||
    code === 'DUPLICATE_SUBMIT' ||
    gasCode === 'DUPLICATE_TXN' ||
    gasCode === 'DUPLICATE_SUBMIT'
  );
}

/**
 * Replays queued IndexedDB transactions in chronological order.
 * - Removes items on `ok: true` or idempotent `DUPLICATE_TXN` / `DUPLICATE_SUBMIT`.
 * - Pauses on `OFFLINE` / `TIMEOUT`, leaving remaining items `'pending'`.
 * - Isolates permanent validation/RBAC failures as `'failed'`.
 */
export async function replayOutbox(
  sender: (entry: OutboxEntry) => Promise<ApiEnvelope<unknown>>,
  opts: { includeFailed?: boolean } = {}
): Promise<OutboxReplaySummary> {
  const entries = await listOutboxEntries();
  const summary: OutboxReplaySummary = {
    synced: 0,
    reconciled: 0,
    failed: 0,
    pausedOffline: false
  };

  for (const entry of entries) {
    if (entry.status === 'failed' && !opts.includeFailed) {
      continue;
    }

    const attempts = entry.attempts + 1;
    await updateOutboxEntry(entry.txnId, {
      status: 'syncing',
      attempts,
      lastError: null
    });

    let res: ApiEnvelope<unknown>;
    try {
      res = await sender(entry);
    } catch (err) {
      res = {
        ok: false,
        data: null,
        error: {
          code: 'OFFLINE',
          message: err instanceof Error ? err.message : String(err)
        },
        meta: {
          source: 'offline-outbox',
          requestId: entry.txnId,
          timestamp: new Date().toISOString()
        }
      };
    }

    if (res.ok) {
      await removeOutboxEntry(entry.txnId);
      summary.synced++;
      continue;
    }

    if (isDuplicateCode(res)) {
      await removeOutboxEntry(entry.txnId);
      summary.reconciled++;
      continue;
    }

    const code = res.error?.code ?? 'INTERNAL_ERROR';
    const message = res.error?.message ?? 'Sinkronisasi gagal.';

    if (code === 'OFFLINE' || code === 'TIMEOUT') {
      await updateOutboxEntry(entry.txnId, {
        status: 'pending',
        lastError: message
      });
      summary.pausedOffline = true;
      break;
    }

    await updateOutboxEntry(entry.txnId, {
      status: 'failed',
      lastError: `${code}: ${message}`
    });
    summary.failed++;
  }

  return summary;
}
