import { DatabaseSync } from 'node:sqlite';
import {
  FaqSearchResult,
  FaqSopCreateInput,
  FaqSopItem,
  FaqSopUpdateInput,
  ProcurementImportRow,
  ProcurementItem,
  collapseWhitespace
} from '@app/shared';
import { withTransaction } from '../sqlite.js';

interface SopDbRow {
  id: number;
  question: string;
  answer: string;
  keywords: string;
  sort_order: number;
  active: number;
  updated_by: string;
  updated_at: string;
}

interface ProcurementDbRow {
  id: number;
  kode_material: string;
  bangunan: string;
  description: string;
  spec_tech: string;
  qty_bom: number | null;
  unit: string;
  rev: string;
  qty_pr: number | null;
  nomor_pr: string;
  tanggal_pr: string;
  target_eta: string;
  nomor_po: string;
  status_po: string;
  eta_po: string;
  status_kedatangan: string;
  tanggal_kedatangan: string;
  qty_kedatangan: number | null;
  deviasi: number | null;
  imported_at: string;
}

function mapSopRow(row: SopDbRow): FaqSopItem {
  return {
    id: row.id,
    question: row.question,
    answer: row.answer,
    keywords: row.keywords,
    sortOrder: row.sort_order,
    active: row.active === 1,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at
  };
}

function mapProcurementRow(row: ProcurementDbRow): ProcurementItem {
  return {
    id: row.id,
    kodeMaterial: row.kode_material,
    bangunan: row.bangunan,
    description: row.description,
    specTech: row.spec_tech,
    qtyBom: row.qty_bom,
    unit: row.unit,
    rev: row.rev,
    qtyPr: row.qty_pr,
    nomorPr: row.nomor_pr,
    tanggalPr: row.tanggal_pr,
    targetEta: row.target_eta,
    nomorPo: row.nomor_po,
    statusPo: row.status_po,
    etaPo: row.eta_po,
    statusKedatangan: row.status_kedatangan,
    tanggalKedatangan: row.tanggal_kedatangan,
    qtyKedatangan: row.qty_kedatangan,
    deviasi: row.deviasi,
    importedAt: row.imported_at
  };
}

function escapeSqlLike(token: string): string {
  return token.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function listAllSopFaqs(db: DatabaseSync): FaqSopItem[] {
  const rows = db
    .prepare(
      'SELECT id, question, answer, keywords, sort_order, active, updated_by, updated_at FROM faq_sop_items ORDER BY sort_order ASC, id ASC'
    )
    .all() as unknown as SopDbRow[];
  return rows.map(mapSopRow);
}

export function createSopFaq(
  db: DatabaseSync,
  input: FaqSopCreateInput,
  actor: string
): FaqSopItem {
  const now = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO faq_sop_items (question, answer, keywords, sort_order, active, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.question,
      input.answer,
      input.keywords ?? '',
      input.sortOrder ?? 100,
      input.active === false ? 0 : 1,
      actor,
      now
    );

  const inserted = db
    .prepare(
      'SELECT id, question, answer, keywords, sort_order, active, updated_by, updated_at FROM faq_sop_items WHERE id = ?'
    )
    .get(Number(res.lastInsertRowid)) as unknown as SopDbRow;
  return mapSopRow(inserted);
}

export function updateSopFaq(
  db: DatabaseSync,
  id: number,
  patch: FaqSopUpdateInput,
  actor: string
): FaqSopItem | null {
  const existing = db
    .prepare(
      'SELECT id, question, answer, keywords, sort_order, active, updated_by, updated_at FROM faq_sop_items WHERE id = ?'
    )
    .get(id) as unknown as SopDbRow | undefined;

  if (!existing) return null;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE faq_sop_items
     SET question = ?, answer = ?, keywords = ?, sort_order = ?, active = ?, updated_by = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    patch.question ?? existing.question,
    patch.answer ?? existing.answer,
    patch.keywords ?? existing.keywords,
    patch.sortOrder ?? existing.sort_order,
    patch.active === undefined ? existing.active : patch.active ? 1 : 0,
    actor,
    now,
    id
  );

  const updated = db
    .prepare(
      'SELECT id, question, answer, keywords, sort_order, active, updated_by, updated_at FROM faq_sop_items WHERE id = ?'
    )
    .get(id) as unknown as SopDbRow;
  return mapSopRow(updated);
}

