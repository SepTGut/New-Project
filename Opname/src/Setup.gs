/**
 * ============================================================================
 * SETUP.gs — First-run validation and environment bootstrap.
 * ============================================================================
 *
 * opnameSetup() is the single "is everything wired correctly?" entry point.
 * It is READ-ONLY by default: it reports problems and never silently rewrites
 * your sheet. Repair happens only when you explicitly pass repair = true.
 */

/**
 * Validates the workbook, bootstraps the photo folder, and reports status.
 *
 * @param {boolean=} repair when true, rewrites row 5 of a sheet whose headers
 *                          do not match the expected list
 * @return {Object} result envelope
 */
function opnameSetup(repair) {
  return guarded_('opnameSetup', function () {
    var doRepair = repair === true || String(repair).toLowerCase() === 'true';
    var lines = [];
    var problems = [];

    // ── 1. Spreadsheet reachable ─────────────────────────────────────────
    var book;
    try {
      book = getBook_();
      lines.push('✅ Spreadsheet: "' + book.getName() + '"');
    } catch (err) {
      return failResult_('NO_SPREADSHEET', err.message);
    }

    // ── 2. Both sheets exist ─────────────────────────────────────────────
    var main = book.getSheetByName(SHEET_MAIN);
    var log = book.getSheetByName(SHEET_LOG);

    if (main) {
      lines.push('✅ Sheet "' + SHEET_MAIN + '" ditemukan.');
    } else {
      problems.push('❌ Sheet "' + SHEET_MAIN + '" tidak ditemukan.');
    }
    if (log) {
      lines.push('✅ Sheet "' + SHEET_LOG + '" ditemukan.');
    } else {
      problems.push('❌ Sheet "' + SHEET_LOG + '" tidak ditemukan.');
    }

    if (!main || !log) {
      var missingMsg = problems.join('\n') +
        '\n\nSheet yang ada: ' +
        book.getSheets().map(function (s) { return '"' + s.getName() + '"'; }).join(', ');
      alertUser_('Setup Gagal', missingMsg);
      return failResult_('SHEET_NOT_FOUND', missingMsg);
    }

    // ── 3. Header validation ─────────────────────────────────────────────
    var report = inspectSchema_();

    if (report.main.ok) {
      lines.push('✅ Header ' + SHEET_MAIN + ' sesuai (baris ' + HEADER_ROW + ').');
    } else {
      var mainDetail = report.main.mismatches.map(function (m) {
        return '   ' + m.letter + ': diharapkan "' + m.expected + '", ditemukan "' + m.actual + '"';
      }).join('\n');
      problems.push('⚠️ Header ' + SHEET_MAIN + ' tidak sesuai:\n' + mainDetail);

      if (doRepair) {
        repairHeaderRow_(main, EXPECTED_HEADERS_MAIN);
        lines.push('🔧 Header ' + SHEET_MAIN + ' diperbaiki.');
      }
    }

    if (report.log.ok) {
      lines.push('✅ Header ' + SHEET_LOG + ' sesuai (baris ' + HEADER_ROW + ').');
    } else {
      var logDetail = report.log.mismatches.map(function (m) {
        return '   ' + m.letter + ': diharapkan "' + m.expected + '", ditemukan "' + m.actual + '"';
      }).join('\n');
      problems.push('⚠️ Header ' + SHEET_LOG + ' tidak sesuai:\n' + logDetail);

      if (doRepair) {
        repairHeaderRow_(log, EXPECTED_HEADERS_LOG);
        lines.push('🔧 Header ' + SHEET_LOG + ' diperbaiki.');
      }
    }

    // ── 4. Data geometry ─────────────────────────────────────────────────
    var items = [];
    try {
      items = readAllItems_();
      lines.push('✅ Item terdaftar: ' + items.length);
    } catch (err) {
      problems.push('❌ Gagal membaca item: ' + err.message);
    }

    var logCount = 0;
    try {
      logCount = readAllLogEntries_().length;
      lines.push('✅ Baris log: ' + logCount);
    } catch (err) {
      problems.push('❌ Gagal membaca log: ' + err.message);
    }

    // ── 4b. Item id health ───────────────────────────────────────────────
    // Id is the primary key, so a missing or duplicated id is a real problem —
    // not cosmetic. Reported here, repaired only on request.
    try {
      var missingIds = 0;
      for (var mi = 0; mi < items.length; mi++) {
        if (normalizeId_(items[mi].id) === '') missingIds++;
      }

      var duplicateIds = findDuplicateIds_(items);
      var lastIssued = readIdCounter_();

      if (items.length === 0) {
        lines.push('ℹ️ Belum ada item, belum ada Id yang dipakai.');
      } else if (missingIds > 0) {
        problems.push('⚠️ ' + missingIds + ' item belum punya Id. ' +
          'Jalankan ⚙️ Sistem ▸ 🔢 Isi Id yang Kosong.');
      } else if (duplicateIds.length > 0) {
        problems.push('❌ Ada ' + duplicateIds.length + ' Id duplikat — ini harus diperbaiki manual: ' +
          duplicateIds.slice(0, 5).map(function (d) {
            return d.id + ' (baris ' + d.rows.join(', ') + ')';
          }).join('; '));
      } else {
        lines.push('✅ Semua ' + items.length + ' item punya Id unik.');
      }

      lines.push('ℹ️ Id terakhir: ' +
        (lastIssued < 0 ? '(belum ada)' : padId_(lastIssued)) +
        ' · sisa kapasitas ' + remainingIdCapacity_() + '/' + (ID_MAX + 1));
    } catch (err) {
      problems.push('⚠️ Gagal memeriksa Id: ' + err.message);
    }

    // ── 5. Protected zone check ──────────────────────────────────────────
    // Rows 1-4 must remain untouched. We only report, never modify.
    try {
      var bannerCell = main.getRange('A1').getValue();
      if (collapseWhitespace_(bannerCell) !== '') {
        lines.push('✅ Baris 1–4 (banner & FIND) utuh.');
      } else {
        problems.push('⚠️ Sel A1 kosong — banner judul mungkin terhapus.');
      }
    } catch (err) {
      // Non-fatal.
    }

    // ── 6. Photo folder ──────────────────────────────────────────────────
    var folder = describePhotoFolder_();
    if (folder.ok) {
      lines.push('✅ Folder foto: "' + folder.name + '"');
      lines.push('   ' + folder.url);
    } else {
      problems.push('⚠️ Folder foto belum bisa dipakai: ' + folder.error);
    }

    // ── 6b. Manual typing (onEdit) ───────────────────────────────────────
    var manualOn = isManualEditEnabled_();
    lines.push((manualOn ? '✅' : '⏸') + ' Input manual langsung di sheet: ' +
      (manualOn ? 'aktif' : 'nonaktif'));

    if (manualOn) {
      var hasEditTrigger = false;
      try {
        var triggers = ScriptApp.getProjectTriggers();
        for (var t = 0; t < triggers.length; t++) {
          if (triggers[t].getHandlerFunction() === 'onEdit') {
            hasEditTrigger = true;
            break;
          }
        }
      } catch (triggerErr) {
        // getProjectTriggers needs authorisation; a simple onEdit needs none,
        // so a failure here is informational only.
      }

      // A simple onEdit needs no installed trigger at all. An INSTALLED trigger
      // is only required for actions a simple trigger cannot perform (Drive,
      // dialogs). We mention it so the behaviour is not a surprise.
      lines.push(hasEditTrigger
        ? '   ℹ️ Trigger onEdit terpasang (installed).'
        : '   ℹ️ Memakai simple trigger onEdit — tidak perlu dipasang manual.');
      lines.push('   ℹ️ Qty manual dicatat ke Log: ' + (shouldLogManualQty_() ? 'ya' : 'tidak'));
    }

    // ── 7. Script properties ─────────────────────────────────────────────
    setScriptProp_(PROP_LAST_SETUP_AT, nowStamp_());
    lines.push('ℹ️ Mode urutan: ' + getSortMode_());
    lines.push('ℹ️ Batas status low: < ' + LOW_THRESHOLD);
    lines.push('ℹ️ Setup terakhir: ' + nowStamp_());

    // ── 8. Report ────────────────────────────────────────────────────────
    var ok = problems.length === 0;
    var title = ok ? 'Setup Selesai ✅' : 'Setup Selesai dengan Catatan ⚠️';

    var full = lines.join('\n');
    if (!ok) {
      full += '\n\n────────────────────\nMASALAH:\n' + problems.join('\n');
      if (!doRepair && (report.main.mismatches.length || report.log.mismatches.length)) {
        full += '\n\nJalankan ulang dengan perbaikan header:\nopnameSetup(true)';
      }
    }

    alertUser_(title, full);

    return okResult_({
      ok: ok,
      itemCount: items.length,
      logCount: logCount,
      mainHeadersOk: report.main.ok,
      logHeadersOk: report.log.ok,
      repaired: doRepair,
      photoFolder: folder,
      sortMode: getSortMode_(),
      problems: problems,
      report: full
    });
  });
}

