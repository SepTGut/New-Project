/**
 * ============================================================================
 * IdSequence.gs — Allocation and repair of the 5-digit item id.
 * ============================================================================
 *
 * Column B "Id" is the PRIMARY KEY: five digits, 00000–99999, stored as text so
 * leading zeros survive.
 *
 * TWO DESIGN CHOICES WORTH UNDERSTANDING
 *
 * 1. MONOTONIC COUNTER, NOT "MAX IN SHEET + 1".
 *    The highest id ever issued is kept in a Script Property and only ever moves
 *    forward. Deriving the next id from the sheet would mean deleting the newest
 *    item frees its id, and the next new item would inherit it — so an old Log row
 *    reading "id 00042, Remove -5" could suddenly describe a different physical
 *    item. Ids are therefore never recycled. The cost is that ids have gaps after
 *    deletions, which is exactly what a ledger wants.
 *
 * 2. THE COUNTER IS SEEDED FROM THE SHEET ONCE.
 *    If the property is missing (fresh install, or the script was re-pushed onto a
 *    sheet that already has ids), the counter is initialised from the highest id
 *    actually present. That makes the feature safe to switch on against existing
 *    data.
 */

// ============================================================================
// COUNTER
// ============================================================================

/**
 * Reads the last-issued id number.
 *
 * @return {number} -1 when no id has ever been issued
 */
function readIdCounter_() {
  var raw = getScriptProp_(PROP_ID_COUNTER, '');
  if (raw === '') return -1;

  var value = toNumber_(raw);
  if (value === null || value < ID_MIN) return -1;

  return Math.floor(value);
}

/**
 * Writes the last-issued id number.
 *
 * @param {number} value
 */
function writeIdCounter_(value) {
  var numeric = toNumber_(value);
  if (numeric === null) return;
  setScriptProp_(PROP_ID_COUNTER, String(Math.floor(numeric)));
}

/**
 * Ensures the counter is at least as high as every id already in the sheet.
 *
 * Called before allocating, so ids cannot collide with pre-existing rows even if
 * the property was never set.
 *
 * @param {Array<Object>} items the items currently in the sheet
 * @return {number} the effective last-issued id
 */
function syncIdCounter_(items) {
  var counter = readIdCounter_();
  var highest = -1;

  if (items) {
    for (var i = 0; i < items.length; i++) {
      var normalised = normalizeId_(items[i].id);
      if (normalised === '') continue;
      var numeric = Number(normalised);
      if (isFinite(numeric) && numeric > highest) highest = numeric;
    }
  }

  if (highest > counter) {
    writeIdCounter_(highest);
    return highest;
  }
  return counter;
}

// ============================================================================
// ALLOCATION
// ============================================================================

/**
 * Allocates the next unused id.
 *
 * The counter is advanced BEFORE the caller writes the row. If the write then
 * fails, one id is burned — which is harmless and far safer than handing the same
 * id to two items.
 *
 * @param {Array<Object>} items items currently in the sheet (used to seed/repair)
 * @return {string} the new id, e.g. "00042"
 */
function allocateId_(items) {
  var lastIssued = syncIdCounter_(items);
  var next = lastIssued + 1;

  if (next > ID_MAX) {
    throwCoded_('ID_EXHAUSTED', ID_EXHAUSTED_MESSAGE);
  }

  writeIdCounter_(next);
  return padId_(next);
}

/**
 * Allocates `count` consecutive ids.
 *
 * @param {Array<Object>} items
 * @param {number} count
 * @return {Array<string>} ids in ascending order
 */
function allocateIdBatch_(items, count) {
  var wanted = Math.floor(toNumber_(count) || 0);
  if (wanted <= 0) return [];

  var lastIssued = syncIdCounter_(items);
  var highest = lastIssued + wanted;

  if (highest > ID_MAX) {
    throwCoded_('ID_EXHAUSTED', ID_EXHAUSTED_MESSAGE);
  }

  writeIdCounter_(highest);

  var ids = [];
  for (var i = 1; i <= wanted; i++) {
    ids.push(padId_(lastIssued + i));
  }
  return ids;
}

