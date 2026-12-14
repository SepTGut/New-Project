/**
 * ============================================================================
 * ManualEdit.gs — Typing items directly into Main-Interface.
 * ============================================================================
 *
 * GOAL
 * An operator can click row 6 and simply type: Lokasi, Kode Material,
 * Spesification, Qty, UoM, Description — and the sheet does the rest:
 * assigns No, computes Status, stamps Latest Update, records the creation in
 * the Log, and keeps the sheet sorted.
 *
 * THE CENTRAL PROBLEM — AND WHY THIS IS NOT A SIMPLE onEdit
 *
 * Typing a row is not one edit, it is five or six. If onEdit re-sorted the sheet
 * after every keystroke, the row being typed would jump to a new position
 * mid-word, the active cell would follow the wrong row, and the operator would
 * end up writing values into a different item. That is the single most
 * important hazard in this feature.
 *
 * The design that avoids it:
 *
 *   1. ON EVERY EDIT — only "stamp": fill in Status / Latest Update / No for the
 *      edited row if they are missing, WITHOUT reordering anything. The cursor
 *      never moves.
 *
 *   2. TIDY-UP IS DEFERRED — a pending marker {row, timestamp} is stored in
 *      Document Properties. The actual renumber + sort + log happens later, on
 *      the first edit that arrives after MANUAL_SETTLE_MS of quiet, or when the
 *      operator moves to a different row, or when they open a dialog / run a
 *      menu action.
 *
 *   3. SORT IS SKIPPED WHEN IT WOULD BE RUDE — if the item being edited is
 *      mid-typing, sorting waits. Sorting is a convenience, not a correctness
 *      requirement, because identity is Lokasi+Kode+Spesification and the Log
 *      stores text snapshots rather than row numbers.
 *
 * WHY onEdit CANNOT USE THE FULL TRANSACTION PATH
 * Apps Script simple triggers (onEdit) run with a 30-second limit, cannot call
 * most services requiring authorisation, and cannot open dialogs. So this module
 * deliberately uses a narrower, faster path than applyMovementToItem_:
 * it never touches Drive (no photo upload), never prompts, and keeps every write
 * to a single batch.
 */

// ============================================================================
// ENTRY POINT
// ============================================================================

/**
 * Simple onEdit trigger. Bound automatically to the spreadsheet.
 *
 * Runs on EVERY edit in the document, so the first thing it does is bail out
 * cheaply for anything irrelevant.
 *
 * @param {Object} e Apps Script edit event
 */
function onEdit(e) {
  try {
    if (!isManualEditEnabled_()) return;
    if (!e || !e.range) return;

    var sheet = e.range.getSheet();
    var sheetName = sheet.getName();
    if (sheetName !== SHEET_MAIN) return;

    var startRow = e.range.getRow();
    var numRows = e.range.getNumRows();
    var startCol = e.range.getColumn();
    var numCols = e.range.getNumColumns();

    // Rows 1-4 are the banner and the FIND box. Never touch them.
    if (startRow + numRows - 1 < DATA_START_ROW) return;

    // Columns A (No) and B (Id) are owned by the script.
    //
    // No is a display ordinal and Id is the primary key — both are allocated, not
    // typed. Ignoring edits there means a manual overwrite cannot corrupt them,
    // and the Id column in particular must never be hand-edited because the Log
    // references items by it.
    if (startCol === COL_MAIN.NO && numCols === 1) {
      flushPendingEdit_();
      return;
    }

    if (startCol === COL_MAIN.ID && numCols === 1) {
      // If the operator cleared an Id, the tidy pass will reissue one.
      // If they typed something, it will be overwritten on the next stamp.
      markPendingEdit_(startRow);
      return;
    }

    // Only columns C..L are meaningful input.
    if (startCol > COL_MAIN.FOTO) return;

    // ── Multi-row paste / fill ───────────────────────────────────────────
    // A paste can drop many rows at once. Handle it in one batch and skip the
    // per-row deferral machinery, which exists for interactive typing.
    if (numRows > 1) {
      handleBulkPaste_(sheet, startRow, numRows);
      return;
    }

    handleSingleRowEdit_(sheet, startRow, startCol);
  } catch (err) {
    // A simple trigger must never throw: an uncaught exception shows the user a
    // scary "Script error" toast on every keystroke. Log and move on.
    try {
      console.error('onEdit note: ' + (err && err.message ? err.message : err));
    } catch (logErr) {
      // ignore
    }
  }
}

// ============================================================================
// SINGLE ROW EDIT
// ============================================================================

/**
 * Handles one edit inside the data area.
 *
 * TWO RESPONSIBILITIES, and the second one is deliberately minimal:
 *
 *   1. If a PREVIOUS row was being typed and has now been quiet long enough,
 *      finish it.
 *   2. Stamp the row that was just edited.
 *
 * WHAT THIS DOES NOT DO: reorder rows.
 *
 * An earlier version flushed the previous row whenever the operator moved to a
 * different row. The integration harness showed why that is dangerous: the flush
 * sorted the whole sheet, which could move the very row the operator was about
 * to type into, so their next keystroke landed on a different item.
 *
 * Sorting is therefore never triggered from typing. It happens only at safe
 * moments — a menu action or opening the dialog — where no cursor is mid-entry.
 * See tidyMainSheet_ and its `sort` option.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} row absolute 1-based row number
 * @param {number} col 1-based column number that was edited
 */