/**
 * Menu action: shows which Drive folder photos are being saved to, and offers
 * to open it. Kept separate so the operator can verify the destination without
 * running a full setup.
 *
 * @return {Object} result envelope
 */
function opnameShowPhotoFolder() {
  return guarded_('opnameShowPhotoFolder', function () {
    var folder = describePhotoFolder_();

    if (!folder.ok) {
      alertUser_('Folder Foto', 'Folder foto belum bisa dipakai:\n\n' + folder.error);
      return failResult_('DRIVE_UNAVAILABLE', folder.error);
    }

    var lines = [
      'Folder  : ' + folder.name,
      'Folder ID: ' + folder.id,
      '',
      'Semua foto bukti opname disimpan di folder ini.',
      'Buka link berikut untuk melihat isinya:',
      folder.url
    ];

    var open = confirmUser_('Folder Foto', lines.join('\n') + '\n\nBuka folder sekarang?');

    if (open) {
      var html = HtmlService.createHtmlOutput(
        '<p style="font-family:sans-serif;font-size:13px;">Membuka folder…</p>' +
        '<script>window.open(' + JSON.stringify(folder.url) + ', "_blank");' +
        'setTimeout(function(){google.script.host.close();}, 900);</script>'
      ).setWidth(300).setHeight(90);

      try {
        SpreadsheetApp.getUi().showModalDialog(html, 'Membuka Folder');
      } catch (err) {
        // Opening from the editor has no UI; the URL is in the result anyway.
      }
    }

    return okResult_(folder);
  });
}

