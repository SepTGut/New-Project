/**
 * ============================================================================
 * REPOSITORY.gs — All spreadsheet reads/writes for Main and Log.
 * ============================================================================
 *
 * Single place where the data block is written. Every write is BATCHED: one
 * setValues() per sheet per transaction, never a per-cell loop. That is the
 * "Zero Single-Cell Loop Writes" rule from the KPM project.
 *
 * CONCURRENCY: every mutation runs inside withLock_(). The old system's worst
 * data-integrity bug (BLUEPRINT D1: two writers, no lock, reports deleting each
 * other) cannot occur here because Main and Log are always written together
 * under one script lock.
 */

// ============================================================================
// LOCKING
// ============================================================================

/**
 * Runs fn while holding the script lock, releasing it in all cases.
 *
 * @param {Function} fn
 * @return {*} whatever fn returns
 */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  var acquired = false;
  try {
    acquired = lock.tryLock(LOCK_TIMEOUT_MS);
  } catch (err) {
    acquired = false;
  }

  if (!acquired) {
    throwCoded_('LOCK_TIMEOUT',
      'Sistem sedang memproses transaksi lain. Coba lagi beberapa detik lagi.');
  }

  try {
    return fn();
  } finally {
    try {
      lock.releaseLock();
    } catch (releaseErr) {
      // Releasing a lost lock is harmless.
    }
  }
}

// ============================================================================
// MAIN — WRITE
// ============================================================================

/**
 * Converts an item object back into a physical sheet row.
 *
 * @param {number} ordinal 1-based display number for column A
 * @param {Object} item
 * @return {Array<*>} length TOTAL_COLS
 */
function itemToRow_(ordinal, item) {
  var row = new Array(TOTAL_COLS);
  row[COL_MAIN.NO - 1] = ordinal;
  // Id is stored as TEXT so leading zeros survive. sanitizeCell_ passes pure
  // digits through untouched, which is what we want.
  row[COL_MAIN.ID - 1] = normalizeId_(item.id);
  row[COL_MAIN.LOKASI - 1] = sanitizeCell_(item.lokasi);
  row[COL_MAIN.KODE_MATERIAL - 1] = sanitizeCell_(item.kodeMaterial);
  row[COL_MAIN.SPESIFICATION - 1] = sanitizeCell_(item.spesification);
  row[COL_MAIN.STATUS - 1] = sanitizeCell_(item.status);
  row[COL_MAIN.QTY - 1] = item.qty;
  row[COL_MAIN.UOM - 1] = sanitizeCell_(item.uom);
  row[COL_MAIN.DESCRIPTION - 1] = sanitizeCell_(item.description);
  row[COL_MAIN.LATEST_UPDATE - 1] = sanitizeCell_(item.latestUpdate);
  row[COL_MAIN.BY - 1] = sanitizeCell_(item.by);
  row[COL_MAIN.FOTO - 1] = sanitizeCell_(item.foto);
  return row;
}

/**
 * Writes the complete item list to Main-Interface in one batch.
 *
 * The whole data block is rewritten because column A (No) is renumbered and the
 * rows may be re-sorted. Writing only the changed row would leave No stale.
 *
 * @param {Array<Object>} items already in the desired display order
 * @param {GoogleAppsScript.Spreadsheet.Sheet=} sheet
 * @return {number} number of rows written
 */
function writeAllItems_(items, sheet) {
  var target = sheet || getMainSheet_();
  var list = items || [];

  if (list.length === 0) {
    return 0;
  }

  var matrix = [];
  for (var i = 0; i < list.length; i++) {
    matrix.push(itemToRow_(i + 1, list[i]));
  }

  ensureGridHasRows_(target, DATA_START_ROW + matrix.length - 1);

  var range = target.getRange(DATA_START_ROW, 1, matrix.length, TOTAL_COLS);
  range.setValues(matrix);

  return matrix.length;
}

/**
 * Writes a mixed list of item objects AND raw rows to Main-Interface.
 *
 * Needed by the manual-edit tidy pass, which must write real items (with
 * renumbered No) followed by preserved incomplete rows (with no No at all).
 * Item objects are converted with itemToRow_; raw arrays are written verbatim
 * after being sanitised.
 *
 * @param {Array<Object|Array<*>>} entries
 * @param {GoogleAppsScript.Spreadsheet.Sheet=} sheet
 * @return {number} number of rows written
 */