export function deleteSopFaq(db: DatabaseSync, id: number): boolean {
  const res = db.prepare('DELETE FROM faq_sop_items WHERE id = ?').run(id);
  return res.changes > 0;
}

export function countProcurementItems(db: DatabaseSync): number {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM procurement_items').get() as { cnt?: number };
  return typeof row.cnt === 'number' ? row.cnt : 0;
}

export function replaceProcurementItems(
  db: DatabaseSync,
  items: readonly ProcurementImportRow[]
): number {
  const importedAt = new Date().toISOString();
  return withTransaction(db, () => {
    db.prepare('DELETE FROM procurement_items').run();
    const stmt = db.prepare(
      `INSERT INTO procurement_items (
        kode_material, bangunan, description, spec_tech,
        qty_bom, unit, rev, qty_pr, nomor_pr, tanggal_pr, target_eta,
        nomor_po, status_po, eta_po, status_kedatangan, tanggal_kedatangan,
        qty_kedatangan, deviasi, imported_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of items) {
      stmt.run(
        item.kodeMaterial,
        item.bangunan,
        item.description,
        item.specTech,
        item.qtyBom,
        item.unit,
        item.rev,
        item.qtyPr,
        item.nomorPr,
        item.tanggalPr,
        item.targetEta,
        item.nomorPo,
        item.statusPo,
        item.etaPo,
        item.statusKedatangan,
        item.tanggalKedatangan,
        item.qtyKedatangan,
        item.deviasi,
        importedAt
      );
    }
    return items.length;
  });
}

export function searchDualFaq(
  db: DatabaseSync,
  rawQuery: string,
  opts: { sopLimit?: number; procurementLimit?: number } = {}
): FaqSearchResult {
  const query = collapseWhitespace(rawQuery);
  const sopLimit = Math.max(1, Math.min(opts.sopLimit ?? 10, 50));
  const procLimit = Math.max(1, Math.min(opts.procurementLimit ?? 25, 200));

  const tokens = query
    .toLowerCase()
    .split(/[\s,;|/]+/)
    .filter(Boolean)
    .slice(0, 10);

  const activeSopRows = db
    .prepare(
      'SELECT id, question, answer, keywords, sort_order, active, updated_by, updated_at FROM faq_sop_items WHERE active = 1 ORDER BY sort_order ASC, id ASC'
    )
    .all() as unknown as SopDbRow[];

  const matchedSop =
    tokens.length === 0
      ? activeSopRows.slice(0, sopLimit).map(mapSopRow)
      : activeSopRows
          .filter((row) => {
            const hay = `${row.question} ${row.answer} ${row.keywords}`.toLowerCase();
            return tokens.every((t) => hay.includes(t));
          })
          .slice(0, sopLimit)
          .map(mapSopRow);

  const totalProcurement = countProcurementItems(db);

  let matchedProcRows: ProcurementDbRow[];
  if (tokens.length === 0) {
    matchedProcRows = db
      .prepare('SELECT * FROM procurement_items ORDER BY id ASC LIMIT ?')
      .all(procLimit) as unknown as ProcurementDbRow[];
  } else {
    const searchableExpr =
      "LOWER(kode_material || ' ' || bangunan || ' ' || description || ' ' || spec_tech || ' ' || nomor_pr || ' ' || nomor_po || ' ' || status_po || ' ' || status_kedatangan)";
    const whereClauses = tokens.map(() => `${searchableExpr} LIKE ? ESCAPE '\\'`);
    const likeParams = tokens.map((t) => `%${escapeSqlLike(t)}%`);
    matchedProcRows = db
      .prepare(`SELECT * FROM procurement_items WHERE ${whereClauses.join(' AND ')} ORDER BY id ASC LIMIT ?`)
      .all(...likeParams, procLimit) as unknown as ProcurementDbRow[];
  }

  return {
    query,
    sop: matchedSop,
    procurement: matchedProcRows.map(mapProcurementRow),
    totalProcurement
  };
}
