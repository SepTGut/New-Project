import { DatabaseSync } from 'node:sqlite';
import { APP_ROLES, AppRole } from '@app/shared';

export interface UserRecord {
  id: number;
  username: string;
  displayName: string;
  passwordHash: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  isSharedKiosk: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PublicUserRecord = Omit<UserRecord, 'passwordHash'>;

export interface RefreshTokenRecord {
  tokenHash: string;
  userId: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreateUserInput {
  username: string;
  displayName: string;
  passwordHash: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  isSharedKiosk?: boolean | undefined;
  active?: boolean | undefined;
}

export interface UpdateUserPatch {
  displayName?: string | undefined;
  passwordHash?: string | undefined;
  role?: AppRole | undefined;
  allowOpname?: boolean | undefined;
  allowWpl?: boolean | undefined;
  isSharedKiosk?: boolean | undefined;
  active?: boolean | undefined;
}

function parseRole(raw: unknown): AppRole {
  const val = String(raw);
  if ((APP_ROLES as readonly string[]).includes(val)) {
    return val as AppRole;
  }
  throw new Error(`Invalid persisted role "${val}"`);
}

function toUserRecord(row: Record<string, unknown>): UserRecord {
  return {
    id: Number(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    passwordHash: String(row.password_hash),
    role: parseRole(row.role),
    allowOpname: Number(row.allow_opname) === 1,
    allowWpl: Number(row.allow_wpl) === 1,
    isSharedKiosk: Number(row.is_shared_kiosk) === 1,
    active: Number(row.active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function toRefreshTokenRecord(row: Record<string, unknown>): RefreshTokenRecord {
  return {
    tokenHash: String(row.token_hash),
    userId: Number(row.user_id),
    expiresAt: String(row.expires_at),
    revokedAt: row.revoked_at === null || row.revoked_at === undefined ? null : String(row.revoked_at),
    createdAt: String(row.created_at)
  };
}

export function toPublicUser(user: UserRecord): PublicUserRecord {
  const { passwordHash: _omitted, ...pub } = user;
  return pub;
}

export function findUserByUsername(db: DatabaseSync, username: string): UserRecord | null {
  const clean = username.trim().toLowerCase();
  if (!clean) return null;
  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(username) = ?')
    .get(clean) as Record<string, unknown> | undefined;
  return row ? toUserRecord(row) : null;
}

export function findUserById(db: DatabaseSync, id: number): UserRecord | null {
  const row = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? toUserRecord(row) : null;
}

export function listUsers(db: DatabaseSync): PublicUserRecord[] {
  const rows = db
    .prepare('SELECT * FROM users ORDER BY id ASC')
    .all() as Record<string, unknown>[];
  return rows.map((row) => toPublicUser(toUserRecord(row)));
}

export function createUser(db: DatabaseSync, input: CreateUserInput): UserRecord {
  const now = new Date().toISOString();
  const cleanUsername = input.username.trim().toLowerCase();
  const res = db
    .prepare(
      `INSERT INTO users (
        username, display_name, password_hash, role,
        allow_opname, allow_wpl, is_shared_kiosk, active,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      cleanUsername,
      input.displayName.trim(),
      input.passwordHash,
      input.role,
      input.allowOpname ? 1 : 0,
      input.allowWpl ? 1 : 0,
      input.isSharedKiosk ? 1 : 0,
      input.active === false ? 0 : 1,
      now,
      now
    );

  const created = findUserById(db, Number(res.lastInsertRowid));
  if (!created) {
    throw new Error('Failed to load newly inserted user record.');
  }
  return created;
}

export function updateUser(db: DatabaseSync, id: number, patch: UpdateUserPatch): UserRecord | null {
  const existing = findUserById(db, id);
  if (!existing) return null;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE users SET
      display_name = ?,
      password_hash = ?,
      role = ?,
      allow_opname = ?,
      allow_wpl = ?,
      is_shared_kiosk = ?,
      active = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    patch.displayName !== undefined ? patch.displayName.trim() : existing.displayName,
    patch.passwordHash ?? existing.passwordHash,
    patch.role ?? existing.role,
    (patch.allowOpname ?? existing.allowOpname) ? 1 : 0,
    (patch.allowWpl ?? existing.allowWpl) ? 1 : 0,
    (patch.isSharedKiosk ?? existing.isSharedKiosk) ? 1 : 0,
    (patch.active ?? existing.active) ? 1 : 0,
    now,
    id
  );

  return findUserById(db, id);
}

export function saveRefreshToken(
  db: DatabaseSync,
  input: { tokenHash: string; userId: number; expiresAt: string }
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO refresh_tokens (token_hash, user_id, expires_at, revoked_at, created_at)
     VALUES (?, ?, ?, NULL, ?)`
  ).run(input.tokenHash, input.userId, input.expiresAt, now);
}

export function findRefreshTokenByHash(
  db: DatabaseSync,
  tokenHash: string
): RefreshTokenRecord | null {
  const row = db
    .prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?')
    .get(tokenHash) as Record<string, unknown> | undefined;
  return row ? toRefreshTokenRecord(row) : null;
}

export function revokeRefreshToken(db: DatabaseSync, tokenHash: string): void {
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE token_hash = ?'
  ).run(now, tokenHash);
}

export function revokeAllUserRefreshTokens(db: DatabaseSync, userId: number): void {
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ? AND revoked_at IS NULL'
  ).run(now, userId);
}

export function purgeExpiredRefreshTokens(
  db: DatabaseSync,
  nowIso = new Date().toISOString()
): number {
  const res = db
    .prepare('DELETE FROM refresh_tokens WHERE expires_at <= ?')
    .run(nowIso);
  return Number(res.changes);
}
