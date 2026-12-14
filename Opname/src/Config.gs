/**
 * ============================================================================
 * CONFIG.gs — Central configuration for the Opname sheet-native stock system
 * ============================================================================
 *
 * Everything tunable lives here. Nothing in this file touches the spreadsheet,
 * so it is safe to edit and re-push at any time.
 *
 * DESIGN NOTE — why the script is bound:
 * This Apps Script project is container-bound to the "OpName" spreadsheet
 * (verified via the Script API: projects.get returned parentId = the sheet id).
 * Because of that we use getActiveSpreadsheet() and NEVER openById()/openByUrl().
 * Opening another file by id forces Google's OAuth static analyzer to demand the
 * broad "spreadsheets" scope, which silently breaks bound-script authorisation.
 *
 * DESIGN NOTE — why there is no SPREADSHEET_ID property:
 * A bound script already knows its spreadsheet. Adding an id would be a second
 * source of truth that can drift.
 */

// ============================================================================
// ABOUT / SIGNATURE
// ============================================================================
// ABOUT_CONFIG lives in About.gs (with digital seal + Script Properties overrides).

// ============================================================================
// SHEETS
// ============================================================================
var SHEET_MAIN = 'Main-Interface';
var SHEET_LOG = 'Log-Interface';

/**
 * Layout of both sheets. Both tabs share the same geometry:
 *   row 1-2 : title banner   (merged A1:L2)   -> NEVER written
 *   row 3-4 : FIND box       (merged A3:C4 label, D3:E4 input, F3:F4 button)
 *   row 5   : header row
 *   row 6+  : data
 *
 * Verified against the live workbook (xlsx export + sheet XML):
 *   <pane ySplit="5" topLeftCell="A6"/>  -> 5 frozen rows
 *   dims A1:L1000, 12 columns
 */
var HEADER_ROW = 5;
var DATA_START_ROW = 6;
var TOTAL_COLS = 12; // A..L

// The "FIND :" input cell on both tabs is the merged block D3:E4.
// (It moved from C3:D4 when column B "Id" was inserted.)
// opnameFind() reads the top-left cell of that merge.
var FIND_INPUT_A1 = 'D3';
var FIND_LABEL_A1 = 'A3';

// ============================================================================
// COLUMN MAPS (1-indexed, matching the physical sheet)
// ============================================================================
var COL_MAIN = Object.freeze({
  NO: 1,            // A
  ID: 2,            // B  -> 5-digit item id, the PRIMARY KEY
  LOKASI: 3,        // C
  KODE_MATERIAL: 4, // D
  SPESIFICATION: 5, // E
  STATUS: 6,        // F
  QTY: 7,           // G
  UOM: 8,           // H
  DESCRIPTION: 9,   // I
  LATEST_UPDATE: 10,// J
  BY: 11,           // K
  FOTO: 12          // L
});

var COL_LOG = Object.freeze({
  NO: 1,            // A
  ID: 2,            // B  -> copies the item's id, so one item's history is traceable
  LOKASI: 3,        // C
  KODE_MATERIAL: 4, // D
  SPESIFICATION: 5, // E
  STATUS: 6,        // F
  QTY: 7,           // G  -> resulting qty after the change
  UOM: 8,           // H
  CHANGE: 9,        // I  -> "Add +3" / "Remove -2" / "Change set 50"
  CHANGE_UPDATE: 10,// J  -> timestamp
  BY: 11,           // K
  FOTO: 12          // L
});

// Expected header labels, used by opnameSetup() to VALIDATE row 5.
// Compared case-insensitively with collapsed whitespace, so "Kode Material"
// and "kode  material" both pass.
var EXPECTED_HEADERS_MAIN = [
  'No', 'Id', 'Lokasi', 'Kode Material', 'Spesification', 'Status',
  'Qty', 'UoM', 'Description', 'Latest Update', 'By', 'Foto'
];

var EXPECTED_HEADERS_LOG = [
  'No', 'Id', 'Lokasi', 'Kode Material', 'Spesification', 'Status',
  'Qty', 'UoM', 'Add/Remove/Change', 'Change Update', 'By', 'Foto'
];

// ============================================================================
// BUSINESS RULES
// ============================================================================

// Status thresholds. "low" means strictly below this number.
var LOW_THRESHOLD = 10;

var STATUS_GOOD = 'good';
var STATUS_LOW = 'low';
var STATUS_EMPTY = 'empty';
var STATUS_BAD = 'bad'; // manual flag only — never derived from qty

var STATUS_VALUES = [STATUS_GOOD, STATUS_LOW, STATUS_EMPTY, STATUS_BAD];

