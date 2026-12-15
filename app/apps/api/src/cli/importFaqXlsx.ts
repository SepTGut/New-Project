import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import {
  ProcurementImportRow,
  collapseWhitespace,
  procurementImportRowSchema
} from '@app/shared';
import { recordAuditEvent } from '../db/repositories/auditRepo.js';
import { replaceProcurementItems } from '../db/repositories/faqRepo.js';
import { openDatabase } from '../db/sqlite.js';

const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LFH_SIG = 0x04034b50;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function readZipEntries(buf: Buffer): Map<string, Buffer> {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === ZIP_EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('File bukan arsip XLSX/ZIP yang valid (EOCD tidak ditemukan).');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();

  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== ZIP_CD_SIG) {
      throw new Error('Struktur Central Directory ZIP/XLSX tidak valid.');
    }

    const compressionMethod = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const entryName = buf.toString('utf8', pos + 46, pos + 46 + nameLen).replace(/\\/g, '/');

    if (
      localHeaderOffset + 30 <= buf.length &&
      buf.readUInt32LE(localHeaderOffset) === ZIP_LFH_SIG
    ) {
      const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const slice = buf.subarray(dataStart, dataStart + compressedSize);

      if (compressionMethod === 0) {
        entries.set(entryName.toLowerCase(), Buffer.from(slice));
      } else if (compressionMethod === 8) {
        entries.set(entryName.toLowerCase(), inflateRawSync(slice));
      }
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function parseSharedStrings(xmlText: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;
  const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;

  for (const siMatch of xmlText.matchAll(siRegex)) {
    const inner = siMatch[1] ?? '';
    let combined = '';
    for (const tMatch of inner.matchAll(tRegex)) {
      combined += decodeXmlEntities(tMatch[1] ?? '');
    }
    strings.push(combined);
  }
  return strings;
}

function columnLettersToIndex(letters: string): number {
  let col = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function formatExcelDateIfSerial(rawVal: string): string {
  const num = Number(rawVal);
  if (!Number.isFinite(num) || num < 20000 || num > 90000) return rawVal;
  // Excel epoch 1899-12-30 UTC (accounts for Lotus 1900 leap-year bug)
  const utcMs = Date.UTC(1899, 11, 30) + Math.floor(num) * 86_400_000;
  return new Date(utcMs).toISOString().slice(0, 10);
}

function resolveFirstSheetEntry(entries: Map<string, Buffer>): Buffer {
  const workbookBuf = entries.get('xl/workbook.xml');
  const relsBuf = entries.get('xl/_rels/workbook.xml.rels');

  if (workbookBuf && relsBuf) {
    const workbookXml = workbookBuf.toString('utf8');
    const relsXml = relsBuf.toString('utf8');
    const firstSheetMatch = workbookXml.match(/<sheet\b[^>]*r:id="([^"]+)"/i);
    if (firstSheetMatch?.[1]) {
      const targetRid = firstSheetMatch[1];
      const relRegex = /<Relationship\b[^>]*>/gi;
      for (const relMatch of relsXml.matchAll(relRegex)) {
        const tag = relMatch[0];
        const idMatch = tag.match(/\bId="([^"]+)"/i);
        const targetMatch = tag.match(/\bTarget="([^"]+)"/i);
        if (idMatch?.[1] === targetRid && targetMatch?.[1]) {
          const cleanTarget = targetMatch[1].replace(/^\/+/, '');
          const candidate = cleanTarget.toLowerCase().startsWith('xl/')
            ? cleanTarget.toLowerCase()
            : `xl/${cleanTarget.toLowerCase()}`;
          const sheetBuf = entries.get(candidate);
          if (sheetBuf) return sheetBuf;
        }
      }
    }
  }

  const fallback = entries.get('xl/worksheets/sheet1.xml');
  if (!fallback) {
    throw new Error('Worksheet pertama tidak ditemukan inside XLSX.');
  }
  return fallback;
}

