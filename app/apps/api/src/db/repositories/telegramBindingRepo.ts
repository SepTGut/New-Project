import { DatabaseSync } from 'node:sqlite';
import { APP_ROLES, AppRole, TelegramBinding } from '@app/shared';

export interface TelegramBindingRecord extends TelegramBinding {
  boundBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PendingTelegramUserRecord {
  telegramUserId: string;
  chatId: string;
  username: string | null;
  displayName: string | null;
  seenAt: string;
  updatedAt: string;
}

export interface UpsertTelegramBindingInput {
  telegramUserId: string;
  username?: string | null | undefined;
  displayName?: string | null | undefined;
  operatorName: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  active: boolean;
  boundBy: string;
}

export interface UpdateTelegramBindingPatch {
  username?: string | null | undefined;
  displayName?: string | null | undefined;
  operatorName?: string | undefined;
  role?: AppRole | undefined;
  allowOpname?: boolean | undefined;
  allowWpl?: boolean | undefined;
  active?: boolean | undefined;
  boundBy?: string | undefined;
}

export interface UpsertPendingTelegramUserInput {
  telegramUserId: string;
  chatId: string;
  username?: string | null | undefined;
  displayName?: string | null | undefined;
}

function parseRole(raw: unknown): AppRole {
  const val = String(raw);
  if ((APP_ROLES as readonly string[]).includes(val)) {
    return val as AppRole;
  }
  throw new Error(`Invalid telegram binding role "${val}"`);
}

function normalizeOptionalText(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  return trimmed === '' ? null : trimmed;
}

function normalizeUsername(raw: unknown): string | null {
  const val = normalizeOptionalText(raw);
  if (!val) return null;
  return val.replace(/^@+/, '');
}

function toTelegramBindingRecord(row: Record<string, unknown>): TelegramBindingRecord {
  return {
    telegramUserId: String(row.telegram_user_id),
    username: normalizeOptionalText(row.username),
    displayName: normalizeOptionalText(row.display_name),
    operatorName: String(row.operator_name),
    role: parseRole(row.role),
    allowOpname: Number(row.allow_opname) === 1,
    allowWpl: Number(row.allow_wpl) === 1,
    active: Number(row.active) === 1,
    boundBy: String(row.bound_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function toPendingTelegramUserRecord(row: Record<string, unknown>): PendingTelegramUserRecord {
  return {
    telegramUserId: String(row.telegram_user_id),
    chatId: String(row.chat_id),
    username: normalizeOptionalText(row.username),
    displayName: normalizeOptionalText(row.display_name),
    seenAt: String(row.seen_at),
    updatedAt: String(row.updated_at)
  };
}

export function normalizeTelegramUserId(raw: string): string {
  const clean = raw.replace(/^tg:/i, '').trim();
  return /^\d{4,20}$/.test(clean) ? clean : '';
}

export function listTelegramBindings(db: DatabaseSync): TelegramBindingRecord[] {
  const rows = db
    .prepare('SELECT * FROM telegram_bindings ORDER BY operator_name ASC, telegram_user_id ASC')
    .all() as Record<string, unknown>[];
  return rows.map(toTelegramBindingRecord);
}

export function findTelegramBinding(
  db: DatabaseSync,
  telegramUserId: string
): TelegramBindingRecord | null {
  const clean = normalizeTelegramUserId(telegramUserId);
  if (!clean) return null;
  const row = db
    .prepare('SELECT * FROM telegram_bindings WHERE telegram_user_id = ?')
    .get(clean) as Record<string, unknown> | undefined;
  return row ? toTelegramBindingRecord(row) : null;
}

export function upsertTelegramBinding(
  db: DatabaseSync,
  input: UpsertTelegramBindingInput
): TelegramBindingRecord {
  const cleanId = normalizeTelegramUserId(input.telegramUserId);
  if (!cleanId) {
    throw new Error('Telegram User ID wajib berupa angka 4-20 digit.');
  }

  const now = new Date().toISOString();
  const pending = findPendingTelegramUser(db, cleanId);
  const resolvedUsername =
    input.username !== undefined ? normalizeUsername(input.username) : (pending?.username ?? null);
  const resolvedDisplayName =
    input.displayName !== undefined
      ? normalizeOptionalText(input.displayName)
      : (pending?.displayName ?? null);

  db.prepare(
    `INSERT INTO telegram_bindings (
      telegram_user_id, username, display_name, operator_name, role, allow_opname, allow_wpl,
      active, bound_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(telegram_user_id) DO UPDATE SET
      username = COALESCE(excluded.username, telegram_bindings.username),
      display_name = COALESCE(excluded.display_name, telegram_bindings.display_name),
      operator_name = excluded.operator_name,
      role = excluded.role,
      allow_opname = excluded.allow_opname,
      allow_wpl = excluded.allow_wpl,
      active = excluded.active,
      bound_by = excluded.bound_by,
      updated_at = excluded.updated_at`
  ).run(
    cleanId,
    resolvedUsername,
    resolvedDisplayName,
    input.operatorName.trim(),
    input.role,
    input.allowOpname ? 1 : 0,
    input.allowWpl ? 1 : 0,
    input.active ? 1 : 0,
    input.boundBy.trim(),
    now,
    now
  );

  deletePendingTelegramUser(db, cleanId);

  const saved = findTelegramBinding(db, cleanId);
  if (!saved) {
    throw new Error('Failed to retrieve upserted telegram binding.');
  }
  return saved;
}

export function updateTelegramBinding(
  db: DatabaseSync,
  telegramUserId: string,
  patch: UpdateTelegramBindingPatch
): TelegramBindingRecord | null {
  const cleanId = normalizeTelegramUserId(telegramUserId);
  const existing = findTelegramBinding(db, cleanId);
  if (!existing) return null;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE telegram_bindings SET
      username = ?,
      display_name = ?,
      operator_name = ?,
      role = ?,
      allow_opname = ?,
      allow_wpl = ?,
      active = ?,
      bound_by = ?,
      updated_at = ?
     WHERE telegram_user_id = ?`
  ).run(
    patch.username !== undefined ? normalizeUsername(patch.username) : (existing.username ?? null),
    patch.displayName !== undefined
      ? normalizeOptionalText(patch.displayName)
      : (existing.displayName ?? null),
    patch.operatorName !== undefined ? patch.operatorName.trim() : existing.operatorName,
    patch.role ?? existing.role,
    (patch.allowOpname ?? existing.allowOpname) ? 1 : 0,
    (patch.allowWpl ?? existing.allowWpl) ? 1 : 0,
    (patch.active ?? existing.active) ? 1 : 0,
    patch.boundBy !== undefined ? patch.boundBy.trim() : existing.boundBy,
    now,
    cleanId
  );

  return findTelegramBinding(db, cleanId);
}

export function deleteTelegramBinding(db: DatabaseSync, telegramUserId: string): boolean {
  const cleanId = normalizeTelegramUserId(telegramUserId);
  if (!cleanId) return false;
  const res = db
    .prepare('DELETE FROM telegram_bindings WHERE telegram_user_id = ?')
    .run(cleanId);
  return Number(res.changes) > 0;
}

export function findPendingTelegramUser(
  db: DatabaseSync,
  telegramUserId: string
): PendingTelegramUserRecord | null {
  const cleanId = normalizeTelegramUserId(telegramUserId);
  if (!cleanId) return null;
  const row = db
    .prepare('SELECT * FROM telegram_pending_users WHERE telegram_user_id = ?')
    .get(cleanId) as Record<string, unknown> | undefined;
  return row ? toPendingTelegramUserRecord(row) : null;
}

export function upsertPendingTelegramUser(
  db: DatabaseSync,
  input: UpsertPendingTelegramUserInput
): PendingTelegramUserRecord | null {
  const cleanId = normalizeTelegramUserId(input.telegramUserId);
  if (!cleanId) return null;
  const now = new Date().toISOString();
  const chatId = input.chatId.trim() || `tg:${cleanId}`;
  const username = normalizeUsername(input.username);
  const displayName = normalizeOptionalText(input.displayName);

  db.prepare(
    `INSERT INTO telegram_pending_users (
      telegram_user_id, chat_id, username, display_name, seen_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(telegram_user_id) DO UPDATE SET
      chat_id = excluded.chat_id,
      username = COALESCE(excluded.username, telegram_pending_users.username),
      display_name = COALESCE(excluded.display_name, telegram_pending_users.display_name),
      updated_at = excluded.updated_at`
  ).run(cleanId, chatId, username, displayName, now, now);

  return findPendingTelegramUser(db, cleanId);
}

export function listPendingTelegramUsers(db: DatabaseSync): PendingTelegramUserRecord[] {
  const rows = db
    .prepare('SELECT * FROM telegram_pending_users ORDER BY updated_at DESC')
    .all() as Record<string, unknown>[];
  return rows.map(toPendingTelegramUserRecord);
}

export function deletePendingTelegramUser(db: DatabaseSync, telegramUserId: string): boolean {
  const cleanId = normalizeTelegramUserId(telegramUserId);
  if (!cleanId) return false;
  const res = db
    .prepare('DELETE FROM telegram_pending_users WHERE telegram_user_id = ?')
    .run(cleanId);
  return Number(res.changes) > 0;
}