// Placeholder written into "Kode Material" when the operator leaves it blank.
// 63 of the 64 real items in OLD/data have no material code, so this is the
// common case, not the exception.
var KODE_MATERIAL_BLANK = '-';

// ============================================================================
// ITEM ID (column B) — the PRIMARY KEY
// ============================================================================
// Five digits, zero-padded, stored as TEXT so leading zeros survive and the
// column sorts correctly ("00042", never 42).
//
// ID_MIN..ID_MAX give exactly 10^5 = 100,000 possible ids.
//
// WHY ID REPLACES THE OLD TRIPLE AS THE KEY:
// Lokasi + Kode Material + Spesification was the previous identity, chosen
// because 63 of 64 real items carry "-" as their material code. But that triple
// cannot distinguish two genuinely separate items sitting on the same shelf with
// the same name — a real situation (two boxes of the same connector). A dedicated
// id makes every row uniquely addressable and lets an item be renamed or moved
// without losing its history.
var ID_DIGITS = 5;
var ID_MIN = 0;
var ID_MAX = 99999;         // 10^5 - 1
var ID_PAD_CHAR = '0';

// When every id is taken. Effectively unreachable in practice, but the failure
// must be explicit rather than silently reusing an id.
var ID_EXHAUSTED_MESSAGE =
  'Rentang Id sudah habis (00000–99999). Tidak bisa membuat item baru.';

// Script Property holding the highest id ever handed out. Using a monotonic
// counter rather than "max id in sheet + 1" means deleting the newest item does
// NOT cause its id to be reissued to a different item later — ids are never
// recycled, so an old Log row can never point at a different physical item.
var PROP_ID_COUNTER = 'OPN_ID_COUNTER';

// Fallback unit of measurement.
var DEFAULT_UOM = 'Pcs';

// How Main-Interface is ordered after an insert or opnameSortMain().
//   'SPEC'      -> A-Z by Spesification, tie-break Lokasi   (default)
//   'INSERTION' -> keep the order items were registered
// Stored in Script Properties so you can flip it without editing code.
var SORT_MODE_SPEC = 'SPEC';
var SORT_MODE_INSERTION = 'INSERTION';
var SORT_MODE_DEFAULT = SORT_MODE_SPEC;

// Movement verbs used in Log column H.
var VERB_ADD = 'Add';
var VERB_REMOVE = 'Remove';
var VERB_CHANGE = 'Change';

// ============================================================================
// OPERATIONAL LIMITS
// ============================================================================
var LOCK_TIMEOUT_MS = 20000;      // LockService.tryLock budget
var TXN_CACHE_TTL_SECONDS = 21600; // 6 h — idempotency window
var TXN_CACHE_PREFIX = 'OPN_TXN_';
var RECENT_OPERATORS_KEY = 'OPN_RECENT_OPERATORS';
var RECENT_OPERATORS_MAX = 12;
var RECENT_OPERATORS_TTL = 21600; // 6 h

// Photo pipeline.
var PHOTO_FOLDER_NAME = 'Opname Foto';
var PHOTO_MAX_BASE64_BYTES = 7000000; // ~5 MB decoded
var PHOTO_ALLOWED_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

// Search.
var SEARCH_DEFAULT_LIMIT = 30;
var SEARCH_MAX_LIMIT = 200;

// Modal dialog dimensions (2x original sizes; Sheets clamps to viewport if smaller).
var DIALOG_MAIN_WIDTH = 2240;
var DIALOG_MAIN_HEIGHT = 1520;
var DIALOG_LOG_WIDTH = 2200;
var DIALOG_LOG_HEIGHT = 1440;
var DIALOG_ABOUT_WIDTH = 1120;
var DIALOG_ABOUT_HEIGHT = 1200;

// ============================================================================
// MANUAL TYPING (onEdit)
// ============================================================================
// Operators may type items straight into Main-Interface. These settings govern
// how the onEdit handler reacts.

// Master switch. Set to false via Script Property MANUAL_EDIT_ENABLED to make
// the sheets fully passive (dialog-only data entry).
var PROP_MANUAL_EDIT = 'MANUAL_EDIT_ENABLED';

// When true, editing the Qty cell of an existing item is treated as a stock
// movement and gets logged. When false, manual qty edits are silently accepted
// with no Log row (use opnameRefreshStatus to resync derived columns).
var PROP_LOG_MANUAL_QTY = 'LOG_MANUAL_QTY_EDITS';

// Debounce window for the "finish the row" pass. Typing a row takes several
// edits; re-sorting after each keystroke would move the row out from under the
// cursor. Instead each edit only stamps a pending marker, and the tidy-up
// (renumber, sort, recompute status) happens on the first edit after
// MANUAL_SETTLE_MS of quiet, or when the user changes rows.
var MANUAL_SETTLE_MS = 2500;

