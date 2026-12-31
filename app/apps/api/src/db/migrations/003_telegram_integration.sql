CREATE TABLE IF NOT EXISTS telegram_bindings (
  telegram_user_id TEXT PRIMARY KEY,
  username TEXT,
  display_name TEXT,
  operator_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'gudang', 'teknisi', 'viewer')),
  allow_opname INTEGER NOT NULL DEFAULT 0,
  allow_wpl INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  bound_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telegram_pending_users (
  telegram_user_id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  username TEXT,
  display_name TEXT,
  seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE audit_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('web', 'whatsapp', 'telegram', 'cli', 'system')),
  action TEXT NOT NULL,
  target TEXT,
  ok INTEGER NOT NULL,
  detail_json TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO audit_events_new (id, actor, channel, action, target, ok, detail_json, created_at)
SELECT id, actor, channel, action, target, ok, detail_json, created_at FROM audit_events;

DROP TABLE audit_events;
ALTER TABLE audit_events_new RENAME TO audit_events;
CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events(created_at);
