import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

/**
 * Runs a callback inside an immediate SQLite transaction (`BEGIN IMMEDIATE`).
 */
export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if SQLite already closed or rolled back
    }
    throw err;
  }
}

/**
 * Opens a `node:sqlite` DatabaseSync connection, configures WAL & foreign keys,
 * and applies all pending `.sql` migrations inside `src/db/migrations`.
 */
export function openDatabase(sqlitePath: string): DatabaseSync {
  const isMemory = sqlitePath === ':memory:';
  if (!isMemory) {
    const absPath = path.resolve(sqlitePath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
  }

  const db = new DatabaseSync(sqlitePath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  applyMigrations(db);
  return db;
}

function applyMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const migrationsDir = fileURLToPath(new URL('./migrations', import.meta.url));
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`SQLite migrations directory not found: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const checkStmt = db.prepare('SELECT 1 AS applied FROM schema_migrations WHERE version = ?');
  const insertStmt = db.prepare(
    'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)'
  );

  for (const file of files) {
    const row = checkStmt.get(file);
    if (row) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    withTransaction(db, () => {
      db.exec(sql);
      insertStmt.run(file, new Date().toISOString());
    });
  }
}

/**
 * Executes a lightweight read probe (`SELECT 1`) against SQLite.
 */
export function checkDatabaseHealth(db: DatabaseSync): boolean {
  try {
    const row = db.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined;
    return row?.ok === 1;
  } catch {
    return false;
  }
}
