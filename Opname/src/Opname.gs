/**
 * ============================================================================
 * OPNAME.gs — Core stock mutations.
 * ============================================================================
 *
 * This is the only module that changes quantities. Every public function here
 * follows the same five steps, in this order, and the order matters:
 *
 *   1. VALIDATE      — reject bad input before touching the sheet
 *   2. CLAIM TXN     — refuse a replayed submission
 *   3. LOCK          — serialise against concurrent operators
 *   4. RE-READ       — load fresh state INSIDE the lock (never trust a stale read)
 *   5. WRITE BOTH    — Main and Log in the same critical section
 *
 * Step 4 is the one that is easy to get wrong: the dialog shows the operator a
 * quantity that may be seconds old. The movement is applied to the quantity read
 * inside the lock, and the Log records the real resulting value.
 *
 * Every function returns the standard envelope and is safe to call from a menu,
 * a drawing button, or the editor's Run button.
 */

// ============================================================================
// SHARED TRANSACTION CORE
// ============================================================================

/**
 * Applies a quantity movement to one existing item.
 *
 * @param {Object} params
 * @param {string} params.key item identity key (preferred)
 * @param {*} [params.no] display number (alternative to key)
 * @param {*} params.qty raw operator input: "+3", "-2", "50"
 * @param {string} params.by operator name (required)
 * @param {string} [params.txnId] idempotency token
 * @param {string} [params.photo] base64 image payload
 * @param {string} [params.photoMime]
 * @param {string} [params.note] appended to Description
 * @return {Object} result envelope with the before/after state
 */
function applyMovementToItem_(params) {
  var input = params || {};

  // ---- 1. VALIDATE ------------------------------------------------------
  var operator = clampText_(input.by, 80);
  if (operator === '') {
    return failResult_('BY_REQUIRED', 'Nama penginput (kolom "By") wajib diisi.');
  }

  var parsed = parseQuantityInput(input.qty);
  if (!parsed.ok) {
    return failResult_('INVALID_QTY', parsed.error);
  }

  var txnId = resolveTxnId_(input.txnId);
  var photoPayload = input.photo;
  var photoMime = input.photoMime;

  // ---- 2. CLAIM TXN -----------------------------------------------------
  var claim = claimTxn_(txnId);
  if (!claim.claimed) {
    return failResult_('DUPLICATE_TXN',
      'Transaksi ini sudah pernah diproses sebelumnya. Data tidak diubah lagi.');
  }

  var wrote = false;

  try {
    // ---- 3 + 4 + 5 ------------------------------------------------------
    var outcome = withLock_(function () {
      var mainSheet = getMainSheet_();
      var items = readAllItems_(mainSheet);

      if (items.length === 0) {
        throwCoded_('NO_ITEMS', 'Belum ada item di ' + SHEET_MAIN + '.');
      }

      var item = null;

      // Id is the primary key: try it first.
      if (input.id !== undefined && input.id !== null && input.id !== '') {
        item = findItemById_(items, input.id);
      }
      // Backwards-compatible: the dialog sends "key", which is now the id.
      if (!item && input.key) {
        item = findItemById_(items, input.key);
      }
      // Display number is a convenience fallback for the native-prompt flow.
      if (!item && input.no !== undefined && input.no !== null && input.no !== '') {
        item = findItemByNo_(items, input.no);
      }

      if (!item) {
        throwCoded_('ITEM_NOT_FOUND',
          'Item tidak ditemukan. Mungkin sudah diubah oleh pengguna lain — muat ulang daftar.');
      }

      var beforeQty = item.qty;

      // Apply to the FRESH quantity read inside the lock.
      var applied = applyMovement_(beforeQty, parsed);

      // Photo: uploaded before the sheet write so a Drive failure aborts cleanly.
      var photo = resolvePhotoForTransaction_(
        photoPayload,
        item.foto,
        item.spesification,
        photoMime
      );
      if (!photo.ok) {
        throwCoded_('PHOTO_FAILED', photo.error);
      }

      var stamp = nowStamp_();

      item.qty = applied.newQty;
      item.status = resolveStatus_(applied.newQty, item.status);
      item.latestUpdate = stamp;
      item.by = operator;
      item.foto = photo.url;

      // Optional note appended to the description.
      var note = clampText_(input.note, 400);
      if (note !== '') {
        item.description = item.description === ''
          ? note
          : clampText_(item.description + ' | ' + note, 1000);
      }

      // Re-sort and renumber, then write Main in one batch.
      var ordered = renumberItems_(sortItems_(items));
      writeAllItems_(ordered, mainSheet);

      // Append exactly one Log row for this movement.
      var changeLabel = formatChangeLabel_(parsed.mode, parsed.value, applied.delta);
      var logEntry = buildLogEntry_(
        item, parsed, applied.delta, changeLabel, operator, stamp, photo.url
      );
      appendLogEntries_([logEntry]);

      wrote = true;

      return {
        item: serializeItem_(item),
        beforeQty: beforeQty,
        afterQty: applied.newQty,
        delta: applied.delta,
        clamped: applied.clamped,
        changeLabel: changeLabel,
        photoWarning: photo.warning,
        txnId: txnId
      };
    });

    rememberOperator_(operator);

    // A clamp is a legitimate outcome, not an error — but the operator must be
    // told, because they asked for something that could not fully happen.
    if (outcome.clamped) {
      outcome.warning = 'Stok sudah 0, tidak bisa dikurangi lagi. ' +
        'Perubahan tercatat sebagai ' + outcome.changeLabel + '.';
    }

    return okResult_(outcome);

  } catch (err) {
    // Only release the id if nothing was written; otherwise keep it claimed so
    // a retry cannot double-apply a movement that already landed.
    if (!wrote) {
      releaseTxn_(txnId);
    }
    var code = (err && err.code) ? err.code : 'ERROR';
    var message = (err && err.message) ? err.message : String(err);
    return failResult_(code, message);
  }
}