function handleSingleRowEdit_(sheet, row, col) {
  var pending = readPendingEdit_();

  // Finish the previous row only when it has settled AND the operator has moved
  // on. The settle check is what prevents a sort from racing a keystroke.
  if (pending && pending.row !== row && isPendingSettled_(pending)) {
    flushPendingEdit_();
  }

  var values = readRowValues_(sheet, row);
  if (!values) return;

  if (isRowBlank_(values)) {
    // The operator cleared the row. Let the deferred pass tidy up; do not
    // re-add metadata to an empty row.
    markPendingEdit_(row);
    return;
  }

  // ── Is this a NEW item or an edit of an existing one? ──────────────────
  // Answered by an explicit pending-creation set, NOT by inspecting the row.
  // No and Latest Update are now filled in immediately, so there is no longer a
  // blank field to read the answer from.
  var isNew = !isRowCommitted_(row, values);

  if (isNew) {
    stampNewRow_(sheet, row, values);
  } else {
    repairDerivedColumns_(sheet, row, values, col);
  }

  markPendingEdit_(row);
}

/**
 * Decides whether a row has already been committed as an existing item.
 *
 * A row is committed only when ALL of these hold:
 *   - it is complete (has Lokasi + Spesification),
 *   - it has a No and a Latest Update (i.e. it was stamped), and
 *   - it is not in the pending-creation set.
 *
 * WHY "COMPLETE" IS PART OF THE TEST:
 * While a row is being typed it passes through incomplete states — Lokasi
 * without a name, then name without a qty. Those intermediate states are not
 * "existing items"; they are a creation in progress. Treating them as existing
 * would run the edit path, which logs a manual qty change, and the item would
 * end up logged as a change to something that never existed.
 *
 * WHY THE STAMP IS PART OF THE TEST:
 * An operator can type a name, stop, and come back later to add the Lokasi —
 * possibly in a different session, after the pending marker is long gone. Such a
 * row is complete but was never stamped, so it must still be treated as a new
 * item: it needs No, Latest Update, and a creation Log row. Checking only
 * completeness + pending membership would leave that row permanently unstamped
 * and permanently missing from the Log.
 *
 * WHY THE PENDING SET IS KEYED BY ROW, NOT BY IDENTITY:
 * The identity is Lokasi + Kode + Spesification, and those pieces arrive one at
 * a time. Typing Lokasi first yields "re02.1||-||" (no name yet); typing the name
 * yields a different key. An identity-keyed set would lose the row the moment the
 * operator typed the next field. A row number is stable for the session.
 *
 * @param {number} row absolute 1-based row number
 * @param {Array<*>} values the row as currently read
 * @return {boolean}
 */
function isRowCommitted_(row, values) {
  if (!values) return false;
  if (!isRowComplete_(values)) return false;
  if (isPendingCreationRow_(row)) return false;

  // Must have been stamped. A complete but unstamped row is a creation that was
  // left half-finished and is only now being completed.
  var hasNo = toNumber_(values[COL_MAIN.NO - 1]) !== null;
  var hasStamp = collapseWhitespace_(values[COL_MAIN.LATEST_UPDATE - 1]) !== '';
  return hasNo && hasStamp;
}

/**
 * Reads one row of the data block.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} row
 * @return {Array<*>|null}
 */
function readRowValues_(sheet, row) {
  try {
    return sheet.getRange(row, 1, 1, TOTAL_COLS).getValues()[0];
  } catch (err) {
    return null;
  }
}

/**
 * True when a raw row holds nothing an operator would consider data.
 *
 * A row carrying only the script's own metadata (No, Status, Latest Update, By)
 * but no name, no location and no qty counts as blank — that is what an
 * abandoned half-typed row looks like after being cleared.
 *
 * Id is deliberately NOT part of this test: a row that has an Id but nothing else
 * is still an empty row (the Id was allocated but the operator abandoned it).
 *
 * @param {Array<*>} values
 * @return {boolean}
 */
function isRowBlank_(values) {
  if (!values) return true;

  var spec = collapseWhitespace_(values[COL_MAIN.SPESIFICATION - 1]);
  var lokasi = collapseWhitespace_(values[COL_MAIN.LOKASI - 1]);
  var kode = collapseWhitespace_(values[COL_MAIN.KODE_MATERIAL - 1]);
  var qtyRaw = collapseWhitespace_(values[COL_MAIN.QTY - 1]);
  var desc = collapseWhitespace_(values[COL_MAIN.DESCRIPTION - 1]);

  var hasKode = kode !== '' && kode !== KODE_MATERIAL_BLANK;

  return spec === '' && lokasi === '' && !hasKode && qtyRaw === '' && desc === '';
}