/**
 * How many ids remain before exhaustion.
 *
 * @return {number}
 */
function remainingIdCapacity_() {
  var lastIssued = readIdCounter_();
  return Math.max(0, ID_MAX - lastIssued);
}

// ============================================================================
// REPAIR
// ============================================================================

/**
 * Assigns ids to any item row that lacks one, writing them straight into the
 * sheet rows they belong to.
 *
 * Needed for rows typed before this feature existed, or pasted in without an id.
 * Existing ids are never changed — only blanks are filled.
 *
 * WHY THIS WRITES CELLS DIRECTLY rather than going through the normal
 * "build the item list, rewrite the block" path:
 * That path only covers rows that readAllItems_ returns, and it compacts the list
 * — so a row sitting far down the sheet (a paste at row 30, say) would be moved
 * or dropped rather than updated in place. Backfill must be a surgical
 * cell-level fix that touches nothing else.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {{assigned: number, assignedIds: Array<string>, counterAfter: number}}
 */
function backfillIdsInSheet_(sheet) {
  var target = sheet || getMainSheet_();

  // Read the whole block so we can find rows missing an Id, including rows that
  // are complete but were never stamped.
  var block = readDataBlock_(target);
  if (block.length === 0) {
    return { assigned: 0, assignedIds: [], counterAfter: readIdCounter_() };
  }

  // Collect the rows that need an id, and the highest id already present.
  var needId = [];
  var highest = -1;

  for (var i = 0; i < block.length; i++) {
    var row = block[i];
    if (isRowBlank_(row)) continue;

    var existing = normalizeId_(row[COL_MAIN.ID - 1]);
    if (existing !== '') {
      var numeric = Number(existing);
      if (isFinite(numeric) && numeric > highest) highest = numeric;
      continue;
    }

    // Only rows that are real items or clearly being typed get an id.
    if (!isRowComplete_(row) && !isItemRow_(row)) continue;
    needId.push(DATA_START_ROW + i);
  }

  // Seed the counter so a pre-existing id is never reissued.
  if (highest > readIdCounter_()) {
    writeIdCounter_(highest);
  }

  if (needId.length === 0) {
    return { assigned: 0, assignedIds: [], counterAfter: readIdCounter_() };
  }

  var ids = allocateIdBatch_([], needId.length);
  var assignedIds = [];

  // Write each id into its own cell — no block rewrite, no reordering.
  for (var n = 0; n < needId.length; n++) {
    target.getRange(needId[n], COL_MAIN.ID).setValue(ids[n]);
    assignedIds.push(ids[n]);
  }

  return {
    assigned: needId.length,
    assignedIds: assignedIds,
    counterAfter: readIdCounter_()
  };
}

/**
 * In-memory version used by the tidy pass, where the item list is already being
 * rewritten anyway.
 *
 * @param {Array<Object>} items mutable item objects
 * @return {{assigned: number, assignedIds: Array<string>, counterAfter: number}}
 */
function backfillMissingIds_(items) {
  var list = items || [];
  var missing = [];

  for (var i = 0; i < list.length; i++) {
    if (normalizeId_(list[i].id) === '') {
      missing.push(list[i]);
    } else {
      // Normalise the stored form so "42" becomes "00042" consistently.
      list[i].id = normalizeId_(list[i].id);
    }
  }

  if (missing.length === 0) {
    syncIdCounter_(list);
    return { assigned: 0, assignedIds: [], counterAfter: readIdCounter_() };
  }

  var ids = allocateIdBatch_(list, missing.length);
  var assignedIds = [];

  for (var m = 0; m < missing.length; m++) {
    missing[m].id = ids[m];
    missing[m].key = buildItemKey_(ids[m]);
    assignedIds.push(ids[m]);
  }

  return {
    assigned: missing.length,
    assignedIds: assignedIds,
    counterAfter: readIdCounter_()
  };
}

/**
 * Finds duplicate ids among a set of items.
 *
 * A duplicate id is a data-integrity error: two rows claiming to be the same
 * item. Reported by opnameSetup and by the tidy pass rather than silently fixed,
 * because resolving it means deciding which row is the real one — a human call.
 *
 * @param {Array<Object>} items
 * @return {Array<{id: string, rows: Array<number>}>}
 */