// ============================================================================
// PUBLIC — STOCK MOVEMENTS
// ============================================================================

/**
 * Public entry point: apply a movement. Used by the dialog bridge.
 *
 * @param {Object} params see applyMovementToItem_
 * @return {Object} result envelope
 */
function opnameApplyMovement(params) {
  return guarded_('opnameApplyMovement', function () {
    return applyMovementToItem_(params);
  });
}

/**
 * Menu / block action: stock IN.
 * Opens the large Opname modal pre-selected to ADD mode.
 *
 * @return {Object} result envelope
 */
function opnameAddStock() {
  return guarded_('opnameAddStock', function () {
    return opnameOpenDialog({ mode: 'ADD' });
  });
}

/**
 * Menu / block action: stock OUT.
 * Opens the large Opname modal pre-selected to REMOVE mode.
 *
 * @return {Object} result envelope
 */
function opnameRemoveStock() {
  return guarded_('opnameRemoveStock', function () {
    return opnameOpenDialog({ mode: 'REMOVE' });
  });
}

/**
 * Menu / block action: absolute correction (physical count).
 * Opens the large Opname modal pre-selected to SET mode.
 *
 * @return {Object} result envelope
 */
function opnameSetQty() {
  return guarded_('opnameSetQty', function () {
    return opnameOpenDialog({ mode: 'SET' });
  });
}

/**
 * Drives the native-prompt flow used by the menu actions.
 *
 * Native prompts are used instead of a dialog here so the functions work even
 * when a custom dialog cannot be shown (editor Run, macro, restricted context).
 * The rich dialog remains the primary UI via opnameOpenDialog().
 *
 * @param {string} mode ADD | REMOVE | SET
 * @return {Object} result envelope
 */