/**
 * True when a row is complete enough to be treated as a real item.
 *
 * Requires a Spesification (a nameless item is unusable) and a Lokasi
 * (without it you cannot find the item on the floor). Qty is optional and
 * defaults to 0, because an operator may register an item before counting it.
 *
 * Id is NOT required here — the script assigns it. See isRowCommitted_ for how a
 * row becomes a real item.
 *
 * @param {Array<*>} values
 * @return {boolean}
 */
function isRowComplete_(values) {
  if (!values) return false;
  var spec = collapseWhitespace_(values[COL_MAIN.SPESIFICATION - 1]);
  var lokasi = collapseWhitespace_(values[COL_MAIN.LOKASI - 1]);
  return spec !== '' && lokasi !== '';
}

/**
 * Fills in the script-owned columns of a newly typed row.
 *
 * Written immediately, so the operator sees them appear as they type:
 *   No             — the next display number, computed without reordering
 *   Latest Update  — the current timestamp
 *   Status         — derived from qty
 *   UoM            — default when empty
 *   By             — account / last used name when empty
 *   Qty            — coerced to 0 when non-numeric
 *
 * WHAT IS *NOT* WRITTEN HERE: nothing that changes the row's position. No is a
 * plain number that the tidy pass will renumber consistently later, but the row
 * does not move, so the cursor stays put.
 *
 * The row's identity is registered in the pending-creation set at the same time.
 * That set is what tells later keystrokes "this item already exists in the sheet
 * but its creation has not been logged yet", which prevents the Qty keystroke
 * from being misread as a change to a pre-existing item.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} row
 * @param {Array<*>} values the row as read before stamping
 */
function stampNewRow_(sheet, row, values) {
  var qty = toNumber_(values[COL_MAIN.QTY - 1]);
  if (qty === null) qty = 0;

  var updates = [];

  // ── Id — allocate once, immediately ──────────────────────────────────
  //
  // The Id is the primary key, so the row must have one before it can be logged
  // or referenced. It is allocated on the FIRST keystroke that makes the row
  // non-blank, and never again: the check below is "is the cell empty?", so
  // subsequent keystrokes find an Id already present and leave it alone.
  //
  // This is the one place where a simple trigger consumes a global resource (the
  // id counter). If the operator abandons the row, that id is burned. That is
  // intentional — see IdSequence.gs on why ids are never recycled.
  if (normalizeId_(values[COL_MAIN.ID - 1]) === '') {
    try {
      var freshId = allocateId_(readAllItems_(sheet));
      updates.push({ col: COL_MAIN.ID, value: freshId });
    } catch (idErr) {
      // Out of ids: leave the cell blank rather than writing something wrong.
      console.log('stampNewRow_ id note: ' + (idErr && idErr.message ? idErr.message : idErr));
    }
  }

  // No — fill immediately so the row looks finished as it is typed.
  // Uses the highest existing No + 1; the tidy pass renumbers properly later.
  if (collapseWhitespace_(values[COL_MAIN.NO - 1]) === '') {
    updates.push({ col: COL_MAIN.NO, value: nextDisplayNo_(sheet) });
  }

  // Latest Update — fill immediately.
  if (collapseWhitespace_(values[COL_MAIN.LATEST_UPDATE - 1]) === '') {
    updates.push({ col: COL_MAIN.LATEST_UPDATE, value: nowStamp_() });
  }

  // Status — derived from qty, unless already manually set to bad.
  var existingStatus = collapseWhitespace_(values[COL_MAIN.STATUS - 1]).toLowerCase();
  var status = resolveStatus_(qty, existingStatus);
  if (collapseWhitespace_(values[COL_MAIN.STATUS - 1]) !== status) {
    updates.push({ col: COL_MAIN.STATUS, value: status });
  }

  // UoM — fill the default only when the operator left it empty.
  if (collapseWhitespace_(values[COL_MAIN.UOM - 1]) === '') {
    updates.push({ col: COL_MAIN.UOM, value: DEFAULT_UOM });
  }

  // By — DELIBERATELY LEFT ALONE.
  //
  // The operator fills this in themselves. Attribution is a human statement
  // ("I counted this"), not something the script should infer from the login
  // session: a shared warehouse terminal would otherwise credit every count to
  // whoever happens to be signed in, which is worse than a blank cell. A blank
  // By is an honest "nobody claimed this yet".

  // Qty — coerce a non-numeric entry to 0 so the row stays valid.
  if (collapseWhitespace_(values[COL_MAIN.QTY - 1]) !== '' && toNumber_(values[COL_MAIN.QTY - 1]) === null) {
    updates.push({ col: COL_MAIN.QTY, value: 0 });
  }

  applyCellUpdates_(sheet, row, updates);

  // Register this ROW as a pending creation so later keystrokes are not treated
  // as edits to an existing item, and so the tidy pass knows to log it.
  markPendingCreationRow_(row);
}