function findDuplicateIds_(items) {
  var seen = {};
  var duplicates = [];

  for (var i = 0; i < items.length; i++) {
    var id = normalizeId_(items[i].id);
    if (id === '') continue;

    if (!seen[id]) {
      seen[id] = [];
    }
    seen[id].push(items[i].rowIndex);
  }

  for (var key in seen) {
    if (Object.prototype.hasOwnProperty.call(seen, key) && seen[key].length > 1) {
      duplicates.push({ id: key, rows: seen[key] });
    }
  }

  return duplicates;
}

// ============================================================================
// PUBLIC — MENU ACTIONS
// ============================================================================

/**
 * Menu action: assigns ids to rows that are missing one.
 *
 * @return {Object} result envelope
 */
function opnameBackfillIds() {
  return guarded_('opnameBackfillIds', function () {
    return withLock_(function () {
      var sheet = getMainSheet_();

      // Count what needs fixing first, so an already-clean sheet reports cleanly.
      var items = readAllItems_(sheet);
      if (items.length === 0 && findLastContentRow_(sheet) < DATA_START_ROW) {
        return failResult_('NO_ITEMS', 'Belum ada item di sheet.');
      }

      var report = backfillIdsInSheet_(sheet);

      if (report.assigned === 0) {
        syncIdCounter_(readAllItems_(sheet));
        alertUser_('Id Item', 'Semua item sudah punya Id.\n\n' +
          'Id terakhir: ' + (readIdCounter_() < 0 ? '-' : padId_(readIdCounter_())));
        return okResult_({
          assigned: 0,
          message: 'Semua item sudah punya Id.'
        });
      }

      alertUser_('Id Item', report.assigned + ' item diberi Id baru:\n' +
        report.assignedIds.join(', ') + '\n\nId terakhir: ' + padId_(report.counterAfter));

      return okResult_({
        assigned: report.assigned,
        assignedIds: report.assignedIds,
        counterAfter: report.counterAfter,
        message: report.assigned + ' Id diberikan.'
      });
    });
  });
}

/**
 * Menu action: reports id health without changing anything.
 *
 * @return {Object} result envelope
 */
function opnameInspectIds() {
  return guarded_('opnameInspectIds', function () {
    var items = readAllItems_(getMainSheet_());
    var missing = 0;
    for (var i = 0; i < items.length; i++) {
      if (normalizeId_(items[i].id) === '') missing++;
    }

    var duplicates = findDuplicateIds_(items);
    var counter = readIdCounter_();

    var lines = [
      'Total item        : ' + items.length,
      'Punya Id          : ' + (items.length - missing),
      'Belum punya Id    : ' + missing,
      'Id duplikat       : ' + duplicates.length,
      '',
      'Id terakhir dipakai: ' + (counter < 0 ? '(belum ada)' : padId_(counter)),
      'Sisa kapasitas     : ' + remainingIdCapacity_() + ' dari ' + (ID_MAX + 1)
    ];

    if (duplicates.length > 0) {
      lines.push('');
      lines.push('⚠️ Id duplikat (harus diperbaiki manual):');
      for (var d = 0; d < Math.min(duplicates.length, 10); d++) {
        lines.push('  ' + duplicates[d].id + ' → baris ' + duplicates[d].rows.join(', '));
      }
    }

    if (missing > 0) {
      lines.push('');
      lines.push('Jalankan: ⚙️ Sistem ▸ 🔢 Isi Id yang Kosong');
    }

    alertUser_('Status Id Item', lines.join('\n'));

    return okResult_({
      total: items.length,
      missing: missing,
      duplicates: duplicates,
      lastIssued: counter < 0 ? '' : padId_(counter),
      remaining: remainingIdCapacity_()
    });
  });
}

/**
 * Checks whether both Main-Interface and Log-Interface have zero non-empty
 * data rows at or below DATA_START_ROW (row 6).
 *
 * @return {{clean: boolean, mainRows: number, logRows: number}}
 */
