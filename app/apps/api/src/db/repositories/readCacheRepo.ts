import { DatabaseSync } from 'node:sqlite';

export interface ReadCacheEntry<T = unknown> {
  key: string;
  data: T;
  updatedAt: string;
  expiresAt: string;
}

export function getReadCache<T = unknown>(db: DatabaseSync, key: string): ReadCacheEntry<T> | null {
  const row = db
    .prepare('SELECT * FROM read_cache WHERE cache_key = ?')
    .get(key) as Record<string, unknown> | undefined;

  if (!row) return null;

  const expiresAt = String(row.expires_at);
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    db.prepare('DELETE FROM read_cache WHERE cache_key = ?').run(key);
    return null;
  }

  try {
    const data = JSON.parse(String(row.payload_json)) as T;
    return {
      key: String(row.cache_key),
      data,
      updatedAt: String(row.updated_at),
      expiresAt
    };
  } catch {
    return null;
  }
}

export function setReadCache<T>(
  db: DatabaseSync,
  key: string,
  data: T,
  ttlSeconds = 300
): void {
  const nowMs = Date.now();
  const updatedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();

  db.prepare(
    `INSERT INTO read_cache (cache_key, payload_json, updated_at, expires_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       payload_json = excluded.payload_json,
       updated_at = excluded.updated_at,
       expires_at = excluded.expires_at`
  ).run(key, JSON.stringify(data), updatedAt, expiresAt);
}