function runPromptedMovement_(mode) {
  // Finish any half-typed manual rows first so the search list is accurate.
  flushPendingEdit_();

  var items = readAllItems_();
  if (items.length === 0) {
    var createNow = confirmUser_(
      'Belum ada item',
      'Belum ada item di ' + SHEET_MAIN + '.\n\nDaftarkan item baru sekarang?'
    );
    if (createNow) return opnameOpenDialog({ mode: 'NEW' });
    return failResult_('NO_ITEMS', 'Belum ada item.');
  }

  var query = promptUser_(
    labelForMode_(mode),
    'Cari item (nama, kode material, lokasi, atau nomor):'
  );
  if (query === null) return failResult_('CANCELLED', 'Dibatalkan.');
  if (collapseWhitespace_(query) === '') {
    return failResult_('EMPTY_QUERY', 'Pencarian tidak boleh kosong.');
  }

  var matches = searchItems_(items, query, SEARCH_MAX_LIMIT);

  if (matches.length === 0) {
    var register = confirmUser_(
      'Tidak ditemukan',
      'Tidak ada item cocok dengan "' + query + '".\n\nDaftarkan sebagai item baru?'
    );
    if (register) {
      // Open the registration form pre-filled. addItemCore_ needs Lokasi and Qty,
      // which a native prompt flow cannot collect in one step.
      return opnameOpenDialog({ mode: 'NEW', prefill: query });
    }
    return failResult_('NOT_FOUND', 'Item tidak ditemukan.');
  }

  var chosen;
  if (matches.length === 1) {
    chosen = matches[0];
  } else {
    // Show the top few matches as a numbered list — native prompt, no dialog.
    var preview = matches.slice(0, 12);
    var lines = [];
    for (var i = 0; i < preview.length; i++) {
      lines.push((i + 1) + '. ' + preview[i].spesification +
        '  [' + preview[i].lokasi + ']  qty ' + formatNumber_(preview[i].qty) +
        ' ' + preview[i].uom);
    }
    lines.push('');
    lines.push('Ketik nomor pilihan (1-' + preview.length + '):');

    var picked = promptUser_(labelForMode_(mode) + ' — pilih item', lines.join('\n'));
    if (picked === null) return failResult_('CANCELLED', 'Dibatalkan.');

    var index = toNumber_(picked);
    if (index === null || index < 1 || index > preview.length) {
      return failResult_('INVALID_SELECTION', 'Pilihan tidak valid.');
    }
    chosen = preview[index - 1];
  }

  var qtyPrompt = promptForQuantity_(mode, chosen);
  if (qtyPrompt === null) return failResult_('CANCELLED', 'Dibatalkan.');

  var operator = promptForOperator_();
  if (operator === null) return failResult_('CANCELLED', 'Dibatalkan.');

  var result = applyMovementToItem_({
    key: chosen.key,
    qty: qtyPrompt,
    by: operator,
    txnId: 'menu-' + randomToken_(10)
  });

  reportResult_(result);
  return result;
}

/**
 * Human label for a movement mode.
 *
 * @param {string} mode
 * @return {string}
 */
function labelForMode_(mode) {
  if (mode === 'ADD') return '➕ Stok Masuk';
  if (mode === 'REMOVE') return '➖ Stok Keluar';
  return '✏️ Set Qty (Koreksi)';
}

/**
 * Asks for the quantity, pre-filled with a sensible default.
 *
 * @param {string} mode
 * @param {Object} item
 * @return {string|null} null when cancelled
 */
function promptForQuantity_(mode, item) {
  var hint;
  if (mode === 'ADD') {
    hint = 'Jumlah masuk (contoh: 3 atau +3):';
  } else if (mode === 'REMOVE') {
    hint = 'Jumlah keluar (contoh: 2 atau -2):';
  } else {
    hint = 'Jumlah fisik hasil hitung (contoh: 50):';
  }

  var context = item.spesification + '\n' +
    'Lokasi: ' + item.lokasi + '\n' +
    'Qty sekarang: ' + formatNumber_(item.qty) + ' ' + item.uom + '\n\n' + hint;

  var raw = promptUser_('Jumlah — ' + item.spesification, context);
  if (raw === null) return null;

  // Normalise a bare number into the mode's natural sign so the operator does
  // not have to remember which prefix each menu item expects.
  var text = collapseWhitespace_(raw);
  if (mode === 'ADD' && /^\d/.test(text)) return '+' + text;
  if (mode === 'REMOVE' && /^\d/.test(text)) return '-' + text;
  return text;
}

