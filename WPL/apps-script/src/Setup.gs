/**
 * ============================================================================
 * Setup.gs — One-time initialisation, sheet verification & health check.
 * ============================================================================
 */

/**
 * Ensures all 6 sheets exist, formats Laporan, hides internal tabs, checks
 * the Drive photo folder, and reports Master link status. Idempotent.
 *
 * @return {Object} {ok, data, code, message}
 */
function wplSetup(silent) {
  return guarded_(function () {
    var steps = [];

    function runStep(name, fn) {
      try {
        steps.push({ name: name, ok: true, detail: String(fn()) });
      } catch (err) {
        steps.push({ name: name, ok: false, detail: (err && err.message) || String(err) });
      }
    }

    runStep('Format Laporan', function () {
      return formatLaporan();
    });

    runStep('Sheet Catatan', function () {
      return writeCatatan();
    });

    runStep('Sheet pendukung', function () {
      var mst = masterSheet_();
      // Non-destructively upgrade legacy 5-col Master header (F3:H3) without touching data rows
      if (mst.getLastRow() >= MASTER_HDR_ROW &&
          collapseWhitespace_(mst.getRange(MASTER_HDR_ROW, MCOL.ID_TITIK).getValue()) === 'ID Titik' &&
          collapseWhitespace_(mst.getRange(MASTER_HDR_ROW, MCOL.TARGET).getValue()) === '') {
        var extHdr = mst.getRange(MASTER_HDR_ROW, MCOL.TARGET, 1, 3);
        extHdr.setValues([['Target', 'Satuan', 'Aktif']])
          .setBackground(PAL.header).setFontColor('#FFFFFF').setFontWeight('bold')
          .setFontFamily('Arial').setFontSize(10)
          .setHorizontalAlignment('center').setVerticalAlignment('center');
        extHdr.setBorder(true, true, true, true, true, true, PAL.hdrBorder, SpreadsheetApp.BorderStyle.SOLID);
        mst.setColumnWidth(MCOL.TARGET, 80);
        mst.setColumnWidth(MCOL.SATUAN, 90);
        mst.setColumnWidth(MCOL.AKTIF, 70);
      }
      operatorSheet_();
      pekerjaanSheet_();
      auditSheet_();
      return 'Master, Operator, _Pekerjaan, _Audit siap';
    });

    runStep('Sembunyikan sheet internal', function () {
      var ss = ss_();
      var hidden = [];
      [SH_PEKERJAAN, SH_AUDIT].forEach(function (n) {
        var sh = ss.getSheetByName(n);
        if (sh && !sh.isSheetHidden()) {
          sh.hideSheet();
          hidden.push(n);
        }
      });
      return hidden.length ? 'disembunyikan: ' + hidden.join(', ') : 'sudah tersembunyi';
    });

    runStep('Folder foto Drive', function () {
      var d = describePhotoFolder_();
      if (!d.ok) throw new Error(d.error);
      return d.name + ' (' + d.url + ')';
    });

    runStep('Status Master Data (Link)', function () {
      var cfg = getMasterConfig_();
      var m = loadMaster_();
      if (m.all.length > 0) {
        return m.active.length + ' titik aktif dari ' + m.gedung.length + ' gedung' +
          (cfg.url ? ' (link tersambung)' : '');
      }
      return cfg.url
        ? 'Link tersimpan (' + cfg.url + ') — jalankan Sync Master'
        : 'Belum ada link Master (buka menu WPL -> Master Data -> Hubungkan & Sync Master)';
    });

    var ok = true;
    var lines = [];
    for (var i = 0; i < steps.length; i++) {
      if (!steps[i].ok) ok = false;
      lines.push((steps[i].ok ? '[OK]   ' : '[GAGAL] ') + steps[i].name + ': ' + steps[i].detail);
    }
    var report = lines.join('\n');
    Logger.log(report);
    if (!silent) alertUser_(ok ? 'Setup WPL Selesai' : 'Setup WPL Perlu Perhatian', report);
    return { ok: ok, report: report, steps: steps };
  })();
}