function parseWorksheetRows(sheetXml: string, sharedStrings: readonly string[]): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

  for (const rowMatch of sheetXml.matchAll(rowRegex)) {
    const rowInner = rowMatch[1] ?? '';
    const rowCells: string[] = [];

    for (const cellMatch of rowInner.matchAll(cellRegex)) {
      const attrs = cellMatch[1] ?? '';
      const inner = cellMatch[2] ?? '';
      const refMatch = attrs.match(/\br="([A-Za-z]+)\d+"/);
      if (!refMatch?.[1]) continue;

      const colIdx = columnLettersToIndex(refMatch[1]);
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch?.[1] ?? '';

      let cellText = '';
      if (cellType === 'inlineStr') {
        const parts: string[] = [];
        for (const tMatch of inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
          parts.push(decodeXmlEntities(tMatch[1] ?? ''));
        }
        cellText = parts.join('');
      } else {
        const vMatch = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1] ?? '') : '';
        if (cellType === 's') {
          const idx = Number.parseInt(rawVal, 10);
          cellText = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
        } else if (cellType === 'e') {
          cellText = '';
        } else {
          cellText = rawVal;
        }
      }

      rowCells[colIdx] = cellText;
    }

    rows.push(rowCells);
  }

  return rows;
}

function mapTableRowsToProcurement(rows: readonly (readonly string[])[]): ProcurementImportRow[] {
  let headerRowIdx = -1;
  const colMap = new Map<string, number>();

  for (let r = 0; r < Math.min(rows.length, 30); r += 1) {
    const row = rows[r] ?? [];
    const normalized = row.map((c) => collapseWhitespace(c).toLowerCase());
    const hasKode = normalized.some((c) => c === 'kode material' || c === 'kode_material');
    const hasDesc = normalized.some((c) => c === 'description' || c === 'deskripsi');
    if (hasKode && hasDesc) {
      headerRowIdx = r;
      normalized.forEach((h, idx) => {
        if (h) colMap.set(h, idx);
      });
      break;
    }
  }

  if (headerRowIdx < 0) {
    throw new Error('Baris header "Kode Material" + "Description" tidak ditemukan di sheet.');
  }

  const findCol = (...candidates: string[]): number => {
    for (const c of candidates) {
      const idx = colMap.get(c);
      if (idx !== undefined) return idx;
    }
    return -1;
  };

  const iKode = findCol('kode material', 'kode_material');
  const iBangunan = findCol('bangunan', 'gedung');
  const iDesc = findCol('description', 'deskripsi');
  const iSpec = findCol('spectech/ material', 'spectech/material', 'spectech', 'spesifikasi');
  const iQtyBom = findCol('qty/ set bom', 'qty/set bom', 'qty bom', 'qty_bom');
  const iUnit = findCol('unit', 'uom', 'satuan');
  const iRev = findCol('rev');
  const iQtyPr = findCol('qty ter-pr', 'qty pr', 'qty_pr');
  const iNomorPr = findCol('nomor pr', 'nomor_pr');
  const iTglPr = findCol('tanggal pr', 'tanggal_pr');
  const iTargetEta = findCol('target eta reka', 'target eta', 'target_eta');
  const iNomorPo = findCol('nomor po', 'nomor_po');
  const iStatusPo = findCol('status po', 'status_po');
  const iEtaPo = findCol('eta reka po', 'eta po', 'eta_po');
  const iStatusDatang = findCol('status kedatangan', 'status_kedatangan');
  const iTglDatang = findCol('tanggal kedatangan', 'tanggal_kedatangan');
  const iQtyDatang = findCol('qty kedatangan', 'qty_kedatangan');
  const iDeviasi = findCol('deviasi');

  const getCell = (row: readonly string[], idx: number, isDate = false): string => {
    if (idx < 0 || idx >= row.length) return '';
    const val = row[idx] ?? '';
    return isDate ? formatExcelDateIfSerial(val) : val;
  };

  const results: ProcurementImportRow[] = [];
  for (let r = headerRowIdx + 1; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    const candidate = {
      kodeMaterial: getCell(row, iKode),
      bangunan: getCell(row, iBangunan),
      description: getCell(row, iDesc),
      specTech: getCell(row, iSpec),
      qtyBom: getCell(row, iQtyBom),
      unit: getCell(row, iUnit),
      rev: getCell(row, iRev),
      qtyPr: getCell(row, iQtyPr),
      nomorPr: getCell(row, iNomorPr),
      tanggalPr: getCell(row, iTglPr, true),
      targetEta: getCell(row, iTargetEta, true),
      nomorPo: getCell(row, iNomorPo),
      statusPo: getCell(row, iStatusPo),
      etaPo: getCell(row, iEtaPo, true),
      statusKedatangan: getCell(row, iStatusDatang),
      tanggalKedatangan: getCell(row, iTglDatang, true),
      qtyKedatangan: getCell(row, iQtyDatang),
      deviasi: getCell(row, iDeviasi)
    };

    const parsed = procurementImportRowSchema.safeParse(candidate);
    if (parsed.success) {
      results.push(parsed.data);
    }
  }

  return results;
}

