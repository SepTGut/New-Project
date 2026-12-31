/**
 * ============================================================================
 * SCHEMA.gs — Sheet resolution, header validation, and data-range discovery.
 * ============================================================================
 *
 * This module is the ONLY place that knows how to find a sheet and how to turn
 * its rows into objects. Everything else asks it.
 *
 * HARD RULE: rows 1-4 are the visual banner and the FIND box on both tabs.
 * Nothing in this project writes above DATA_START_ROW (6). opnameSetup() may
 * repair row 5 (headers) only when explicitly asked to.
 */

// ============================================================================
// SHEET RESOLUTION
// ============================================================================

/**
 * Returns the bound spreadsheet.
 *
 * WHY getActiveSpreadsheet AND NOT openById:
 * This script is container-bound (Script API projects.get -> parentId is the
 * spreadsheet id). openById would trigger Google's OAuth static analyzer to
 * require the broad "spreadsheets" scope and can break authorisation.
 *
 * @return {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function getBook_() {
  var book = null;
  try {
    book = SpreadsheetApp.getActiveSpreadsheet();
  } catch (err) {
    book = null;
  }
  if (!book) {
    throwCoded_('NO_SPREADSHEET',
      'Spreadsheet tidak dapat diakses. Jalankan fungsi ini dari Google Sheets ' +
      '(menu ⚡ Opname), bukan dari Apps Script Editor standalone.');
  }
  return book;
}

/**
 * Fetches a sheet by name, with an actionable error when it is missing.
 * Never creates a sheet as a side effect — a silent extra tab is worse than a
 * clear failure.
 *
 * @param {string} name
 * @return {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getSheetOrThrow_(name) {
  var book = getBook_();
  var sheet = book.getSheetByName(name);
  if (!sheet) {
    var available = book.getSheets().map(function (s) { return '"' + s.getName() + '"'; }).join(', ');
    throwCoded_('SHEET_NOT_FOUND',
      'Sheet "' + name + '" tidak ditemukan. Sheet yang ada: ' + (available || '(kosong)') + '.');
  }
  return sheet;
}

/**
 * @return {GoogleAppsScript.Spreadsheet.Sheet} the Main-Interface sheet
 */
function getMainSheet_() {
  return getSheetOrThrow_(SHEET_MAIN);
}

/**
 * @return {GoogleAppsScript.Spreadsheet.Sheet} the Log-Interface sheet
 */
function getLogSheet_() {
  return getSheetOrThrow_(SHEET_LOG);
}

// ============================================================================
// HEADER VALIDATION
// ============================================================================

/**
 * Reads the actual header row (row 5) of a sheet.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {Array<string>} length TOTAL_COLS
 */
function readHeaderRow_(sheet) {
  var values = sheet.getRange(HEADER_ROW, 1, 1, TOTAL_COLS).getValues()[0];
  var out = [];
  for (var i = 0; i < TOTAL_COLS; i++) {
    out.push(collapseWhitespace_(values[i]));
  }
  return out;
}

/**
 * Compares actual headers against the expected list.
 *
 * @param {Array<string>} actual
 * @param {Array<string>} expected
 * @return {{ok: boolean, mismatches: Array<{col: number, letter: string, expected: string, actual: string}>}}
 */
function compareHeaders_(actual, expected) {
  var mismatches = [];
  for (var i = 0; i < expected.length; i++) {
    var got = normalizeKeyPart_(actual[i]);
    var want = normalizeKeyPart_(expected[i]);
    if (got !== want) {
      mismatches.push({
        col: i + 1,
        letter: columnLetter_(i + 1),
        expected: expected[i],
        actual: actual[i]
      });
    }
  }
  return { ok: mismatches.length === 0, mismatches: mismatches };
}

/**
 * Validates BOTH sheets and returns a full report. Read-only.
 *
 * @return {{ok: boolean, main: Object, log: Object}}
 */