/**
 * Asks for the operator name.
 *
 * The field starts EMPTY on purpose. Previously-used names are listed in the
 * prompt text as a memory aid, but nothing is pre-filled: attribution is the
 * operator's own statement, and a default value would be accepted by reflex on a
 * shared terminal, silently crediting the wrong person.
 *
 * @return {string|null} null when cancelled
 */
function promptForOperator_() {
  var recent = getRecentOperators_();

  var message = 'Nama penginput (wajib diisi):';
  if (recent.length > 0) {
    message += '\n\nNama yang pernah dipakai:\n  ' + recent.join('\n  ');
  }

  // No default value — the operator must type a name.
  var raw = promptUser_('Nama Penginput', message, '');
  if (raw === null) return null;

  var name = clampText_(raw, 80);
  if (name === '') return null;
  return name;
}

/**
 * Thin wrapper around ui.prompt that returns null when unavailable/cancelled.
 *
 * @param {string} title
 * @param {string} message
 * @param {string=} defaultValue
 * @return {string|null}
 */
function promptUser_(title, message, defaultValue) {
  try {
    var ui = SpreadsheetApp.getUi();
    var response = ui.prompt(
      title,
      message,
      defaultValue === undefined ? ui.ButtonSet.OK_CANCEL : ui.ButtonSet.OK_CANCEL
    );
    if (response.getSelectedButton() !== ui.Button.OK) return null;
    return response.getResponseText();
  } catch (err) {
    console.log('[' + title + '] ' + message);
    return null;
  }
}

/**
 * Shows the outcome of a native-prompt flow to the user.
 *
 * @param {Object} result envelope
 */
function reportResult_(result) {
  if (!result) return;

  if (!result.success) {
    var err = result.error || {};
    alertUser_('Gagal', err.message || 'Terjadi kesalahan.');
    return;
  }

  var data = result.data || {};
  var lines = [
    (data.item ? data.item.spesification : 'Item') + '',
    'Lokasi: ' + (data.item ? data.item.lokasi : '-'),
    '',
    'Sebelum : ' + formatNumber_(data.beforeQty) + ' ' + (data.item ? data.item.uom : ''),
    'Sesudah : ' + formatNumber_(data.afterQty) + ' ' + (data.item ? data.item.uom : ''),
    'Perubahan: ' + data.changeLabel,
    'Status  : ' + statusLabel_(data.item ? data.item.status : '')
  ];

  if (data.warning) {
    lines.push('');
    lines.push('⚠️ ' + data.warning);
  }
  if (data.photoWarning) {
    lines.push('');
    lines.push('⚠️ ' + data.photoWarning);
  }

  alertUser_('Berhasil', lines.join('\n'));
}

// ============================================================================
// PUBLIC — ITEM REGISTRATION
// ============================================================================

/**
 * Registers a new item.
 *
 * TWO CALLING CONVENTIONS, one function:
 *
 *   opnameAddItem()                 — no arguments. This is the menu / drawing
 *                                     button form: opens the dialog in "new
 *                                     item" mode so the operator can fill in
 *                                     every field and pick a photo.
 *
 *   opnameAddItem({...})            — full payload. Used by the dialog bridge
 *                                     (via apiAddItem) and by tests, which
 *                                     apply the rules directly.
 *
 * The distinction is deliberate: a menu item cannot collect Lokasi or Qty, so
 * calling the core with an empty payload would just fail validation. Opening
 * the form is the only useful behaviour there.
 *
 * @param {Object=} params optional direct-call payload
 * @return {Object} result envelope
 */
function opnameAddItem(params) {
  return guarded_('opnameAddItem', function () {
    var input = params || {};

    // Menu / button form: no fields supplied -> open the dialog instead.
    var hasPayload = collapseWhitespace_(input.spesification) !== '' ||
      collapseWhitespace_(input.lokasi) !== '' ||
      collapseWhitespace_(input.by) !== '' ||
      (input.qty !== undefined && input.qty !== null && input.qty !== '');

    if (!hasPayload) {
      return opnameOpenDialog({ mode: 'NEW' });
    }

    return addItemCore_(input);
  });
}