function writeAllItemsOrRows_(entries, sheet) {
  var target = sheet || getMainSheet_();
  var list = entries || [];
  if (list.length === 0) return 0;

  var matrix = [];
  for (var i = 0; i < list.length; i++) {
    var entry = list[i];
    if (Array.isArray(entry)) {
      // Raw row: pad to TOTAL_COLS and sanitise each cell.
      var row = [];
      for (var c = 0; c < TOTAL_COLS; c++) {
        row.push(sanitizeCell_(entry[c] === undefined ? '' : entry[c]));
      }
      matrix.push(row);
    } else {
      matrix.push(itemToRow_(i + 1, entry));
    }
  }

  ensureGridHasRows_(target, DATA_START_ROW + matrix.length - 1);
  target.getRange(DATA_START_ROW, 1, matrix.length, TOTAL_COLS).setValues(matrix);

  return matrix.length;
}

/**
 * Clears any item rows left over below the written block.
 * Only relevant if the item count ever shrinks, which the UI does not allow —
 * but leaving stale rows behind after a bug would be worse than clearing them.
 *
 * @param {number} writtenCount rows written by writeAllItems_
 * @param {GoogleAppsScript.Spreadsheet.Sheet=} sheet
 */
function clearTrailingItemRows_(writtenCount, sheet) {
  var target = sheet || getMainSheet_();
  var lastContentRow = findLastContentRow_(target);
  var firstStale = DATA_START_ROW + writtenCount;
  if (lastContentRow < firstStale) return;

  var staleCount = lastContentRow - firstStale + 1;
  if (staleCount <= 0) return;

  target.getRange(firstStale, 1, staleCount, TOTAL_COLS).clearContent();
}

// ============================================================================
// LOG — WRITE (APPEND ONLY)
// ============================================================================

/**
 * Finds the next sequential number for Log column A.
 *
 * Reads only column A over the real content extent, and takes the highest
 * numeric value found — so a manually deleted log row can never cause a
 * duplicate number.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} logSheet
 * @return {number}
 */
function nextLogOrdinal_(logSheet) {
  var block = readDataBlock_(logSheet);
  var maxNo = 0;
  for (var i = 0; i < block.length; i++) {
    var n = toNumber_(block[i][COL_LOG.NO - 1]);
    if (n !== null && n > maxNo) maxNo = n;
  }
  return maxNo + 1;
}

/**
 * Converts a log entry into a physical sheet row.
 *
 * @param {number} ordinal
 * @param {Object} entry
 * @return {Array<*>} length TOTAL_COLS
 */
function logEntryToRow_(ordinal, entry) {
  var row = new Array(TOTAL_COLS);
  row[COL_LOG.NO - 1] = ordinal;
  row[COL_LOG.ID - 1] = normalizeId_(entry.id);
  row[COL_LOG.LOKASI - 1] = sanitizeCell_(entry.lokasi);
  row[COL_LOG.KODE_MATERIAL - 1] = sanitizeCell_(entry.kodeMaterial);
  row[COL_LOG.SPESIFICATION - 1] = sanitizeCell_(entry.spesification);
  row[COL_LOG.STATUS - 1] = sanitizeCell_(entry.status);
  row[COL_LOG.QTY - 1] = entry.qty;
  row[COL_LOG.UOM - 1] = sanitizeCell_(entry.uom);
  row[COL_LOG.CHANGE - 1] = sanitizeCell_(entry.change);
  row[COL_LOG.CHANGE_UPDATE - 1] = sanitizeCell_(entry.changeUpdate);
  row[COL_LOG.BY - 1] = sanitizeCell_(entry.by);
  row[COL_LOG.FOTO - 1] = sanitizeCell_(entry.foto);
  return row;
}

/**
 * Appends log entries in ONE setValues() call.
 *
 * The Log is append-only and NEVER re-sorted. That is what lets an item appear
 * many times (item 1 +2, item 4 +3, item 1 +10 ...) without losing history.
 *
 * @param {Array<Object>} entries
 * @param {GoogleAppsScript.Spreadsheet.Sheet=} sheet
 * @return {number} first ordinal written
 */