function inspectSchema_() {
  var mainReport = { sheet: SHEET_MAIN, ok: false, headers: [], mismatches: [], rows: 0 };
  var logReport = { sheet: SHEET_LOG, ok: false, headers: [], mismatches: [], rows: 0 };

  var main = getMainSheet_();
  mainReport.headers = readHeaderRow_(main);
  mainReport.mismatches = compareHeaders_(mainReport.headers, EXPECTED_HEADERS_MAIN).mismatches;
  mainReport.ok = mainReport.mismatches.length === 0;
  mainReport.rows = Math.max(0, main.getLastRow() - DATA_START_ROW + 1);

  var log = getLogSheet_();
  logReport.headers = readHeaderRow_(log);
  logReport.mismatches = compareHeaders_(logReport.headers, EXPECTED_HEADERS_LOG).mismatches;
  logReport.ok = logReport.mismatches.length === 0;
  logReport.rows = Math.max(0, log.getLastRow() - DATA_START_ROW + 1);

  return {
    ok: mainReport.ok && logReport.ok,
    main: mainReport,
    log: logReport
  };
}

/**
 * Rewrites row 5 of a sheet from the expected header list.
 * Only ever called from opnameSetup(true) — never as an automatic side effect.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {Array<string>} expected
 */
function repairHeaderRow_(sheet, expected) {
  var range = sheet.getRange(HEADER_ROW, 1, 1, TOTAL_COLS);
  range.setValues([expected]);
}

// ============================================================================
// DATA READING
// ============================================================================

/**
 * Reads the full data block of a sheet as a 2D array of raw values, with
 * trailing formatted-but-empty rows trimmed off.
 *
 * ONE spreadsheet read. The trim happens in memory, not with a second getRange
 * call, because the workbook is pre-formatted to row 1000 and reading the block
 * twice would double the cost of every operation.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {Array<Array<*>>} rows starting at DATA_START_ROW, width TOTAL_COLS
 */
function readDataBlock_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < DATA_START_ROW) return [];

  var numRows = lastRow - DATA_START_ROW + 1;
  var block = sheet.getRange(DATA_START_ROW, 1, numRows, TOTAL_COLS).getValues();

  // Trim trailing all-blank rows.
  var end = block.length;
  while (end > 0) {
    var row = block[end - 1];
    var blank = true;
    for (var c = 0; c < TOTAL_COLS; c++) {
      if (collapseWhitespace_(row[c]) !== '') { blank = false; break; }
    }
    if (!blank) break;
    end--;
  }

  return end === block.length ? block : block.slice(0, end);
}

/**
 * Finds the last row that actually holds content.
 *
 * Used by the Log appender, which needs an absolute row number rather than a
 * sliced array. Reads only the extent it needs.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {number} absolute 1-based row number, or HEADER_ROW when empty
 */
function findLastContentRow_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow <= HEADER_ROW) return HEADER_ROW;

  var numRows = lastRow - HEADER_ROW;
  var block = sheet.getRange(HEADER_ROW + 1, 1, numRows, TOTAL_COLS).getValues();

  for (var r = block.length - 1; r >= 0; r--) {
    for (var c = 0; c < TOTAL_COLS; c++) {
      if (collapseWhitespace_(block[r][c]) !== '') {
        return HEADER_ROW + 1 + r;
      }
    }
  }
  return HEADER_ROW;
}

/**
 * Converts a Main-Interface raw row into an item object.
 *
 * @param {Array<*>} row raw cell values, 0-indexed, length >= TOTAL_COLS
 * @param {number} rowIndex absolute sheet row number (1-based)
 * @return {Object}
 */