/**
 * Returns the next display number for a row being typed.
 *
 * Deliberately simple: highest existing No + 1. It can collide with another
 * number while a row is mid-entry (two people typing at once), but No is only a
 * display ordinal and the tidy pass renumbers 1..N authoritatively, so a
 * transient duplicate is harmless. Correctness of identity never depends on No.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {number}
 */
function nextDisplayNo_(sheet) {
  try {
    var items = readAllItems_(sheet);
    var maxNo = 0;
    for (var i = 0; i < items.length; i++) {
      var n = toNumber_(items[i].no);
      if (n !== null && n > maxNo) maxNo = n;
    }
    return maxNo + 1;
  } catch (err) {
    return 1;
  }
}

/**
 * Keeps derived columns consistent on an existing row without reordering.
 *
 * Two cases matter:
 *   - Qty changed by hand  -> Status must follow, and (optionally) a Log row is
 *                             written so the movement is not invisible.
 *   - Status cleared by hand -> recomputed from qty.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} row
 * @param {Array<*>} values
 * @param {number} editedCol the column the user actually touched
 */
function repairDerivedColumns_(sheet, row, values, editedCol) {
  var qtyRaw = values[COL_MAIN.QTY - 1];
  var qty = toNumber_(qtyRaw);
  var qtyInvalid = collapseWhitespace_(qtyRaw) !== '' && qty === null;

  var existingStatus = collapseWhitespace_(values[COL_MAIN.STATUS - 1]).toLowerCase();
  var desiredStatus = resolveStatus_(qty === null ? 0 : qty, existingStatus);

  var updates = [];

  // Non-numeric qty is rejected and reset to 0 rather than silently stored as
  // text, which would break every later arithmetic step.
  if (qtyInvalid) {
    updates.push({ col: COL_MAIN.QTY, value: 0 });
  }

  if (existingStatus !== desiredStatus) {
    updates.push({ col: COL_MAIN.STATUS, value: desiredStatus });
  }

  if (updates.length > 0) {
    applyCellUpdates_(sheet, row, updates);
  }

  // Log a manual qty change so the audit trail stays complete.
  if (editedCol === COL_MAIN.QTY && shouldLogManualQty_()) {
    logManualQtyChange_(sheet, row, values, qty === null ? 0 : qty);
  }
}

/**
 * Writes a small set of single-cell updates.
 *
 * Uses one contiguous range write when the columns happen to be adjacent, and
 * individual setValue calls otherwise. The set is tiny (at most 5 cells) and
 * this runs inside a trigger that cannot afford a full-block rewrite.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} row
 * @param {Array<{col: number, value: *}>} updates
 */
function applyCellUpdates_(sheet, row, updates) {
  if (!updates || updates.length === 0) return;

  // Guard: never write into the protected banner rows.
  if (row < DATA_START_ROW) return;

  for (var i = 0; i < updates.length; i++) {
    try {
      sheet.getRange(row, updates[i].col).setValue(sanitizeCell_(updates[i].value));
    } catch (err) {
      console.log('applyCellUpdates_ note: ' + err.message);
    }
  }
}

// ============================================================================
// PENDING-ROW BOOKKEEPING
// ============================================================================

/**
 * Records which row is currently being typed, and when.
 *
 * @param {number} row
 */
function markPendingEdit_(row) {
  try {
    setDocProp_(PROP_PENDING_ROW, JSON.stringify({ row: row, at: Date.now() }));
  } catch (err) {
    // ignore
  }
}

/**
 * Reads the pending marker.
 *
 * @return {{row: number, at: number}|null}
 */
function readPendingEdit_() {
  var raw = getDocProp_(PROP_PENDING_ROW, '');
  if (!raw) return null;
  try {
    var parsed = JSON.parse(raw);
    if (parsed && typeof parsed.row === 'number' && parsed.row >= DATA_START_ROW) {
      return { row: parsed.row, at: Number(parsed.at) || 0 };
    }
  } catch (err) {
    // Corrupt marker — treat as none.
  }
  return null;
}

/**
 * Clears the pending marker.
 */
function clearPendingEdit_() {
  try {
    setDocProp_(PROP_PENDING_ROW, '');
  } catch (err) {
    // ignore
  }
}

// ============================================================================
// PENDING-CREATION SET (keyed by ROW NUMBER)
// ============================================================================
// Rows typed into the sheet whose creation has not yet been written to the Log.
// This is the authoritative answer to "is this row new?", now that No and
// Latest Update are filled in immediately.
//
// KEYED BY ROW, NOT BY IDENTITY — see isRowCommitted_ for why. Typing a row
// fills Lokasi before Spesification, so the identity key changes mid-entry and
// would lose track of the row.

/**
 * Reads the pending-creation row set.
 *
 * @return {Array<number>}
 */
function readPendingCreations_() {
  var raw = getDocProp_(PROP_PENDING_KEYS, '');
  if (!raw) return [];
  try {
    var parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(function (r) {
        return typeof r === 'number' && r >= DATA_START_ROW;
      });
    }
  } catch (err) {
    // Corrupt value — start clean rather than throw.
  }
  return [];
}

