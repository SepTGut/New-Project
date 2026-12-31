import { z } from 'zod';
import { GasAboutInfo, TXN_ID_PATTERN } from './common.js';

export const OPNAME_STATUSES = ['good', 'low', 'empty', 'bad'] as const;
export type OpnameStatus = (typeof OPNAME_STATUSES)[number];

export interface OpnameItem {
  rowIndex?: number | null | undefined;
  no: number | string;
  id: string;
  key: string;
  lokasi: string;
  kodeMaterial: string;
  spesification: string;
  status: OpnameStatus;
  statusLabel: string;
  qty: number;
  uom: string;
  description: string;
  latestUpdate: string;
  by: string;
  foto: string;
}

export interface OpnameLogEntry {
  rowIndex: number;
  no: number | string;
  id: string;
  lokasi: string;
  kodeMaterial: string;
  spesification: string;
  status: string;
  qty: number | null;
  uom: string;
  change: string;
  changeUpdate: string;
  by: string;
  foto: string;
}

function hasItemIdentifier(data: {
  id?: string | undefined;
  key?: string | undefined;
  no?: number | string | undefined;
}): boolean {
  if (typeof data.id === 'string' && data.id.trim().length > 0) return true;
  if (typeof data.key === 'string' && data.key.trim().length > 0) return true;
  if (typeof data.no === 'number' && Number.isFinite(data.no)) return true;
  if (typeof data.no === 'string' && data.no.trim().length > 0) return true;
  return false;
}

export const opnameMovementInputSchema = z
  .object({
    id: z.string().trim().optional(),
    key: z.string().trim().optional(),
    no: z.union([z.number().int().positive(), z.string().trim().min(1)]).optional(),
    qty: z.string().trim().min(1, 'Input qty wajib diisi (+N, -N, atau angka fisik).'),
    by: z.string().trim().min(1, 'Nama penginput (by) wajib diisi.').max(80),
    txnId: z
      .string()
      .trim()
      .regex(TXN_ID_PATTERN, 'txnId wajib 8..64 karakter [A-Za-z0-9_-].'),
    photo: z.string().max(1_500_000, 'Ukuran foto melebihi batas maksimum.').optional(),
    photoMime: z.string().trim().optional(),
    note: z.string().trim().max(400).optional()
  })
  .refine(hasItemIdentifier, {
    message: 'Minimal satu identitas item (id, key, atau no) wajib diisi.',
    path: ['id']
  });

export type OpnameMovementInput = z.infer<typeof opnameMovementInputSchema>;

export const opnameCreateItemInputSchema = z.object({
  lokasi: z.string().trim().min(1, 'Lokasi (rak) wajib diisi.').max(120),
  spesification: z.string().trim().min(1, 'Nama / Spesification barang wajib diisi.').max(300),
  kodeMaterial: z.string().trim().max(120).optional(),
  qty: z.number().finite().min(0, 'Qty awal tidak boleh negatif.'),
  uom: z.string().trim().max(30).optional(),
  description: z.string().trim().max(1000).optional(),
  by: z.string().trim().min(1, 'Nama penginput (by) wajib diisi.').max(80),
  txnId: z
    .string()
    .trim()
    .regex(TXN_ID_PATTERN, 'txnId wajib 8..64 karakter [A-Za-z0-9_-].'),
  photo: z.string().max(1_500_000, 'Ukuran foto melebihi batas maksimum.').optional(),
  photoMime: z.string().trim().optional()
});

export type OpnameCreateItemInput = z.infer<typeof opnameCreateItemInputSchema>;

export const opnameSetBadInputSchema = z
  .object({
    id: z.string().trim().optional(),
    key: z.string().trim().optional(),
    no: z.union([z.number().int().positive(), z.string().trim().min(1)]).optional(),
    by: z.string().trim().min(1, 'Nama penginput (by) wajib diisi.').max(80),
    bad: z.boolean(),
    txnId: z
      .string()
      .trim()
      .regex(TXN_ID_PATTERN, 'txnId wajib 8..64 karakter [A-Za-z0-9_-].')
      .optional()
  })
  .refine(hasItemIdentifier, {
    message: 'Minimal satu identitas item (id, key, atau no) wajib diisi.',
    path: ['id']
  });

export type OpnameSetBadInput = z.infer<typeof opnameSetBadInputSchema>;

export interface OpnameHealthData {
  healthy: boolean;
  schemaOk: boolean;
  totalItems: number;
  sortMode: string;
  photoFolderOk: boolean;
  about: GasAboutInfo;
}

export interface OpnameListData {
  total: number;
  items: OpnameItem[];
  sortMode: string;
}

export interface OpnameGetData {
  item: OpnameItem;
}

export interface OpnameSearchData {
  query: string;
  total: number;
  count: number;
  items: OpnameItem[];
}

export interface OpnameLogsData {
  total: number;
  entries: OpnameLogEntry[];
}

export interface OpnameApplyResult {
  item: OpnameItem;
  beforeQty: number;
  afterQty: number;
  delta: number;
  clamped: boolean;
  changeLabel: string;
  photoWarning: string | null;
  txnId: string;
  warning?: string | undefined;
}

export interface OpnameAddResult {
  item: OpnameItem;
  placedAtRow: number | null;
  photoWarning: string | null;
  txnId: string;
}

export interface OpnameSetBadResult {
  changed: boolean;
  item: OpnameItem;
  message: string;
}

export interface OpnameRememberOperatorResult {
  recentOperators: string[];
}

export interface OpnameSortResult {
  mode: string;
  count: number;
  message: string;
}

export interface OpnameRefreshStatusResult {
  total: number;
  changed: number;
  message: string;
}