/** Backwards-compatible alias for setupAll(). */
function setupAll(silent) {
  return wplSetup(silent);
}

/**
 * Authoritative workbook health check (single implementation in Setup.gs).
 * Verifies integrity seal, all 6 sheets, 17 Laporan headers, freeze, filter,
 * validations, Master uniqueness, and Drive photo folder.
 *
 * @param {boolean=} silent suppress UI alert when called programmatically
 * @return {Object} result envelope
 */
function wplHealthCheck(silent) {
  return guarded_(function () {
    var checks = [];
    function add(name, ok, detail) {
      checks.push({ name: name, ok: !!ok, detail: String(detail || '') });
    }

    add('Segel integritas', verifyAppSignature(), 'About & system seal valid');

    var ss = ss_();
    [SH_LAPORAN, SH_MASTER, SH_OPERATOR, SH_CATATAN, SH_PEKERJAAN, SH_AUDIT].forEach(function (n) {
      add('Sheet ' + n, !!ss.getSheetByName(n), ss.getSheetByName(n) ? 'ada' : 'hilang');
    });

    var lap = ss.getSheetByName(SH_LAPORAN);
    if (lap) {
      var got = lap.getRange(HDR_ROW, 1, 1, NCOLS).getValues()[0];
      var diff = [];
      for (var i = 0; i < NCOLS; i++) {
        if (String(got[i]).trim() !== String(HEADERS[i]).trim()) diff.push(HEADERS[i] + '!=' + got[i]);
      }
      add('Header 17 kolom', diff.length === 0, diff.length ? diff.join(', ') : 'cocok');
      add('Freeze row ' + HDR_ROW, lap.getFrozenRows() === HDR_ROW, lap.getFrozenRows());
      add('Filter aktif', !!lap.getFilter(), lap.getFilter() ? 'ada' : 'tidak');
      add('Dropdown Job', !!lap.getRange(DATA_START, COL.JOB).getDataValidation());
      add('Dropdown Status', !!lap.getRange(DATA_START, COL.STATUS_PERDAY).getDataValidation());
      add('Validasi Progres', !!lap.getRange(DATA_START, COL.PROGRES).getDataValidation());
    }

    var master = loadMaster_();
    if (master.all.length > 0) {
      add('Master tersinkron', true,
        master.all.length + ' titik (' + master.active.length + ' aktif, ' + master.gedung.length + ' gedung)');
      var mstSh = ss.getSheetByName(SH_MASTER);
      var nRows = Math.max(mstSh.getLastRow() - MASTER_HDR_ROW, 0);
      var rawIds = mstSh.getRange(MASTER_DATA_START, MCOL.ID_TITIK, nRows, 1).getValues();
      var uniq = {};
      for (var k = 0; k < rawIds.length; k++) {
        var id = collapseWhitespace_(rawIds[k][0]);
        if (id) uniq[id] = true;
      }
      add('Master ID unik', Object.keys(uniq).length === master.all.length,
          Object.keys(uniq).length + ' / ' + master.all.length);
    } else {
      add('Master tersinkron', false, 'Kosong — hubungkan link Master Data di menu WPL');
    }

    var photoStatus = describePhotoFolder_();
    add('Folder foto Drive', photoStatus.ok, photoStatus.ok ? photoStatus.name : photoStatus.error);

    var ok = true;
    var lines = [];
    for (var j = 0; j < checks.length; j++) {
      if (!checks[j].ok) ok = false;
      lines.push((checks[j].ok ? '[OK]   ' : '[GAGAL] ') + checks[j].name +
                 (checks[j].detail ? ': ' + checks[j].detail : ''));
    }
    var report = lines.join('\n');
    Logger.log(report);
    if (!silent) alertUser_(ok ? 'Health Check: Semua OK' : 'Health Check: Ada Catatan', report);
    return { ok: ok, report: report, checks: checks };
  })();
}

/** Backwards-compatible alias for healthCheck(). */
function healthCheck(silent) {
  return wplHealthCheck(silent);
}