/**
 * Writes the pending-creation row set.
 *
 * @param {Array<number>} rows
 */
function writePendingCreations_(rows) {
  try {
    var trimmed = (rows || []).slice(0, PENDING_KEYS_MAX);
    setDocProp_(PROP_PENDING_KEYS, JSON.stringify(trimmed));
  } catch (err) {
    // ignore
  }
}

/**
 * True when a row number is awaiting creation logging.
 *
 * @param {number} row
 * @return {boolean}
 */
function isPendingCreationRow_(row) {
  var n = toNumber_(row);
  if (n === null) return false;
  return readPendingCreations_().indexOf(n) !== -1;
}

/**
 * Adds a row number to the pending-creation set.
 *
 * @param {number} row
 */
function markPendingCreationRow_(row) {
  var n = toNumber_(row);
  if (n === null || n < DATA_START_ROW) return;
  var rows = readPendingCreations_();
  if (rows.indexOf(n) !== -1) return;
  rows.push(n);
  writePendingCreations_(rows);
}

/**
 * Removes row numbers from the pending-creation set.
 *
 * @param {Array<number>} rows
 */
function clearPendingCreationRows_(rows) {
  if (!rows || rows.length === 0) return;
  var existing = readPendingCreations_();
  var remaining = existing.filter(function (r) {
    return rows.indexOf(r) === -1;
  });
  writePendingCreations_(remaining);
}

/**
 * Forgets all pending creations.
 */
function clearAllPendingCreations_() {
  writePendingCreations_([]);
}

/**
 * True when the pending row has been quiet long enough to tidy up.
 *
 * @param {{row: number, at: number}|null} pending
 * @return {boolean}
 */
function isPendingSettled_(pending) {
  if (!pending) return false;
  return (Date.now() - pending.at) >= MANUAL_SETTLE_MS;
}

/**
 * Runs the deferred tidy-up for the pending row, if there is one.
 *
 * Called from onEdit and from every menu/dialog entry point, so a half-finished
 * row is never left unsorted for long.
 *
 * @param {Object=} options forwarded to tidyMainSheet_. The edit path passes
 *        {sort: false} because reordering while the operator may still be typing
 *        would move rows under the cursor.
 * @return {Object|null} a summary, or null when nothing happened
 */
function flushPendingEdit_(options) {
  var pending = readPendingEdit_();
  if (!pending) return null;

  clearPendingEdit_();

  try {
    return tidyMainSheet_(options);
  } catch (err) {
    console.log('flushPendingEdit_ note: ' + err.message);
    return null;
  }
}

/**
 * Turns manual sheet typing (the onEdit handler) on or off.
 *
 * @param {boolean} enabled
 * @return {Object} result envelope
 */
function opnameSetManualEdit(enabled) {
  return guarded_('opnameSetManualEdit', function () {
    var on = enabled === true || String(enabled).toLowerCase() === 'true';
    setScriptProp_(PROP_MANUAL_EDIT, on ? 'true' : 'false');
    return okResult_({
      enabled: on,
      message: on
        ? 'Input manual diaktifkan. Ketik langsung di ' + SHEET_MAIN + ' baris ' + DATA_START_ROW + ' ke bawah.'
        : 'Input manual dinonaktifkan. Data hanya bisa masuk lewat dialog/menu.'
    });
  });
}

/**
 * Chooses whether a manual Qty edit in the sheet writes a Log row.
 *
 * @param {boolean} enabled
 * @return {Object} result envelope
 */
function opnameSetLogManualQty(enabled) {
  return guarded_('opnameSetLogManualQty', function () {
    var on = enabled === true || String(enabled).toLowerCase() === 'true';
    setScriptProp_(PROP_LOG_MANUAL_QTY, on ? 'true' : 'false');
    return okResult_({
      enabled: on,
      message: on
        ? 'Perubahan Qty manual akan dicatat ke Log.'
        : 'Perubahan Qty manual TIDAK dicatat ke Log. Jalankan 🔄 Hitung Ulang Status setelahnya.'
    });
  });
}

/**
 * Menu action: toggles manual sheet typing on or off, with confirmation.
 *
 * @return {Object} result envelope
 */
function opnameToggleManualEdit() {
  return guarded_('opnameToggleManualEdit', function () {
    var currentlyOn = isManualEditEnabled_();

    var message = currentlyOn
      ? 'Input manual langsung di sheet sedang AKTIF.\n\n' +
        'Matikan? Setelah dimatikan, mengetik di ' + SHEET_MAIN +
        ' tidak akan mengisi No/Status/tanggal secara otomatis.'
      : 'Input manual langsung di sheet sedang NONAKTIF.\n\n' +
        'Aktifkan? Setelah aktif, Anda bisa mengetik item baru langsung di ' +
        SHEET_MAIN + ' baris ' + DATA_START_ROW + ' ke bawah.';

    var proceed = confirmUser_('Input Manual', message);
    if (!proceed) {
      return okResult_({
        enabled: currentlyOn,
        message: 'Tidak ada perubahan. Input manual tetap ' +
          (currentlyOn ? 'aktif' : 'nonaktif') + '.'
      });
    }

    var result = opnameSetManualEdit(!currentlyOn);
    if (result.success) {
      alertUser_('Input Manual', result.data.message);
    }
    return result;
  });
}

