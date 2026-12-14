import { DatabaseSync } from 'node:sqlite';

export type WizardModule = 'stock' | 'wpl';

export interface WizardSessionRecord {
  chatId: string;
  module: WizardModule;
  step: string;
  state: Record<string, unknown>;
  expiresAt: string;
  updatedAt: string;
}

export function getWizardSession(db: DatabaseSync, chatId: string): WizardSessionRecord | null {
  const cleanChatId = chatId.trim();
  if (!cleanChatId) return null;

  const row = db
    .prepare('SELECT * FROM wizard_sessions WHERE chat_id = ?')
    .get(cleanChatId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const expiresAt = String(row.expires_at);
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    deleteWizardSession(db, cleanChatId);
    return null;
  }

  let state: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(String(row.state_json)) as unknown;
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      state = parsed as Record<string, unknown>;
    }
  } catch {
    state = {};
  }

  return {
    chatId: String(row.chat_id),
    module: String(row.module) === 'stock' ? 'stock' : 'wpl',
    step: String(row.step),
    state,
    expiresAt,
    updatedAt: String(row.updated_at)
  };
}

export function putWizardSession(
  db: DatabaseSync,
  chatId: string,
  module: WizardModule,
  step: string,
  state: Record<string, unknown>,
  ttlSeconds = 900
): WizardSessionRecord {
  const cleanChatId = chatId.trim();
  const nowMs = Date.now();
  const updatedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();

  db.prepare(
    `INSERT INTO wizard_sessions (chat_id, module, step, state_json, expires_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(chat_id) DO UPDATE SET
       module = excluded.module,
       step = excluded.step,
       state_json = excluded.state_json,
       expires_at = excluded.expires_at,
       updated_at = excluded.updated_at`
  ).run(cleanChatId, module, step.trim(), JSON.stringify(state ?? {}), expiresAt, updatedAt);

  return {
    chatId: cleanChatId,
    module,
    step: step.trim(),
    state: state ?? {},
    expiresAt,
    updatedAt
  };
}

export function deleteWizardSession(db: DatabaseSync, chatId: string): boolean {
  const cleanChatId = chatId.trim();
  if (!cleanChatId) return false;
  const res = db.prepare('DELETE FROM wizard_sessions WHERE chat_id = ?').run(cleanChatId);
  return Number(res.changes) > 0;
}
