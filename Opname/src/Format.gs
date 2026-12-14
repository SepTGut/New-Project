/**
 * ============================================================================
 * FORMAT.gs — Sheet formatting, tidying, and layout repair (opnameFormat).
 * ============================================================================
 *
 * Combines data tidying (manual-edit flush, Id backfill, status refresh, sort,
 * renumber) with safe structural formatting on data rows (row 6+) of both
 * Main-Interface and Log-Interface.
 *
 * HARD RULE: rows 1-5 (banner, FIND box, headers) are NEVER modified here.
 * User styling (backgrounds, borders, font colours, conditional formatting) is
 * preserved — only safe structural formats (number format, alignment, wrap)
 * are applied in one column-level call per column.
 */

/**
 * Ensures column B (Id) is formatted as plain text ('@') from DATA_START_ROW
 * to the bottom of the sheet so 5-digit zero-padded Ids like "00042" are
 * never coerced to numbers when written.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 */
function ensureIdColumnTextFormat_(sheet) {
  var maxRows = sheet.getMaxRows();
  var numRows = maxRows - DATA_START_ROW + 1;
  if (numRows < 1) return;

  var range = sheet.getRange(DATA_START_ROW, COL_MAIN.ID, numRows, 1);
  if (typeof range.setNumberFormat === 'function') {
    range.setNumberFormat('@');
  }
}

/**
 * Applies a column-level formatting operation over DATA_START_ROW..lastRow
 * for each column index in cols, guarding against mocks that omit the method.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} numRows
 * @param {Array<number>} cols
 * @param {string} method
 * @param {*} value
 */
function formatColumns_(sheet, numRows, cols, method, value) {
  for (var i = 0; i < cols.length; i++) {
    var range = sheet.getRange(DATA_START_ROW, cols[i], numRows, 1);
    if (typeof range[method] === 'function') {
      range[method](value);
    }
  }
}

/**
 * Applies safe structural formatting to data rows (row 6+) of a sheet.
 * Leaves rows 1-5 and all colours/borders/fonts untouched.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {number} number of data rows formatted (0 when sheet has no data)
 */
function applySheetDataFormats_(sheet) {
  ensureIdColumnTextFormat_(sheet);

  var lastRow = findLastContentRow_(sheet);
  if (lastRow < DATA_START_ROW) return 0;

  var numRows = lastRow - DATA_START_ROW + 1;

  var fullRange = sheet.getRange(DATA_START_ROW, 1, numRows, TOTAL_COLS);
  if (typeof fullRange.setVerticalAlignment === 'function') {
    fullRange.setVerticalAlignment('middle');
  }

  // Number formats (Id column '@' is already set across the full column above).
  formatColumns_(sheet, numRows, [1], 'setNumberFormat', '0');
  formatColumns_(sheet, numRows, [7], 'setNumberFormat', '#,##0.##');

  // Horizontal alignments.
  formatColumns_(sheet, numRows, [1, 2, 3, 4, 6, 8, 10], 'setHorizontalAlignment', 'center');
  formatColumns_(sheet, numRows, [7], 'setHorizontalAlignment', 'right');
  formatColumns_(sheet, numRows, [5, 9, 11, 12], 'setHorizontalAlignment', 'left');

  // Text wrapping.
  formatColumns_(sheet, numRows, [5, 9], 'setWrap', true);
  formatColumns_(sheet, numRows, [1, 2, 3, 4, 6, 7, 8, 10], 'setWrap', false);

  return numRows;
}

/**
 * Menu / drawing-block action: tidies data, backfills missing Ids, refreshes
 * statuses (preserving manual "bad"), sorts and renumbers Main-Interface, and
 * applies safe structural formatting to data rows on both sheets.
 *
 * Safe to assign to a Google Sheets drawing/shape ("opnameFormat").
 *
 * @return {Object} result envelope
 */
function opnameFormat() {
  return guarded_('opnameFormat', function () {
    // Phase 1: pre-format Id column as plain text BEFORE tidyMainSheet_ writes
    // so leading zeros survive on freshly assigned Ids.
    withLock_(function () {
      ensureIdColumnTextFormat_(getMainSheet_());
      ensureIdColumnTextFormat_(getLogSheet_());
    });

    // Phase 2: tidy data (acquires its own lock — never nest withLock_).
    var tidy = tidyMainSheet_({ sort: true });

    // Phase 3: format populated data rows on both tabs + read-only schema check.
    var fmt = withLock_(function () {
      var mainSheet = getMainSheet_();
      var logSheet = getLogSheet_();
      var mainRows = applySheetDataFormats_(mainSheet);
      var logRows = applySheetDataFormats_(logSheet);
      var schema = inspectSchema_();
      return {
        mainRows: mainRows,
        logRows: logRows,
        schema: schema
      };
    });

    // Phase 4: build summary report.
    var lines = [];
    if (tidy) {
      lines.push('Item dirapikan: ' + tidy.items);
      lines.push('Item baru dicatat: ' + tidy.created);
      lines.push('Id baru diberikan: ' + tidy.idsAssigned);
      lines.push('Baris kosong dibuang: ' + tidy.dropped);
      lines.push('Baris belum lengkap: ' + tidy.incomplete);
      lines.push('Urutan: ' + tidy.sortMode);
    } else {
      lines.push('Belum ada item untuk diurutkan di ' + SHEET_MAIN + '.');
    }

    lines.push('');
    lines.push('Format data ' + SHEET_MAIN + ': ' + fmt.mainRows + ' baris');
    lines.push('Format data ' + SHEET_LOG + ': ' + fmt.logRows + ' baris');

    var duplicateIds = tidy ? tidy.duplicateIds : 0;
    var hasWarnings = duplicateIds > 0 || !fmt.schema.ok;

    if (duplicateIds > 0) {
      lines.push('');
      lines.push('⚠️ Ditemukan ' + duplicateIds + ' Id duplikat — periksa lewat 🔍 Status Id Item.');
    }
    if (!fmt.schema.ok) {
      lines.push('');
      lines.push('⚠️ Header baris 5 tidak sesuai. Jalankan ✅ Setup / Validasi Sheet.');
    }

    var title = hasWarnings
      ? 'Format Selesai dengan Catatan ⚠️'
      : 'Format & Rapikan Selesai ✅';
    alertUser_(title, lines.join('\n'));

    return okResult_({
      tidy: tidy,
      mainFormattedRows: fmt.mainRows,
      logFormattedRows: fmt.logRows,
      schemaOk: fmt.schema.ok,
      duplicateIds: duplicateIds,
      sortMode: getSortMode_()
    });
  });
}
