-- Persistent encrypted runtime overrides managed via /admin (e.g. live Telegram bot token)
CREATE TABLE IF NOT EXISTS bot_runtime_config (
  key TEXT PRIMARY KEY,
  value_enc TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
