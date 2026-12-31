/**
 * ============================================================================
 * Config.gs — Central configuration for WPL v1.0.0 (sheet-native + wabot-ready).
 * ============================================================================
 *
 * SINGLE SOURCE OF TRUTH:
 *   All sheet names, geometry, palette colours, column maps, enums, modal sizes,
 *   and Script Property keys live here. No other .gs file may redeclare them.
 *
 * SHEET LAYOUT (Laporan — 17 visible columns A..Q):
 *   row 1-2   banner      merged A1:Q2          #1B3A4B
 *   row 3-4   FIND box    A3:C4 label           #B45F06
 *                         D3:E4 + F3:F4 spacer
 *                         G3:Q4 input           #FFF2CC
 *   row 5     group hdr   SISTEM / MASTER / MANUAL
 *   row 6     column hdr  17 columns            #351C75
 *   row 7+    data                              zebra #FFE6DD / #FFFFFF
 */

// ============================================================================
// SHEETS
// ============================================================================
var SH_LAPORAN = 'Laporan';
var SH_MASTER = 'Master';
var SH_OPERATOR = 'Operator';
var SH_CATATAN = 'Catatan';
var SH_PEKERJAAN = '_Pekerjaan';   // hidden: one row per work item (WI-xxxx)
var SH_AUDIT = '_Audit';           // hidden: photo hashes, input time, txn, source

// ============================================================================
// GEOMETRY
// ============================================================================
var HDR_ROW = 6;
var DATA_START = 7;
var DATA_ROWS = 200;
var NCOLS = 17;

var MASTER_HDR_ROW = 3;
var MASTER_DATA_START = 4;
var MCOLS = 8;

var OCOLS = 3;
var PCOLS = 11;
var ACOLS = 8;

// ============================================================================
// PALETTE (WPL Sheet Theme)
// ============================================================================
var PAL = Object.freeze({
  banner:     '#1B3A4B',
  findLabel:  '#B45F06',
  findInput:  '#FFF2CC',
  groupSys:   '#A4C2F4',
  groupMast:  '#9FC5E8',
  groupMan:   '#72FF56',
  header:     '#351C75',
  zebraA:     '#FFE6DD',
  zebraB:     '#FFFFFF',
  zebraC:     '#EEF7E3',
  note:       '#FFF2CC',
  hdrBorder:  '#000000',
  dataBorder: '#D1D5DB'
});

// ============================================================================
// COLUMNS — Laporan (17 visible columns)
// ============================================================================
var COL = Object.freeze({
  NO: 1,              // A  auto row number
  ID_LAPORAN: 2,      // B  global sequence (1, 2, 3...)
  TANGGAL: 3,         // C  work assigned date (yyyy-MM-dd)
  USER: 4,            // D  operator name
  ASTATUS: 5,         // E  optional worker verification/status icon
  LOKASI: 6,          // F  stable ID Titik from Master
  BANGUNAN: 7,        // G  Workshop / building name (denormalised from Master)
  JOB: 8,             // H  sub-job / discipline from Master
  PEKERJAAN: 9,       // I  work description
  TANGGAL_MULAI: 10,  // J  work start datetime
  TANGGAL_SELESAI: 11,// K  work end datetime
  PROGRES: 12,        // L  percentage 0-100
  STATUS_PERDAY: 13,  // M  Open | Closed
  KETERANGAN: 14,     // N  notes / obstacles / quantities
  JOB_STATUS: 15,     // O  InProgress | Selesai | Ditunda
  FOTO_MULAI: 16,     // P  clickable Drive URL
  FOTO_SELESAI: 17    // Q  clickable Drive URL
});

var HEADERS = [
  'No', 'IdLaporan', 'Tanggal', 'User',
  'Astatus(status account pekerja)*opsional',
  'Lokasi', 'Workshop', 'Job', 'Pekerjaan',
  'Tanggal Mulai', 'Tanggal Selesai', 'Progres',
  'Status(perday)', 'Keterangan', 'Job Status(overall)',
  'Foto Mulai', 'Foto Selesai'
];

var WIDTHS = [70, 110, 130, 130, 190, 145, 190, 120, 220, 165, 165, 90, 115, 280, 150, 150, 150];

// ============================================================================
// COLUMNS — Master (cached from external Master Data Google Sheet link)
// ============================================================================
var MCOL = Object.freeze({
  ID_TITIK: 1,       // A
  GEDUNG: 2,         // B
  SUB_PEKERJAAN: 3,  // C
  TITIK_LOKASI: 4,   // D
  LABEL: 5,          // E
  TARGET: 6,         // F  optional numeric target volume
  SATUAN: 7,         // G  optional unit (titik, meter, unit...)
  AKTIF: 8           // H  TRUE / FALSE
});