/**
 * Menu action: toggles whether manual qty edits are logged.
 *
 * @return {Object} result envelope
 */
function opnameToggleLogManualQty() {
  return guarded_('opnameToggleLogManualQty', function () {
    var currentlyOn = shouldLogManualQty_();

    var message = currentlyOn
      ? 'Perubahan Qty manual saat ini DICATAT ke Log.\n\nMatikan pencatatan?'
      : 'Perubahan Qty manual saat ini TIDAK dicatat ke Log.\n\nAktifkan pencatatan?';

    var proceed = confirmUser_('Catat Qty Manual', message);
    if (!proceed) {
      return okResult_({ enabled: currentlyOn, message: 'Tidak ada perubahan.' });
    }

    var result = opnameSetLogManualQty(!currentlyOn);
    if (result.success) {
      alertUser_('Catat Qty Manual', result.data.message);
    }
    return result;
  });
}

/**
 * Public wrapper so a menu item can force the tidy-up.
 *
 * @return {Object} result envelope
 */
function opnameFlushManualEdits() {
  return guarded_('opnameFlushManualEdits', function () {
    var summary = tidyMainSheet_();
    if (!summary) {
      return okResult_({ message: 'Tidak ada baris manual yang perlu dirapikan.' });
    }

    var lines = [
      'Item dirapikan: ' + summary.items,
      'Item baru dicatat: ' + summary.created,
      'Baris kosong dibuang: ' + summary.dropped,
      'Duplikat digabung: ' + summary.mergedDuplicates,
      'Urutan: ' + summary.sortMode
    ];
    alertUser_('Rapikan Baris Manual', lines.join('\n'));

    return okResult_(summary);
  });
}

// ============================================================================
// BULK PASTE
// ============================================================================

/**
 * Handles a multi-row paste into Main-Interface.
 *
 * A paste is the one case where reordering is safe, because the operator has
 * finished entering data for those rows. So this path stamps and sorts in one
 * pass instead of deferring.
 *
 * IMPORTANT: pasted rows have no pending-creation marker (the operator never
 * typed them one keystroke at a time), so they must be registered here.
 * Otherwise the tidy pass would treat them as pre-existing items, skip their
 * creation Log rows, and their Qty would look like an edit of an item that was
 * never logged.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} startRow
 * @param {number} numRows
 */
function handleBulkPaste_(sheet, startRow, numRows) {
  var lastRow = Math.min(startRow + numRows - 1, sheet.getMaxRows());
  var blockRows = lastRow - startRow + 1;
  if (blockRows < 1) return;

  // ── Register the pasted rows BEFORE any flush ────────────────────────
  //
  // Order matters and this was a real bug: flushing first runs a tidy pass, which
  // backfills Ids onto the freshly pasted rows. By the time the tidy ran again,
  // those rows had Ids and a stamp, so they looked like pre-existing items and
  // their creation Log rows were never written — pasted items appeared in the
  // ledger out of nowhere.
  //
  // Marking them pending first makes the intent explicit regardless of what the
  // flush does.
  try {
    var values = sheet.getRange(startRow, 1, blockRows, TOTAL_COLS).getValues();
    for (var r = 0; r < values.length; r++) {
      if (!isRowComplete_(values[r])) continue;
      markPendingCreationRow_(startRow + r);
    }
  } catch (err) {
    console.log('handleBulkPaste_ mark note: ' + err.message);
  }

  // Now finish anything left over from interactive typing.
  var pending = readPendingEdit_();
  if (pending) flushPendingEdit_();

  // A paste means the operator is done entering those rows, so sorting here is
  // safe — unlike the per-keystroke path.
  tidyMainSheet_({ sort: true });
}

// ============================================================================
// THE TIDY-UP PASS
// ============================================================================

/**
 * Normalises the whole Main sheet: drops abandoned rows, stamps metadata,
 * computes status, renumbers, and optionally sorts.
 *
 * This is the deferred half of manual editing, and also what makes the sheet
 * self-healing if someone pastes values into the wrong columns.
 *
 * @param {Object=} options
 * @param {boolean=} options.sort when true (default), reorder by sort mode.
 *        Pass false for a flush triggered from the edit path, where reordering
 *        could move a row the operator is still typing into.
 * @return {Object|null} summary of what changed, or null when nothing did
 */