function rowToItem_(row, rowIndex) {
  var id = normalizeId_(row[COL_MAIN.ID - 1]);
  var lokasi = desanitizeCell_(row[COL_MAIN.LOKASI - 1]);
  var kode = normalizeKodeMaterial_(desanitizeCell_(row[COL_MAIN.KODE_MATERIAL - 1]));
  var spec = desanitizeCell_(row[COL_MAIN.SPESIFICATION - 1]);
  var qty = toNumber_(row[COL_MAIN.QTY - 1]);

  return {
    rowIndex: rowIndex,
    no: collapseWhitespace_(row[COL_MAIN.NO - 1]),
    id: id,
    lokasi: lokasi,
    kodeMaterial: kode,
    spesification: spec,
    status: collapseWhitespace_(row[COL_MAIN.STATUS - 1]).toLowerCase(),
    qty: qty === null ? 0 : qty,
    uom: normalizeUom_(row[COL_MAIN.UOM - 1]),
    description: desanitizeCell_(row[COL_MAIN.DESCRIPTION - 1]),
    latestUpdate: toStampString_(row[COL_MAIN.LATEST_UPDATE - 1]),
    by: desanitizeCell_(row[COL_MAIN.BY - 1]),
    foto: collapseWhitespace_(row[COL_MAIN.FOTO - 1]),
    key: buildItemKey_(id),
    fotoRaw: row[COL_MAIN.FOTO - 1]
  };
}

/**
 * Decides whether a raw Main row is a real item or blank padding.
 *
 * A row is an ITEM when it has a Spesification and a Lokasi — the same rule
 * isRowComplete_ uses. Id alone is NOT enough: the script allocates an Id on the
 * first keystroke, so a row can hold an Id while the operator has typed nothing
 * meaningful yet. Counting such a row as an item would make an abandoned
 * half-typed row appear in every list and search result.
 *
 * @param {Array<*>} row
 * @return {boolean}
 */
function isItemRow_(row) {
  if (!row) return false;

  var spec = collapseWhitespace_(row[COL_MAIN.SPESIFICATION - 1]);
  if (spec === '') return false;

  var lokasi = collapseWhitespace_(row[COL_MAIN.LOKASI - 1]);
  if (lokasi === '') return false;

  return true;
}

/**
 * Reads every item currently in Main-Interface.
 *
 * @return {Array<Object>} item objects, in sheet order
 */
function readAllItems_(sheet) {
  var target = sheet || getMainSheet_();
  var block = readDataBlock_(target);
  var items = [];
  for (var i = 0; i < block.length; i++) {
    if (!isItemRow_(block[i])) continue;
    items.push(rowToItem_(block[i], DATA_START_ROW + i));
  }
  return items;
}

/**
 * Builds an id -> item lookup for fast identity checks.
 *
 * Rows without an id are skipped: they cannot be looked up until the backfill
 * assigns one.
 *
 * @param {Array<Object>} items
 * @return {Object<string, Object>}
 */
function indexItemsByKey_(items) {
  var index = {};
  for (var i = 0; i < items.length; i++) {
    var id = normalizeId_(items[i].id);
    if (id !== '') index[id] = items[i];
  }
  return index;
}

/**
 * Number of item rows currently in Main.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet=} sheet
 * @return {number}
 */
function countItems_(sheet) {
  return readAllItems_(sheet).length;
}

// ============================================================================
// COLUMN HELPERS
// ============================================================================

/**
 * Converts a 1-based column number to its letter.
 *
 * @param {number} col
 * @return {string}
 */
function columnLetter_(col) {
  var letter = '';
  var n = Math.floor(col);
  while (n > 0) {
    var rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

/**
 * Builds an A1 range string for a data row.
 *
 * @param {number} rowIndex absolute 1-based row
 * @return {string} e.g. "A12:K12"
 */
function rowRangeA1_(rowIndex) {
  return 'A' + rowIndex + ':' + columnLetter_(TOTAL_COLS) + rowIndex;
}

// ============================================================================
// FIND BOX
// ============================================================================

/**
 * Reads the operator's search text from the merged "FIND :" box (C3:D4).
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {string}
 */
function readFindBox_(sheet) {
  try {
    return collapseWhitespace_(sheet.getRange(FIND_INPUT_A1).getValue());
  } catch (err) {
    return '';
  }
}

/**
 * Writes text into the FIND box. Used to pre-fill the box from the dialog.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {string} text
 */
function writeFindBox_(sheet, text) {
  try {
    sheet.getRange(FIND_INPUT_A1).setValue(sanitizeCell_(collapseWhitespace_(text)));
  } catch (err) {
    // Non-fatal convenience only.
  }
}