function appendLogEntries_(entries, sheet) {
  var target = sheet || getLogSheet_();
  var list = entries || [];
  if (list.length === 0) return 0;

  var startOrdinal = nextLogOrdinal_(target);
  var matrix = [];
  for (var i = 0; i < list.length; i++) {
    matrix.push(logEntryToRow_(startOrdinal + i, list[i]));
  }

  // Append immediately after the last row that actually holds content. Using
  // getLastRow() here would leave a gap whenever the sheet is pre-formatted with
  // empty styled rows (which this workbook is, down to row 1000).
  var startRow = Math.max(findLastContentRow_(target) + 1, DATA_START_ROW);
  ensureGridHasRows_(target, startRow + matrix.length - 1);
  target.getRange(startRow, 1, matrix.length, TOTAL_COLS).setValues(matrix);

  return startOrdinal;
}

/**
 * Guarantees the sheet grid has at least `neededRow` rows.
 *
 * A sheet whose grid ends exactly where its data ends would throw
 * "Range exceeds grid limits" on the next append. Growing it explicitly gives a
 * clear outcome instead of an opaque failure mid-transaction.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} neededRow absolute 1-based row that must exist
 */
function ensureGridHasRows_(sheet, neededRow) {
  var maxRows = sheet.getMaxRows();
  if (neededRow <= maxRows) return;

  // Grow in blocks so repeated appends do not each trigger a resize.
  var extra = Math.max(neededRow - maxRows, 200);
  sheet.insertRowsAfter(maxRows, extra);
}

/**
 * Reads the Log as objects, newest last. Used by the read-only log viewer and
 * by tests that assert no duplicate rows were written.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet=} sheet
 * @return {Array<Object>}
 */
function readAllLogEntries_(sheet) {
  var target = sheet || getLogSheet_();
  var block = readDataBlock_(target);
  var out = [];

  for (var i = 0; i < block.length; i++) {
    var row = block[i];
    var spec = desanitizeCell_(row[COL_LOG.SPESIFICATION - 1]);
    var change = desanitizeCell_(row[COL_LOG.CHANGE - 1]);
    if (spec === '' && change === '') continue;

    out.push({
      rowIndex: DATA_START_ROW + i,
      no: collapseWhitespace_(row[COL_LOG.NO - 1]),
      id: normalizeId_(row[COL_LOG.ID - 1]),
      lokasi: desanitizeCell_(row[COL_LOG.LOKASI - 1]),
      kodeMaterial: desanitizeCell_(row[COL_LOG.KODE_MATERIAL - 1]),
      spesification: desanitizeCell_(row[COL_LOG.SPESIFICATION - 1]),
      status: collapseWhitespace_(row[COL_LOG.STATUS - 1]).toLowerCase(),
      qty: toNumber_(row[COL_LOG.QTY - 1]),
      uom: collapseWhitespace_(row[COL_LOG.UOM - 1]),
      change: desanitizeCell_(row[COL_LOG.CHANGE - 1]),
      changeUpdate: toStampString_(row[COL_LOG.CHANGE_UPDATE - 1]),
      by: desanitizeCell_(row[COL_LOG.BY - 1]),
      foto: collapseWhitespace_(row[COL_LOG.FOTO - 1])
    });
  }
  return out;
}

// ============================================================================
// MAIN — QUERY HELPERS
// ============================================================================

/**
 * Finds an item by its identity key (which IS its Id).
 *
 * @param {Array<Object>} items
 * @param {string} key normalised id
 * @return {Object|null}
 */
function findItemByKey_(items, key) {
  var target = normalizeId_(key);
  if (target === '') return null;

  for (var i = 0; i < items.length; i++) {
    if (normalizeId_(items[i].id) === target) return items[i];
  }
  return null;
}

/**
 * Finds an item by its raw Id value (number, padded text, or unpadded).
 *
 * @param {Array<Object>} items
 * @param {*} id
 * @return {Object|null}
 */
function findItemById_(items, id) {
  return findItemByKey_(items, id);
}

/**
 * Finds an item by its display number (column A).
 *
 * @param {Array<Object>} items
 * @param {*} no
 * @return {Object|null}
 */
function findItemByNo_(items, no) {
  var target = toNumber_(no);
  if (target === null) return null;
  for (var i = 0; i < items.length; i++) {
    var itemNo = toNumber_(items[i].no);
    if (itemNo !== null && itemNo === target) return items[i];
  }
  return null;
}