/**
 * Resets the remembered operator-name list. Small utility for a shared terminal
 * where the dropdown has accumulated names that are no longer relevant.
 *
 * @return {Object} result envelope
 */
function opnameClearRecentOperators() {
  return guarded_('opnameClearRecentOperators', function () {
    var ok = confirmUser_('Hapus Riwayat Nama',
      'Hapus daftar nama penginput yang tersimpan di dialog?');
    if (!ok) return failResult_('CANCELLED', 'Dibatalkan.');

    try {
      PropertiesService.getDocumentProperties().deleteProperty(RECENT_OPERATORS_KEY);
    } catch (err) {
      return failResult_('ERROR', 'Gagal menghapus: ' + err.message);
    }

    return okResult_({ message: 'Riwayat nama penginput dihapus.' });
  });
}

/**
 * Sets the Main-Interface sort mode.
 *
 * @param {string} mode 'SPEC' or 'INSERTION'
 * @return {Object} result envelope
 */
function opnameSetSortMode(mode) {
  return guarded_('opnameSetSortMode', function () {
    var stored;
    try {
      stored = setSortMode_(mode);
    } catch (err) {
      return failResult_('INVALID_MODE', err.message);
    }
    return okResult_({
      mode: stored,
      message: 'Mode urutan diset ke ' + stored + '. Jalankan 🔃 Urutkan untuk menerapkan.'
    });
  });
}

/**
 * NOTE: opnameSetManualEdit and opnameSetLogManualQty live in ManualEdit.gs,
 * next to the code that reads those flags. The pure test suite loads
 * ManualEdit.gs without Setup.gs, so putting them here would make them
 * untestable.
 */