/**
 * Core of item registration, separated so it is unit-testable.
 *
 * @param {Object} input
 * @return {Object} result envelope
 */
function addItemCore_(input) {
  // ---- 1. VALIDATE ------------------------------------------------------
  var lokasi = clampText_(input.lokasi, 120);
  var spesification = clampText_(input.spesification, 300);
  var kodeMaterial = normalizeKodeMaterial_(clampText_(input.kodeMaterial, 120));
  var uom = normalizeUom_(clampText_(input.uom, 30));
  var description = clampText_(input.description, 1000);
  var operator = clampText_(input.by, 80);

  if (spesification === '') {
    return failResult_('SPEC_REQUIRED', 'Nama / Spesification barang wajib diisi.');
  }
  if (lokasi === '') {
    return failResult_('LOKASI_REQUIRED', 'Lokasi (rak) wajib diisi.');
  }
  if (operator === '') {
    return failResult_('BY_REQUIRED', 'Nama penginput (kolom "By") wajib diisi.');
  }

  var qtyValue = toNumber_(input.qty);
  if (qtyValue === null) {
    return failResult_('INVALID_QTY', 'Qty awal harus berupa angka.');
  }
  if (qtyValue < 0) {
    return failResult_('INVALID_QTY', 'Qty awal tidak boleh negatif.');
  }

  var txnId = resolveTxnId_(input.txnId);

  // ---- 2. CLAIM TXN -----------------------------------------------------
  var claim = claimTxn_(txnId);
  if (!claim.claimed) {
    return failResult_('DUPLICATE_TXN',
      'Transaksi ini sudah pernah diproses sebelumnya. Item tidak ditambahkan lagi.');
  }

  var wrote = false;

  try {
    var outcome = withLock_(function () {
      var mainSheet = getMainSheet_();
      var items = readAllItems_(mainSheet);

      // ── Allocate the id ───────────────────────────────────────────────
      // Id is the primary key and is ALWAYS assigned by the script, never typed.
      // The counter is seeded from existing rows, so this is safe on a sheet that
      // already has ids.
      var newId;
      try {
        newId = allocateId_(items);
      } catch (idErr) {
        throwCoded_((idErr && idErr.code) ? idErr.code : 'ID_EXHAUSTED',
          (idErr && idErr.message) ? idErr.message : ID_EXHAUSTED_MESSAGE);
      }

      // A freshly allocated id is by construction unique, so the old
      // duplicate-identity guard is gone. Two items may legitimately share
      // Lokasi + Kode + Spesification; their Ids differ.

      // Photo before the write, so a Drive failure aborts cleanly.
      var photo = resolvePhotoForTransaction_(
        input.photo, '', spesification, input.photoMime
      );
      if (!photo.ok) {
        throwCoded_('PHOTO_FAILED', photo.error);
      }

      var stamp = nowStamp_();

      var item = {
        no: '',
        id: newId,
        lokasi: lokasi,
        kodeMaterial: kodeMaterial,
        spesification: spesification,
        status: statusFromQty_(qtyValue),
        qty: qtyValue,
        uom: uom,
        description: description,
        latestUpdate: stamp,
        by: operator,
        foto: photo.url,
        key: buildItemKey_(newId)
      };

      items.push(item);

      var ordered = renumberItems_(sortItems_(items));
      writeAllItems_(ordered, mainSheet);

      var logEntry = buildCreateLogEntry_(item, operator, stamp, photo.url);
      appendLogEntries_([logEntry]);

      wrote = true;

      // Find where the new item landed after sorting, for the confirmation.
      var placed = findItemById_(ordered, newId);

      return {
        item: serializeItem_(placed || item),
        placedAtRow: placed ? placed.rowIndex : null,
        photoWarning: photo.warning,
        txnId: txnId
      };
    });

    rememberOperator_(operator);
    return okResult_(outcome);

  } catch (err) {
    if (!wrote) {
      releaseTxn_(txnId);
    }
    var code = (err && err.code) ? err.code : 'ERROR';
    var message = (err && err.message) ? err.message : String(err);
    return failResult_(code, message);
  }
}