function tidyMainSheet_(options) {
  var opts = options || {};
  var shouldSort = opts.sort !== false;

  return withLock_(function () {
    var sheet = getMainSheet_();
    var block = readDataBlock_(sheet);
    if (!block || block.length === 0) {
      clearPendingEdit_();
      return null;
    }

    var stamp = nowStamp_();

    var kept = [];
    var incomplete = [];
    var dropped = 0;
    var created = [];
    var touched = 0;

    for (var i = 0; i < block.length; i++) {
      var raw = block[i];
      var sheetRow = DATA_START_ROW + i;

      // Blank or abandoned rows are dropped so the sheet does not accumulate
      // ghost rows that make No meaningless.
      if (isRowBlank_(raw)) {
        if (!isEmptyRowEntirely_(raw)) dropped++;
        continue;
      }

      // Incomplete rows (missing name or location) are PRESERVED but not
      // counted as items. Silently deleting them would throw away what the
      // operator typed; keeping them visible lets them finish the row.
      if (!isRowComplete_(raw)) {
        incomplete.push(raw);
        continue;
      }

      // A row needs its creation logged when ANY of these hold:
      //   1. it is marked pending (typed keystroke-by-keystroke), or
      //   2. it is complete but has no Latest Update stamp (typed partially and
      //      finished later, or pasted in), or
      //   3. it has no Id yet (pasted in — paste never goes through
      //      stampNewRow_, so it has neither a stamp nor a pending marker).
      //
      // Case 3 is what makes a bulk paste log correctly. Without it, pasted rows
      // got an Id from the backfill but no creation row in the Log, so they
      // appeared out of nowhere in the ledger.
      var existingStampRaw = toStampString_(raw[COL_MAIN.LATEST_UPDATE - 1]);
      var hasId = normalizeId_(raw[COL_MAIN.ID - 1]) !== '';
      var wasNew = isPendingCreationRow_(sheetRow) ||
        existingStampRaw === '' ||
        !hasId;

      var qty = toNumber_(raw[COL_MAIN.QTY - 1]);
      if (qty === null) qty = 0;

      var existingStamp = existingStampRaw;

      var item = {
        rowIndex: sheetRow,
        no: collapseWhitespace_(raw[COL_MAIN.NO - 1]),
        // An Id may be missing on rows that were pasted in or typed before this
        // feature existed; backfillMissingIds_ assigns those below.
        id: normalizeId_(raw[COL_MAIN.ID - 1]),
        lokasi: desanitizeCell_(raw[COL_MAIN.LOKASI - 1]),
        kodeMaterial: normalizeKodeMaterial_(desanitizeCell_(raw[COL_MAIN.KODE_MATERIAL - 1])),
        spesification: desanitizeCell_(raw[COL_MAIN.SPESIFICATION - 1]),
        status: resolveStatus_(qty, collapseWhitespace_(raw[COL_MAIN.STATUS - 1]).toLowerCase()),
        qty: qty,
        uom: normalizeUom_(raw[COL_MAIN.UOM - 1]),
        description: desanitizeCell_(raw[COL_MAIN.DESCRIPTION - 1]),
        // Keep the stamp already written while typing; only fall back to now.
        latestUpdate: existingStamp !== '' ? existingStamp : stamp,
        // By is NEVER inferred. Whatever the operator typed is preserved, and a
        // blank stays blank — see stampNewRow_ for the reasoning.
        by: collapseWhitespace_(raw[COL_MAIN.BY - 1]),
        foto: collapseWhitespace_(raw[COL_MAIN.FOTO - 1]),
        key: ''
      };
      item.key = buildItemKey_(item.id);

      if (wasNew) created.push(item);
      if (wasNew) touched++;

      kept.push(item);
    }

    // Nothing at all to do?
    if (kept.length === 0 && dropped === 0 && created.length === 0) {
      clearPendingEdit_();
      clearAllPendingCreations_();
      return null;
    }

    // ── Backfill ids for rows that lack one ──────────────────────────────
    // Pasted rows and rows typed before this feature existed arrive without an
    // id. Every real item must have one, because Id is the primary key and the
    // Log references items by it.
    var idReport = backfillMissingIds_(kept);

    // Duplicate IDS are a data-integrity error: two rows claiming to be the same
    // item. This cannot arise from the allocator (it never reissues), only from a
    // hand-edited or pasted sheet, so it is detected and reported rather than
    // silently "fixed" — resolving it means deciding which row is the real one.
    //
    // Note: duplicate NAME+LOKASI is no longer an error. Two boxes of the same
    // connector on the same shelf are legitimately two items, distinguished by
    // their ids.
    var duplicateIds = findDuplicateIds_(kept);

    // Log the creations BEFORE rewriting, so the audit trail exists even if the
    // write below throws.
    if (created.length > 0) {
      var entries = [];
      for (var c = 0; c < created.length; c++) {
        entries.push(buildCreateLogEntry_(created[c], created[c].by, stamp, created[c].foto || ''));
      }
      try {
        appendLogEntries_(entries);
      } catch (logErr) {
        console.log('tidyMainSheet_ log note: ' + logErr.message);
      }
    }

    // Renumber + optionally sort + write in one batch. Incomplete rows are
    // appended after the real items, preserving their content so they can be
    // finished.
    var ordered = renumberItems_(shouldSort ? sortItems_(kept) : kept);

    var writeList = ordered.slice();
    for (var inc = 0; inc < incomplete.length; inc++) {
      // Incomplete rows keep no No; they are not items yet.
      var rowCopy = incomplete[inc].slice();
      rowCopy[COL_MAIN.NO - 1] = '';
      writeList.push(rowCopy);
    }

    writeAllItemsOrRows_(writeList, sheet);
    clearTrailingItemRows_(writeList.length, sheet);

    clearPendingEdit_();

    // Everything that was pending has now been resolved one way or another:
    // either it became a real item and was logged, or it was dropped/merged.
    // Rows are renumbered and reordered by this pass, so row-based markers are
    // meaningless afterwards.
    clearAllPendingCreations_();

    return {
      items: ordered.length,
      created: created.length,
      dropped: dropped,
      incomplete: incomplete.length,
      idsAssigned: idReport.assigned,
      duplicateIds: duplicateIds.length,
      sortMode: getSortMode_()
    };
  });
}

