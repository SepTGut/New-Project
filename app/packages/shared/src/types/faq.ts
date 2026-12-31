import { z } from 'zod';
import { collapseWhitespace } from '../validators/sanitize.js';

export interface FaqSopItem {
  id: number;
  question: string;
  answer: string;
  keywords: string;
  sortOrder: number;
  active: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface ProcurementItem {
  id: number;
  kodeMaterial: string;
  bangunan: string;
  description: string;
  specTech: string;
  qtyBom: number | null;
  unit: string;
  rev: string;
  qtyPr: number | null;
  nomorPr: string;
  tanggalPr: string;
  targetEta: string;
  nomorPo: string;
  statusPo: string;
  etaPo: string;
  statusKedatangan: string;
  tanggalKedatangan: string;
  qtyKedatangan: number | null;
  deviasi: number | null;
  importedAt: string;
}

export interface FaqSearchResult {
  query: string;
  sop: FaqSopItem[];
  procurement: ProcurementItem[];
  totalProcurement: number;
}

export const faqSopCreateSchema = z.object({
  question: z.string().trim().min(3, 'Pertanyaan minimal 3 karakter.').max(300),
  answer: z.string().trim().min(3, 'Jawaban minimal 3 karakter.').max(2000),
  keywords: z.string().trim().max(300).optional().default(''),
  sortOrder: z.number().int().min(0).max(9999).optional().default(100),
  active: z.boolean().optional().default(true)
});

export type FaqSopCreateInput = z.infer<typeof faqSopCreateSchema>;

export const faqSopUpdateSchema = z.object({
  question: z.string().trim().min(3).max(300).optional(),
  answer: z.string().trim().min(3).max(2000).optional(),
  keywords: z.string().trim().max(300).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  active: z.boolean().optional()
});

export type FaqSopUpdateInput = z.infer<typeof faqSopUpdateSchema>;

const nullableFiniteNumSchema = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((val): number | null => {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    const clean = val.trim().replace(/,/g, '');
    if (!clean || /^#[A-Z0-9/!]+$/i.test(clean)) return null;
    const num = Number(clean);
    return Number.isFinite(num) ? num : null;
  });

const cleanCellStr = (maxLen: number) =>
  z
    .union([z.string(), z.number(), z.null(), z.undefined()])
    .transform((val): string => {
      const s = collapseWhitespace(val);
      if (/^#(?:VALUE|REF|N\/A|NAME\?|DIV\/0|NUM|NULL)!?$/i.test(s)) return '';
      return s.length > maxLen ? s.slice(0, maxLen) : s;
    });

export const procurementImportRowSchema = z
  .object({
    kodeMaterial: cleanCellStr(160).default(''),
    bangunan: cleanCellStr(120).default(''),
    description: cleanCellStr(500).default(''),
    specTech: cleanCellStr(500).default(''),
    qtyBom: nullableFiniteNumSchema.default(null),
    unit: cleanCellStr(40).default(''),
    rev: cleanCellStr(20).default(''),
    qtyPr: nullableFiniteNumSchema.default(null),
    nomorPr: cleanCellStr(80).default(''),
    tanggalPr: cleanCellStr(60).default(''),
    targetEta: cleanCellStr(60).default(''),
    nomorPo: cleanCellStr(80).default(''),
    statusPo: cleanCellStr(60).default(''),
    etaPo: cleanCellStr(60).default(''),
    statusKedatangan: cleanCellStr(80).default(''),
    tanggalKedatangan: cleanCellStr(60).default(''),
    qtyKedatangan: nullableFiniteNumSchema.default(null),
    deviasi: nullableFiniteNumSchema.default(null)
  })
  .refine(
    (row) => row.kodeMaterial !== '' || row.description !== '' || row.specTech !== '',
    { message: 'Minimal salah satu dari kodeMaterial, description, atau specTech wajib terisi.' }
  );

export type ProcurementImportRow = z.infer<typeof procurementImportRowSchema>;

export const procurementImportBatchSchema = z.object({
  items: z
    .array(procurementImportRowSchema)
    .max(5000, 'Maksimal 5.000 baris pengadaan per impor.')
});

export type ProcurementImportBatchInput = z.infer<typeof procurementImportBatchSchema>;