/**
 * Parses an OOXML `.xlsx` buffer (`List Percepatan Material ...` / `faq.xlsx`)
 * using pure Node `node:zlib` without external XLSX dependencies.
 */
export function parseFaqXlsxBuffer(buf: Buffer): ProcurementImportRow[] {
  const entries = readZipEntries(buf);
  const sstBuf = entries.get('xl/sharedstrings.xml');
  const sharedStrings = sstBuf ? parseSharedStrings(sstBuf.toString('utf8')) : [];
  const sheetXml = resolveFirstSheetEntry(entries).toString('utf8');
  const rows = parseWorksheetRows(sheetXml, sharedStrings);
  return mapTableRowsToProcurement(rows);
}

/**
 * Parses RFC-4180 CSV text exported from `faq.xlsx` / Google Sheets into procurement rows.
 */
export function parseFaqCsvText(csvText: string): ProcurementImportRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text.charAt(i + 1) === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return mapTableRowsToProcurement(rows);
}

export async function runImportFaqCli(argv = process.argv.slice(2)): Promise<void> {
  const targetFile = argv.find((a) => !a.startsWith('--') && a !== '--');
  if (!targetFile) {
    throw new Error('Gunakan: node dist/cli/importFaqXlsx.js <path-ke-faq.xlsx-atau-csv>');
  }

  const absFile = path.resolve(targetFile);
  if (!fs.existsSync(absFile)) {
    throw new Error(`File tidak ditemukan: ${absFile}`);
  }

  const sqlitePath = process.env.SQLITE_PATH?.trim() || './data/app.db';
  const items = absFile.toLowerCase().endsWith('.csv')
    ? parseFaqCsvText(fs.readFileSync(absFile, 'utf8'))
    : parseFaqXlsxBuffer(fs.readFileSync(absFile));

  if (items.length === 0) {
    throw new Error(`Tidak ada baris material pengadaan yang valid di ${absFile}`);
  }

  const db = openDatabase(sqlitePath);
  try {
    const imported = replaceProcurementItems(db, items);
    recordAuditEvent(db, {
      actor: 'cli',
      channel: 'cli',
      action: 'cli.import_faq_xlsx',
      target: path.basename(absFile),
      ok: true,
      detail: { imported }
    });
    console.log(
      `[import-faq-xlsx] Berhasil mengimpor ${imported} item pengadaan dari "${path.basename(absFile)}" ke ${sqlitePath}`
    );
  } finally {
    db.close();
  }
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]!) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  runImportFaqCli().catch((err) => {
    console.error('[import-faq-xlsx] Gagal:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
