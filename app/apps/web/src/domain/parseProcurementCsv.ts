import {
  ProcurementImportRow,
  collapseWhitespace,
  procurementImportRowSchema
} from '@app/shared/browser';

function parseRfc4180Csv(csvText: string): string[][] {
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
  return rows;
}

/**
 * Parses CSV exported from `faq.xlsx` / Google Sheets procurement tracker.
 * Automatically locates the header row containing `Kode Material` & `Description`.
 */
export function parseProcurementCsv(csvText: string): ProcurementImportRow[] {
  const rows = parseRfc4180Csv(csvText);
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
    throw new Error('Header CSV tidak ditemukan (wajib memuat kolom "Kode Material" dan "Description").');
  }

  const findCol = (...names: string[]): number => {
    for (const n of names) {
      const idx = colMap.get(n);
      if (idx !== undefined) return idx;
    }
    return -1;
  };

  const iKode = findCol('kode material', 'kode_material');
  const iBangunan = findCol('bangunan', 'gedung');
  const iDesc = findCol('description', 'deskripsi');
  const iSpec = findCol('spectech/ material', 'spectech/material', 'spectech / material', 'spectech');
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

  const cell = (row: readonly string[], idx: number): string =>
    idx >= 0 && idx < row.length ? row[idx] ?? '' : '';

  const parsedRows: ProcurementImportRow[] = [];
  for (let r = headerRowIdx + 1; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    const parsed = procurementImportRowSchema.safeParse({
      kodeMaterial: cell(row, iKode),
      bangunan: cell(row, iBangunan),
      description: cell(row, iDesc),
      specTech: cell(row, iSpec),
      qtyBom: cell(row, iQtyBom),
      unit: cell(row, iUnit),
      rev: cell(row, iRev),
      qtyPr: cell(row, iQtyPr),
      nomorPr: cell(row, iNomorPr),
      tanggalPr: cell(row, iTglPr),
      targetEta: cell(row, iTargetEta),
      nomorPo: cell(row, iNomorPo),
      statusPo: cell(row, iStatusPo),
      etaPo: cell(row, iEtaPo),
      statusKedatangan: cell(row, iStatusDatang),
      tanggalKedatangan: cell(row, iTglDatang),
      qtyKedatangan: cell(row, iQtyDatang),
      deviasi: cell(row, iDeviasi)
    });
    if (parsed.success) {
      parsedRows.push(parsed.data);
    }
  }

  return parsedRows;
}