// ============================================================================
// PUBLIC — MAINTENANCE
// ============================================================================

/**
 * Re-sorts Main-Interface according to the stored mode and renumbers column A.
 * The Log is untouched by design.
 *
 * @return {Object} result envelope
 */
function opnameSortMain() {
  return guarded_('opnameSortMain', function () {
    return withLock_(function () {
      var mainSheet = getMainSheet_();
      var items = readAllItems_(mainSheet);
      if (items.length === 0) {
        return failResult_('NO_ITEMS', 'Belum ada item untuk diurutkan.');
      }

      var ordered = renumberItems_(sortItems_(items));
      writeAllItems_(ordered, mainSheet);

      return okResult_({
        mode: getSortMode_(),
        count: ordered.length,
        message: 'Main-Interface diurutkan (' + getSortMode_() + '), ' +
          ordered.length + ' item. Log tidak diubah.'
      });
    });
  });
}

/**
 * Recomputes the Status column for every item.
 *
 * Manual "bad" flags are preserved — this function only fixes rows whose status
 * no longer agrees with their quantity.
 *
 * @return {Object} result envelope
 */
function opnameRefreshStatus() {
  return guarded_('opnameRefreshStatus', function () {
    return withLock_(function () {
      var mainSheet = getMainSheet_();
      var items = readAllItems_(mainSheet);

      if (items.length === 0) {
        return failResult_('NO_ITEMS', 'Belum ada item.');
      }

      var changed = 0;
      for (var i = 0; i < items.length; i++) {
        var next = resolveStatus_(items[i].qty, items[i].status);
        if (next !== items[i].status) {
          items[i].status = next;
          changed++;
        }
      }

      if (changed > 0) {
        var ordered = renumberItems_(sortItems_(items));
        writeAllItems_(ordered, mainSheet);
      }

      return okResult_({
        total: items.length,
        changed: changed,
        message: changed === 0
          ? 'Semua status sudah sesuai.'
          : changed + ' status diperbarui dari ' + items.length + ' item.'
      });
    });
  });
}

/**
 * Sets or clears the manual "bad" (rusak) flag on one item.
 *
 * This is the ONLY way "bad" is written, and the only way it is removed.
 *
 * @param {Object} params {key|no, by, bad (boolean), txnId?}
 * @return {Object} result envelope
 */
function opnameSetBadFlag(params) {
  return guarded_('opnameSetBadFlag', function () {
    var input = params || {};
    var operator = clampText_(input.by, 80);
    if (operator === '') {
      return failResult_('BY_REQUIRED', 'Nama penginput wajib diisi.');
    }

    var wantBad = input.bad === true || String(input.bad).toLowerCase() === 'true';

    return withLock_(function () {
      var mainSheet = getMainSheet_();
      var items = readAllItems_(mainSheet);
      var item = input.id
        ? findItemById_(items, input.id)
        : (input.key
          ? findItemById_(items, input.key)
          : findItemByNo_(items, input.no));

      if (!item) {
        return failResult_('ITEM_NOT_FOUND', 'Item tidak ditemukan.');
      }

      var nextStatus = wantBad ? STATUS_BAD : statusFromQty_(item.qty);
      if (nextStatus === item.status) {
        return okResult_({
          changed: false,
          item: serializeItem_(item),
          message: 'Status sudah ' + statusLabel_(nextStatus) + '.'
        });
      }

      item.status = nextStatus;
      item.latestUpdate = nowStamp_();
      item.by = operator;

      var ordered = renumberItems_(sortItems_(items));
      writeAllItems_(ordered, mainSheet);

      var placed = findItemById_(ordered, item.id);

      return okResult_({
        changed: true,
        item: serializeItem_(placed || item),
        message: 'Status diubah menjadi ' + statusLabel_(nextStatus) + '.'
      });
    });
  });
}
