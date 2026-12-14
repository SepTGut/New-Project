import { DatabaseSync } from 'node:sqlite';

export interface IdempotencyEntry<T = unknown> {
  txnId: string;
  action: string;
  response: T;
  createdAt: string;
  expiresAt: string;
}

export function getIdempotencyEntry<T = unknown>(
  db: DatabaseSync,
  txnId: string,
  action: string
): IdempotencyEntry<T> | null {
  const cleanTxn = txnId.trim();
  if (!cleanTxn) return null;

  const row = db
    .prepare('SELECT * FROM idempotency_cache WHERE txn_id = ? AND action = ?')
    .get(cleanTxn, action.trim()) as Record<string, unknown> | undefined;

  if (!row) return null;

  const expiresAt = String(row.expires_at);
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    db.prepare('DELETE FROM idempotency_cache WHERE txn_id = ?').run(cleanTxn);
    return null;
  }

  try {
    const response = JSON.parse(String(row.response_json)) as T;
    return {
      txnId: String(row.txn_id),
      action: String(row.action),
      response,
      createdAt: String(row.created_at),
      expiresAt
    };
  } catch {
    return null;
  }
}

export function saveIdempotencyEntry<T>(
  db: DatabaseSync,
  txnId: string,
  action: string,
  response: T,
  ttlSeconds = 86400
): void {
  const cleanTxn = txnId.trim();
  if (!cleanTxn) return;

  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();

  db.prepare(
    `INSERT INTO idempotency_cache (txn_id, action, response_json, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(txn_id) DO UPDATE SET
       action = excluded.action,
       response_json = excluded.response_json,
       created_at = excluded.created_at,
       expires_at = excluded.expires_at`
  ).run(cleanTxn, action.trim(), JSON.stringify(response), createdAt, expiresAt);
}