var MHEADERS = ['ID Titik', 'Gedung', 'Sub Pekerjaan', 'Titik Lokasi', 'Label', 'Target', 'Satuan', 'Aktif'];

// ============================================================================
// COLUMNS — Operator (optional registry to auto-mark Astatus ✅)
// ============================================================================
var OCOL = Object.freeze({
  NAMA: 1,
  ROLE: 2,
  AKTIF: 3
});

var OHEADERS = ['Nama', 'Role', 'Aktif'];

// ============================================================================
// COLUMNS — _Pekerjaan (work item registry, hidden)
// ============================================================================
var PCOL = Object.freeze({
  ID_PEKERJAAN: 1,
  LOKASI: 2,
  BANGUNAN: 3,
  JOB: 4,
  PEKERJAAN: 5,
  TANGGAL_ASSIGN: 6,
  STATUS: 7,
  PROGRES: 8,
  TOTAL_LAPORAN: 9,
  DIBUAT_AT: 10,
  DIBUAT_OLEH: 11
});

var PHEADERS = [
  'ID Pekerjaan', 'Lokasi', 'Bangunan', 'Job', 'Pekerjaan',
  'Tanggal Assign', 'Status', 'Progres', 'Total Laporan',
  'Dibuat At', 'Dibuat Oleh'
];

// ============================================================================
// COLUMNS — _Audit (hidden)
// ============================================================================
var ACOL = Object.freeze({
  ID_LAPORAN: 1,
  ID_PEKERJAAN: 2,
  INPUT_AT: 3,
  FOTO_MULAI_SHA: 4,
  FOTO_SELESAI_SHA: 5,
  VERIFIED: 6,
  TXN_ID: 7,
  SOURCE: 8
});

var AHEADERS = [
  'ID Laporan', 'ID Pekerjaan', 'Input At',
  'Foto Mulai SHA256', 'Foto Selesai SHA256', 'Verified', 'Txn ID', 'Source'
];

// ============================================================================
// VALID VALUES / DEFAULTS
// ============================================================================
var SUB_DEFAULT = ['Mekanikal', 'Elektrikal'];
var STATUS_PERDAY_VALID = ['Open', 'Closed'];
var JOB_STATUS_VALID = ['InProgress', 'Selesai', 'Ditunda'];
var ASTATUS_VALID = ['\u2705', '\u26a0\ufe0f', '\u274c', ''];

// ============================================================================
// DIALOG DIMENSIONS (2x Opname-style enlarged modals)
// ============================================================================
var DIALOG_REPORT_WIDTH = 2240;
var DIALOG_REPORT_HEIGHT = 1520;
var DIALOG_REKAP_WIDTH = 2200;
var DIALOG_REKAP_HEIGHT = 1440;
var DIALOG_MASTER_WIDTH = 1400;
var DIALOG_MASTER_HEIGHT = 1100;
var DIALOG_ABOUT_WIDTH = 1120;
var DIALOG_ABOUT_HEIGHT = 1200;

// ============================================================================
// TUNING & SCRIPT PROPERTY KEYS
// ============================================================================
var LOCK_TIMEOUT_MS = 20000;
var TXN_CACHE_PREFIX = 'wpl_txn_';
var TXN_CACHE_TTL_SEC = 21600;
var SEARCH_DEFAULT_LIMIT = 50;
var SEARCH_MAX_LIMIT = 200;

var PHOTO_MAX_BYTES = 500 * 1024;
var PHOTO_FOLDER_NAME = 'WPL-Foto-Laporan';

var PROP_PHOTO_FOLDER_ID = 'PHOTO_FOLDER_ID';
var PROP_MASTER_URL = 'MASTER_SHEET_URL';
var PROP_MASTER_TAB = 'MASTER_SHEET_TAB';
var PROP_MASTER_LAST_SYNC = 'MASTER_LAST_SYNC';
var PROP_MANUAL_EDIT = 'MANUAL_EDIT_ENABLED';
var PROP_RECENT_OPERATORS = 'RECENT_OPERATORS';
var PROP_WEBHOOK_SECRET = 'WEBHOOK_HMAC_SECRET';

// ============================================================================
// SCRIPT PROPERTY HELPERS
// ============================================================================

/**
 * Reads a Script Property with a fallback when absent or unreadable.
 * @param {string} key
 * @param {string=} fallback
 * @return {string}
 */
function getScriptProp_(key, fallback) {
  try {
    var v = PropertiesService.getScriptProperties().getProperty(key);
    return v === null || v === undefined ? (fallback !== undefined ? fallback : '') : v;
  } catch (err) {
    return fallback !== undefined ? fallback : '';
  }
}

/**
 * Persists a Script Property.
 * @param {string} key
 * @param {*} value
 */
function setScriptProp_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
}
