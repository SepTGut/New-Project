import { DatabaseSync } from 'node:sqlite';
import { APP_ROLES, AppRole, OperatorBinding } from '@app/shared';

export interface PhoneBindingRecord extends OperatorBinding {
  boundBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LidMappingRecord {
  lid: string;
  phoneE164: string | null;
  pushName: string | null;
  source: string;
  seenAt: string;
  updatedAt: string;
}

export interface UpsertPhoneBindingInput {
  phoneE164: string;
  operatorName: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  active: boolean;
  boundBy: string;
}

export interface UpdatePhoneBindingPatch {
  operatorName?: string | undefined;
  role?: AppRole | undefined;
  allowOpname?: boolean | undefined;
  allowWpl?: boolean | undefined;
  active?: boolean | undefined;
  boundBy?: string | undefined;
}

function parseRole(raw: unknown): AppRole {
  const val = String(raw);
  if ((APP_ROLES as readonly string[]).includes(val)) {
    return val as AppRole;
  }
  throw new Error(`Invalid phone binding role "${val}"`);
}

function toPhoneBindingRecord(row: Record<string, unknown>): PhoneBindingRecord {
  return {
    phoneE164: String(row.phone_e164),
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

function toLidMappingRecord(row: Record<string, unknown>): LidMappingRecord {
  return {
    lid: String(row.lid),
    phoneE164:
      row.phone_e164 === null || row.phone_e164 === undefined || row.phone_e164 === ''
        ? null
        : String(row.phone_e164),
    pushName:
      row.push_name === null || row.push_name === undefined || row.push_name === ''
        ? null
        : String(row.push_name),
    source: String(row.source),
    seenAt: String(row.seen_at),
    updatedAt: String(row.updated_at)
  };
}

export function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

export function listPhoneBindings(db: DatabaseSync): PhoneBindingRecord[] {
  const rows = db
    .prepare('SELECT * FROM phone_bindings ORDER BY operator_name ASC, phone_e164 ASC')
    .all() as Record<string, unknown>[];
  return rows.map(toPhoneBindingRecord);
}

export function findPhoneBinding(db: DatabaseSync, phoneE164: string): PhoneBindingRecord | null {
  const clean = normalizePhoneDigits(phoneE164);
  if (!clean) return null;
  const row = db
    .prepare('SELECT * FROM phone_bindings WHERE phone_e164 = ?')
    .get(clean) as Record<string, unknown> | undefined;
  return row ? toPhoneBindingRecord(row) : null;
}

export function upsertPhoneBinding(
  db: DatabaseSync,
  input: UpsertPhoneBindingInput
): PhoneBindingRecord {
  const cleanPhone = normalizePhoneDigits(input.phoneE164);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO phone_bindings (
      phone_e164, operator_name, role, allow_opname, allow_wpl, active,
      bound_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(phone_e164) DO UPDATE SET
      operator_name = excluded.operator_name,
      role = excluded.role,
      allow_opname = excluded.allow_opname,
      allow_wpl = excluded.allow_wpl,
      active = excluded.active,
      bound_by = excluded.bound_by,
      updated_at = excluded.updated_at`
  ).run(
    cleanPhone,
    input.operatorName.trim(),
    input.role,
    input.allowOpname ? 1 : 0,
    input.allowWpl ? 1 : 0,
    input.active ? 1 : 0,
    input.boundBy.trim(),
    now,
    now
  );

  const saved = findPhoneBinding(db, cleanPhone);
  if (!saved) {
    throw new Error('Failed to retrieve upserted phone binding.');
  }
  return saved;
}

export function updatePhoneBinding(
  db: DatabaseSync,
  phoneE164: string,
  patch: UpdatePhoneBindingPatch
): PhoneBindingRecord | null {
  const cleanPhone = normalizePhoneDigits(phoneE164);
  const existing = findPhoneBinding(db, cleanPhone);
  if (!existing) return null;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE phone_bindings SET
      operator_name = ?,
      role = ?,
      allow_opname = ?,
      allow_wpl = ?,
      active = ?,
      bound_by = ?,
      updated_at = ?
     WHERE phone_e164 = ?`
  ).run(
    patch.operatorName !== undefined ? patch.operatorName.trim() : existing.operatorName,
    patch.role ?? existing.role,
    (patch.allowOpname ?? existing.allowOpname) ? 1 : 0,
    (patch.allowWpl ?? existing.allowWpl) ? 1 : 0,
    (patch.active ?? existing.active) ? 1 : 0,
    patch.boundBy !== undefined ? patch.boundBy.trim() : existing.boundBy,
    now,
    cleanPhone
  );

  return findPhoneBinding(db, cleanPhone);
}

export function deletePhoneBinding(db: DatabaseSync, phoneE164: string): boolean {
  const cleanPhone = normalizePhoneDigits(phoneE164);
  if (!cleanPhone) return false;
  const res = db
    .prepare('DELETE FROM phone_bindings WHERE phone_e164 = ?')
    .run(cleanPhone);
  return Number(res.changes) > 0;
}

export function findLidMapping(db: DatabaseSync, lid: string): LidMappingRecord | null {
  const cleanLid = lid.trim();
  if (!cleanLid) return null;
  const row = db
    .prepare('SELECT * FROM lid_mappings WHERE lid = ?')
    .get(cleanLid) as Record<string, unknown> | undefined;
  return row ? toLidMappingRecord(row) : null;
}

export function upsertLidMapping(
  db: DatabaseSync,
  input: {
    lid: string;
    phoneE164?: string | null | undefined;
    pushName?: string | null | undefined;
    source: string;
  }
): LidMappingRecord {
  const cleanLid = input.lid.trim();
  const cleanPhone =
    typeof input.phoneE164 === 'string' && input.phoneE164.trim() !== ''
      ? normalizePhoneDigits(input.phoneE164)
      : null;
  const cleanPushName =
    typeof input.pushName === 'string' && input.pushName.trim() !== ''
      ? input.pushName.trim()
      : null;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO lid_mappings (lid, phone_e164, push_name, source, seen_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(lid) DO UPDATE SET
       phone_e164 = COALESCE(excluded.phone_e164, lid_mappings.phone_e164),
       push_name = COALESCE(excluded.push_name, lid_mappings.push_name),
       source = excluded.source,
       updated_at = excluded.updated_at`
  ).run(cleanLid, cleanPhone, cleanPushName, input.source.trim(), now, now);

  const saved = findLidMapping(db, cleanLid);
  if (!saved) {
    throw new Error('Failed to load upserted LID mapping.');
  }
  return saved;
}

export function listPendingLids(db: DatabaseSync): LidMappingRecord[] {
  const rows = db
    .prepare(
      "SELECT * FROM lid_mappings WHERE phone_e164 IS NULL OR phone_e164 = '' ORDER BY updated_at DESC"
    )
    .all() as Record<string, unknown>[];
  return rows.map(toLidMappingRecord);
}
