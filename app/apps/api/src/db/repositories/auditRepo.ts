import { DatabaseSync } from 'node:sqlite';

export type AuditChannel = 'web' | 'whatsapp' | 'telegram' | 'cli' | 'system';

export interface AuditEventInput {
  actor: string;
  channel: AuditChannel;
  action: string;
  target?: string | null | undefined;
  ok: boolean;
  detail?: Record<string, unknown> | null | undefined;
}

export interface AuditEventRecord {
  id: number;
  actor: string;
  channel: AuditChannel;
  action: string;
  target: string | null;
  ok: boolean;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

export function recordAuditEvent(db: DatabaseSync, input: AuditEventInput): void {
  const now = new Date().toISOString();
  const target =
    input.target !== undefined && input.target !== null && input.target.trim() !== ''
      ? input.target.trim()
      : null;
  const detailJson = input.detail ? JSON.stringify(input.detail) : null;

  db.prepare(
    `INSERT INTO audit_events (actor, channel, action, target, ok, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(input.actor.trim() || 'system', input.channel, input.action.trim(), target, input.ok ? 1 : 0, detailJson, now);
}

export function listAuditEvents(db: DatabaseSync, limit = 100): AuditEventRecord[] {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 500);
  const rows = db
    .prepare('SELECT * FROM audit_events ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as Record<string, unknown>[];

  return rows.map((row) => {
    let detail: Record<string, unknown> | null = null;
    if (typeof row.detail_json === 'string' && row.detail_json !== '') {
      try {
        const parsed = JSON.parse(row.detail_json) as unknown;
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          detail = parsed as Record<string, unknown>;
        }
      } catch {
        detail = null;
      }
    }

    const ch = String(row.channel);
    const channel: AuditChannel =
      ch === 'web' || ch === 'whatsapp' || ch === 'telegram' || ch === 'cli' ? ch : 'system';

    return {
      id: Number(row.id),
      actor: String(row.actor),
      channel,
      action: String(row.action),
      target: row.target === null || row.target === undefined ? null : String(row.target),
      ok: Number(row.ok) === 1,
      detail,
      createdAt: String(row.created_at)
    };
  });
}
