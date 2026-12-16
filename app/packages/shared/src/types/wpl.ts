import { z } from 'zod';
import { GasAboutInfo, mutationSourceSchema, TXN_ID_PATTERN } from './common.js';

export const WPL_STATUS_PERDAY = ['Open', 'Closed'] as const;
export type WplStatusPerday = (typeof WPL_STATUS_PERDAY)[number];
export const wplStatusPerdaySchema = z.enum(WPL_STATUS_PERDAY);

export const WPL_JOB_STATUSES = ['InProgress', 'Selesai', 'Ditunda'] as const;
export type WplJobStatus = (typeof WPL_JOB_STATUSES)[number];
export const wplJobStatusSchema = z.enum(WPL_JOB_STATUSES);

export const WPL_ASTATUS_VALUES = ['', '✅', '⚠️', '❌'] as const;
export type WplAstatus = (typeof WPL_ASTATUS_VALUES)[number];
export const wplAstatusSchema = z.enum(WPL_ASTATUS_VALUES);

export interface WplMasterPoint {
  id: string;
  gedung: string;
  sub: string;
  titik: string;
  label: string;
  target: number | null;
  satuan: string;
  aktif: boolean;
}

export interface WplMasterStats {
  total: number;
  active: number;
  buildings: number;
  subJobs: string[];
}

export interface WplMasterConfig {
  url: string;
  id: string;
  tabName: string;
  lastSync: string;
  total?: number | undefined;
  active?: number | undefined;
  buildings?: number | undefined;
  subJobs?: string[] | undefined;
}

export interface WplOperator {
  nama: string;
  role: string;
  aktif: boolean;
}

export interface WplWorkItem {
  idPekerjaan: string;
  lokasi: string;
  bangunan: string;
  job: string;
  pekerjaan: string;
  tanggalAssign: string;
  status: WplJobStatus | string;
  progres: number | null;
  totalLaporan: number;
  dibuatAt: string;
  dibuatOleh: string;
}

export interface WplReportRow {
  rowIndex?: number | undefined;
  no: number | string;
  idLaporan: number | string;
  tanggal: string;
  user: string;
  astatus: string;
  lokasi: string;
  bangunan: string;
  job: string;
  pekerjaan: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  progres: number | null;
  statusPerday: WplStatusPerday | string;
  keterangan: string;
  jobStatus: WplJobStatus | string;
  fotoMulai: string;
  fotoSelesai: string;
  idPekerjaan?: string | undefined;
  fotoMulaiSha?: string | undefined;
  fotoSelesaiSha?: string | undefined;
  source?: string | undefined;
  inputAt?: string | undefined;
}

export interface WplBuildingRekap {
  gedung: string;
  totalTitik: number;
  titikDilaporkan: number;
  laporan: number;
  rataRataProgres: number | null;
  latestProgresAvg: number | null;
}

export interface WplVolumeCalcResult {
  percent: number;
  done: number;
  target: number;
  rawRatio: string;
  clamped: boolean;
}

export const wplReportInputSchema = z.object({
  txnId: z
    .string()
    .trim()
    .regex(TXN_ID_PATTERN, 'txnId wajib 8..64 karakter [A-Za-z0-9_-].'),
  idPekerjaan: z.string().trim().optional(),
  user: z.string().trim().min(1, 'Nama pelapor / teknisi wajib diisi.').max(80),
  astatus: wplAstatusSchema.optional(),
  lokasi: z.string().trim().min(1, 'ID titik lokasi wajib dipilih.'),
  pekerjaan: z.string().trim().max(300).optional(),
  tanggalMulai: z.string().trim().min(1, 'Tanggal dan jam mulai kerja wajib diisi.'),
  tanggalSelesai: z.string().trim().optional(),
  progres: z.number().finite().min(0, 'Progres minimal 0.').max(100, 'Progres maksimal 100.'),
  statusPerday: wplStatusPerdaySchema,
  keterangan: z.string().trim().max(1000).optional(),
  jobStatus: wplJobStatusSchema,
  fotoMulai: z.string().max(1_500_000, 'Ukuran foto mulai melebihi batas maksimum.').optional(),
  fotoSelesai: z.string().max(1_500_000, 'Ukuran foto selesai melebihi batas maksimum.').optional(),
  source: mutationSourceSchema
});

export type WplReportInput = z.infer<typeof wplReportInputSchema>;

export interface WplMasterFilter {
  gedung?: string | undefined;
  sub?: string | undefined;
  query?: string | undefined;
}

export interface WplMasterSyncInput {
  urlOrId: string;
  tabName?: string | undefined;
}

export interface WplHealthData {
  healthy: boolean;
  masterStats: WplMasterStats;
  masterConfig: WplMasterConfig;
  photoFolderOk: boolean;
  about: GasAboutInfo;
}

export interface WplBootstrapData {
  gedung: string[];
  subPekerjaan: string[];
  statusPerday: string[];
  jobStatus: string[];
  astatus: string[];
  photoMaxBytes: number;
  timezone: string;
  today: string;
  nowLocal: string;
  recentOperators: string[];
  registeredOperators: string[];
  activeUserHint: string;
  masterStats: WplMasterStats;
  masterConfig: WplMasterConfig;
  about: GasAboutInfo;
}

export interface WplReportSubmitResult {
  idLaporan: number | string;
  idPekerjaan: string;
  row: number;
  no: number;
  tanggal: string;
  user: string;
  astatus: string;
  progres: number;
  fotoMulaiTersimpan: boolean;
  fotoSelesaiTersimpan: boolean;
  fotoMulaiUrl: string;
  fotoSelesaiUrl: string;
  fotoMulaiSha: string;
  fotoSelesaiSha: string;
  totalLaporan: number;
  warnings: string[];
}

export interface WplJobDetailData {
  pekerjaan: WplWorkItem;
  laporan: WplReportRow[];
}

export interface WplMasterSyncResult {
  total: number;
  active: number;
  autoGenerated: number;
  buildings: string[];
  subJobs: string[];
  url: string;
  tabName: string;
  lastSync: string;
}