// Document Property holding {row, at} for the row currently being typed.
var PROP_PENDING_ROW = 'OPN_PENDING_ROW';

// Document Property holding the identity keys of rows that were typed into the
// sheet but whose creation has not been written to the Log yet.
//
// WHY THIS EXISTS: "is this row new?" used to be inferred from Latest Update
// being blank. That worked only while Latest Update was stamped late. Now that
// No and Latest Update fill in immediately (so the operator sees them appear as
// they type), the blank-marker trick is gone and the question needs an explicit
// answer. This set provides it, and it is also what stops a new row's Qty
// keystroke from being logged as a "manual change to an existing item".
var PROP_PENDING_KEYS = 'OPN_PENDING_KEYS';

// Safety cap so a pathological session cannot grow the pending-key set forever.
var PENDING_KEYS_MAX = 200;

// ============================================================================
// SCRIPT PROPERTY KEYS
// ============================================================================
var PROP_PHOTO_FOLDER_ID = 'PHOTO_FOLDER_ID';
var PROP_SORT_MODE = 'MAIN_SORT_MODE';
var PROP_LAST_SETUP_AT = 'LAST_SETUP_AT';
var PROP_WEBHOOK_SECRET = 'WEBHOOK_HMAC_SECRET';

// ============================================================================
// PROPERTY HELPERS
// ============================================================================

/**
 * Reads a Script Property with a fallback.
 *
 * @param {string} key
 * @param {string=} fallback
 * @return {string}
 */
function getScriptProp_(key, fallback) {
  try {
    var value = PropertiesService.getScriptProperties().getProperty(key);
    if (value !== null && value !== undefined && String(value).trim() !== '') {
      return String(value);
    }
  } catch (err) {
    // Property store unavailable (rare, e.g. restricted trigger context).
  }
  return fallback === undefined ? '' : fallback;
}

/**
 * Writes a Script Property.
 *
 * @param {string} key
 * @param {*} value
 */
function setScriptProp_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
}

/**
 * Reads a Document Property (scoped to THIS spreadsheet, per user).
 * Used for the "recent operator names" memory.
 *
 * @param {string} key
 * @param {string=} fallback
 * @return {string}
 */
function getDocProp_(key, fallback) {
  try {
    var value = PropertiesService.getDocumentProperties().getProperty(key);
    if (value !== null && value !== undefined) {
      return String(value);
    }
  } catch (err) {
    // ignore
  }
  return fallback === undefined ? '' : fallback;
}

/**
 * Writes a Document Property.
 *
 * @param {string} key
 * @param {*} value
 */
function setDocProp_(key, value) {
  try {
    PropertiesService.getDocumentProperties().setProperty(key, String(value));
  } catch (err) {
    // Non-fatal: remembering names is a convenience only.
  }
}

/**
 * Returns the active sort mode, validated against the known values.
 *
 * @return {string} SORT_MODE_SPEC or SORT_MODE_INSERTION
 */
function getSortMode_() {
  var raw = getScriptProp_(PROP_SORT_MODE, SORT_MODE_DEFAULT).toUpperCase();
  if (raw === SORT_MODE_INSERTION) return SORT_MODE_INSERTION;
  return SORT_MODE_SPEC;
}

/**
 * Persists the active sort mode.
 *
 * @param {string} mode
 * @return {string} the stored mode
 */
function setSortMode_(mode) {
  var normalised = String(mode || '').trim().toUpperCase();
  if (normalised !== SORT_MODE_SPEC && normalised !== SORT_MODE_INSERTION) {
    throw new Error('Mode urutan tidak dikenal: ' + mode +
      '. Gunakan "' + SORT_MODE_SPEC + '" atau "' + SORT_MODE_INSERTION + '".');
  }
  setScriptProp_(PROP_SORT_MODE, normalised);
  return normalised;
}

/**
 * Whether the onEdit handler should react to manual typing.
 * Defaults to TRUE — typing into the sheet should just work.
 *
 * @return {boolean}
 */
function isManualEditEnabled_() {
  return getScriptProp_(PROP_MANUAL_EDIT, 'true').toLowerCase() !== 'false';
}

/**
 * Whether a manual Qty edit on an existing item should produce a Log row.
 * Defaults to TRUE, because a manual qty change IS a stock movement and
 * silently unlogged movements are exactly what an audit trail exists to prevent.
 *
 * @return {boolean}
 */
function shouldLogManualQty_() {
  return getScriptProp_(PROP_LOG_MANUAL_QTY, 'true').toLowerCase() !== 'false';
}