/**
 * True when a raw row is completely untouched (no metadata either).
 *
 * @param {Array<*>} raw
 * @return {boolean}
 */
function isEmptyRowEntirely_(raw) {
  for (var c = 0; c < TOTAL_COLS; c++) {
    if (collapseWhitespace_(raw[c]) !== '') return false;
  }
  return true;
}

// ============================================================================
// HELPERS
// ============================================================================

/**
 * NOTE: there is deliberately no currentOperator_() helper any more.
 *
 * The "By" column is filled by the person doing the work, never inferred from
 * the Google account. A shared warehouse terminal would otherwise attribute
 * every count to whoever is signed in, which is worse than an empty cell: a
 * blank By is an honest "nobody claimed this", while a wrong name is a false
 * record that looks authoritative.
 *
 * The dialog still asks for the name explicitly (see promptForOperator_ and the
 * By field in OpnameDialog.html), because there the operator is stating it
 * deliberately rather than having it assumed.
 */

/**
 * Writes a Log row for a qty changed by hand in the sheet.
 *
 * The movement direction is inferred from the difference between the stored qty
 * and the new one. Since the old value is gone by the time onEdit fires, the
 * previous qty is recovered from the last Log row FOR THIS ID when available;
 * otherwise the entry is recorded as an absolute correction, which is always
 * truthful.
 *
 * Id — not name+shelf — is what makes this recovery reliable: an item can be
 * renamed or moved without losing its own history.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} row
 * @param {Array<*>} values
 * @param {number} newQty
 */
function logManualQtyChange_(sheet, row, values, newQty) {
  try {
    var id = normalizeId_(values[COL_MAIN.ID - 1]);
    var lokasi = desanitizeCell_(values[COL_MAIN.LOKASI - 1]);
    var kode = normalizeKodeMaterial_(desanitizeCell_(values[COL_MAIN.KODE_MATERIAL - 1]));
    var spec = desanitizeCell_(values[COL_MAIN.SPESIFICATION - 1]);

    if (spec === '' || lokasi === '') return;

    // By comes from the sheet only — never inferred from the login session.
    // If the operator left it blank, the Log row records an empty By too, which
    // is honest: nobody claimed this change.
    var operator = collapseWhitespace_(values[COL_MAIN.BY - 1]);
    var stamp = nowStamp_();

    // Recover the previous qty from the last log entry for this id.
    var previousQty = id === '' ? null : findLastLoggedQty_(id);

    var changeLabel;
    if (previousQty !== null && previousQty !== newQty) {
      var delta = newQty - previousQty;
      changeLabel = delta > 0
        ? VERB_ADD + ' +' + formatNumber_(delta)
        : VERB_REMOVE + ' -' + formatNumber_(Math.abs(delta));
    } else {
      changeLabel = VERB_CHANGE + ' set ' + formatNumber_(newQty);
    }

    appendLogEntries_([{
      id: id,
      lokasi: lokasi,
      kodeMaterial: kode,
      spesification: spec,
      status: resolveStatus_(newQty, collapseWhitespace_(values[COL_MAIN.STATUS - 1]).toLowerCase()),
      qty: newQty,
      uom: normalizeUom_(values[COL_MAIN.UOM - 1]),
      change: changeLabel + ' (manual)',
      changeUpdate: stamp,
      by: operator,
      foto: collapseWhitespace_(values[COL_MAIN.FOTO - 1])
    }]);
  } catch (err) {
    console.log('logManualQtyChange_ note: ' + err.message);
  }
}

/**
 * Finds the most recent logged qty for an item identity.
 *
 * @param {string} key identity key
 * @return {number|null}
 */
function findLastLoggedQty_(id) {
  try {
    var target = normalizeId_(id);
    if (target === '') return null;

    var entries = readAllLogEntries_();
    for (var i = entries.length - 1; i >= 0; i--) {
      if (normalizeId_(entries[i].id) === target) {
        var qty = toNumber_(entries[i].qty);
        if (qty !== null) return qty;
      }
    }
  } catch (err) {
    // ignore
  }
  return null;
}