function checkSheetsCleanForIdReset_() {
  var mainBlock = readDataBlock_(getMainSheet_());
  var logBlock = readDataBlock_(getLogSheet_());

  var mainRows = 0;
  for (var i = 0; i < mainBlock.length; i++) {
    if (!isEmptyRowEntirely_(mainBlock[i])) mainRows++;
  }

  var logRows = 0;
  for (var j = 0; j < logBlock.length; j++) {
    if (!isEmptyRowEntirely_(logBlock[j])) logRows++;
  }

  return {
    clean: mainRows === 0 && logRows === 0,
    mainRows: mainRows,
    logRows: logRows
  };
}

/**
 * Resets the monotonic Id counter back to -1 so the next newly created item
 * starts at "00000". Strictly refuses unless BOTH Main-Interface and
 * Log-Interface are completely empty from row 6 downwards.
 *
 * @return {Object} result envelope
 */
function opnameResetIdCounter() {
  return guarded_('opnameResetIdCounter', function () {
    return withLock_(function () {
      var check = checkSheetsCleanForIdReset_();
      if (!check.clean) {
        var details = [];
        if (check.mainRows > 0) details.push(SHEET_MAIN + ': ' + check.mainRows + ' baris');
        if (check.logRows > 0) details.push(SHEET_LOG + ': ' + check.logRows + ' baris');
        return failResult_(
          'SHEET_NOT_CLEAN',
          'Counter Id hanya bisa direset saat sheet bersih (kosong dari baris ' +
            DATA_START_ROW + ' ke bawah). Data tersisa — ' + details.join(', ') +
            '. Kosongkan baris data di kedua sheet terlebih dahulu.'
        );
      }

      var prev = readIdCounter_();
      writeIdCounter_(-1);

      if (typeof clearPendingEdit_ === 'function') clearPendingEdit_();
      if (typeof clearAllPendingCreations_ === 'function') clearAllPendingCreations_();

      var nextId = padId_(ID_MIN);
      return okResult_({
        reset: true,
        previousCounter: prev < 0 ? '' : padId_(prev),
        nextId: nextId,
        remaining: remainingIdCapacity_(),
        message: 'Counter Id berhasil direset. Id berikutnya akan dimulai dari ' + nextId + '.'
      });
    });
  });
}

/**
 * Menu action: resets the Id counter to 00000 after verifying both sheets are
 * clean and receiving explicit operator confirmation.
 *
 * @return {Object} result envelope
 */
function opnameResetIdCounterPrompt() {
  return guarded_('opnameResetIdCounterPrompt', function () {
    var check = checkSheetsCleanForIdReset_();
    if (!check.clean) {
      var details = [];
      if (check.mainRows > 0) details.push('• ' + SHEET_MAIN + ': ' + check.mainRows + ' baris');
      if (check.logRows > 0) details.push('• ' + SHEET_LOG + ': ' + check.logRows + ' baris');
      var blockedMsg =
        'Counter Id tidak dapat direset karena masih ada data di baris ' + DATA_START_ROW + '+:\n\n' +
        details.join('\n') +
        '\n\nKosongkan seluruh baris data di kedua sheet terlebih dahulu.';
      alertUser_('Reset Counter Id Ditolak', blockedMsg);
      return failResult_('SHEET_NOT_CLEAN', blockedMsg);
    }

    var prev = readIdCounter_();
    var nextId = padId_(ID_MIN);
    var proceed = confirmUser_(
      'Reset Counter Id',
      'Reset counter Id ke awal (' + nextId + ')?\n\n' +
      'Id terakhir tercatat: ' + (prev < 0 ? '(belum ada)' : padId_(prev)) + '\n' +
      'Id berikutnya akan dimulai dari: ' + nextId
    );
    if (!proceed) return failResult_('CANCELLED', 'Dibatalkan.');

    var result = opnameResetIdCounter();
    if (result.success) {
      alertUser_('Reset Counter Id ✅', result.data.message);
    } else {
      alertUser_('Gagal', result.error.message);
    }
    return result;
  });
}
