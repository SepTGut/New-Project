/**
 * ============================================================================
 * Dialogs.gs — Server-side modal openers, FIND handler & client RPC bridges.
 * ============================================================================
 *
 * All HTML dialogs never touch the spreadsheet directly; they invoke api*
 * functions here, which delegate to Service.gs (integrity-locked + enveloped).
 *
 * Zero-argument public openers (wplOpenReportDialog, wplNewReport,
 * wplContinueReport, wplOpenRekap, wplOpenMasterSync, wplFind, wplFormat,
 * wplAbout) can be assigned directly to Sheet drawings or called from the menu.
 */

/**
 * Lets HTML templates include shared fragments like Styles.
 * @param {string} filename
 * @return {string}
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ============================================================================
// DIALOG OPENERS
// ============================================================================

/**
 * Opens the guided Progress Report modal (2x enlarged Warm Stone & Ivory).
 * @param {Object=} options {mode: 'NEW'|'CONTINUE', prefillLokasi: string}
 * @return {Object} result envelope
 */
function wplOpenReportDialog(options) {
  return guarded_(function () {
    var opts = options || {};
    var mode = String(opts.mode || 'NEW').toUpperCase();
    var boot = svcGetBootstrap();
    if (!boot.ok) throwCoded_(boot.code, boot.message);

    var pekerjaanRes = svcGetPekerjaanList(false);
    var masterRes = svcGetMasterPoints('', '', '');

    var payload = {
      mode: mode === 'CONTINUE' ? 'CONTINUE' : 'NEW',
      prefillLokasi: collapseWhitespace_(opts.prefillLokasi),
      bootstrap: boot.data,
      points: masterRes.ok ? masterRes.data : [],
      pekerjaanList: pekerjaanRes.ok ? pekerjaanRes.data : []
    };

    var tpl = HtmlService.createTemplateFromFile('ReportDialog');
    tpl.bootstrapJson = safeJsonForScript_(payload);

    var title = mode === 'CONTINUE'
      ? '🔄 WPL — Lanjutkan Pekerjaan'
      : '📝 WPL — Input Progres Pekerjaan';

    var output = tpl.evaluate()
      .setWidth(DIALOG_REPORT_WIDTH)
      .setHeight(DIALOG_REPORT_HEIGHT)
      .setTitle(title);

    SpreadsheetApp.getUi().showModalDialog(output, title);
    return { opened: true, mode: payload.mode };
  })();
}

/** Zero-arg shortcut: open Report dialog in New Work Item mode. */
function wplNewReport() {
  return wplOpenReportDialog({ mode: 'NEW' });
}

/** Zero-arg shortcut: open Report dialog in Continue Work Item mode. */
function wplContinueReport() {
  return wplOpenReportDialog({ mode: 'CONTINUE' });
}

/**
 * Opens the Rekap & Report History modal.
 * @param {Object=} options {tab: 'rekap'|'history'|'jobs', prefill: string, presetResults: Array}
 * @return {Object} result envelope
 */
function wplOpenRekap(options) {
  return guarded_(function () {
    var opts = options || {};
    var rekapRes = svcGetRekapGedung();
    var recentRes = opts.presetResults
      ? { ok: true, data: opts.presetResults }
      : (opts.prefill ? svcSearchLaporan(opts.prefill, SEARCH_MAX_LIMIT) : svcGetRecentReports(100));
    var jobsRes = svcGetPekerjaanList(false);

    var payload = {
      initialTab: opts.tab || 'rekap',
      prefill: collapseWhitespace_(opts.prefill),
      rekap: rekapRes.ok ? rekapRes.data : [],
      reports: recentRes.ok ? recentRes.data : [],
      jobs: jobsRes.ok ? jobsRes.data : [],
      about: {
        appName: ABOUT_CONFIG.APP_NAME,
        version: ABOUT_CONFIG.VERSION
      }
    };

    var tpl = HtmlService.createTemplateFromFile('RekapDialog');
    tpl.bootstrapJson = safeJsonForScript_(payload);

    var title = '📊 WPL — Rekap & Riwayat Laporan';
    var output = tpl.evaluate()
      .setWidth(DIALOG_REKAP_WIDTH)
      .setHeight(DIALOG_REKAP_HEIGHT)
      .setTitle(title);

    SpreadsheetApp.getUi().showModalDialog(output, title);
    return { opened: true };
  })();
}

/**
 * Opens the External Master Data Sheet Link & Sync modal.
 * @return {Object} result envelope
 */
function wplOpenMasterSync() {
  return guarded_(function () {
    var cfgRes = svcGetMasterConfig();
    var payload = {
      config: cfgRes.ok ? cfgRes.data : {},
      about: { appName: ABOUT_CONFIG.APP_NAME, version: ABOUT_CONFIG.VERSION }
    };

    var tpl = HtmlService.createTemplateFromFile('MasterSyncDialog');
    tpl.bootstrapJson = safeJsonForScript_(payload);

    var title = '📚 WPL — Hubungkan & Sync Master Data';
    var output = tpl.evaluate()
      .setWidth(DIALOG_MASTER_WIDTH)
      .setHeight(DIALOG_MASTER_HEIGHT)
      .setTitle(title);

    SpreadsheetApp.getUi().showModalDialog(output, title);
    return { opened: true };
  })();
}

/**
 * Zero-arg sync shortcut: immediately syncs if link is already saved, or opens
 * MasterSyncDialog if no link has been configured yet.
 * @return {Object}
 */
function wplSyncMaster() {
  var cfg = getMasterConfig_();
  if (!cfg.url) {
    return wplOpenMasterSync();
  }
  var res = svcSyncMaster(cfg.url, cfg.tabName);
  if (res.ok) {
    var d = res.data;
    alertUser_('Sync Master Selesai',
      'Sumber: ' + d.sourceName + ' (' + d.tabName + ')\n' +
      'Total baris: ' + d.count + ' (' + d.activeCount + ' aktif)\n' +
      'Gedung: ' + d.buildingsCount + ' · Disiplin: ' + d.subJobs.join(', ') +
      (d.warnings.length ? '\n\nCatatan:\n- ' + d.warnings.slice(0, 5).join('\n- ') : ''));
  } else {
    alertUser_('Sync Master Gagal', res.message);
  }
  return res;
}

/**
 * Zero-arg shortcut: creates a ready-to-use external Master Data Google Sheet
 * template in Drive, saves its URL, and shows the link.
 * @return {Object}
 */
function wplCreateMasterTemplate() {
  var res = svcCreateMasterTemplate();
  if (res.ok) {
    alertUser_('Template Master Dibuat',
      'Google Sheet template berhasil dibuat & langsung ditautkan:\n\n' +
      res.data.url + '\n\n' +
      'Tersinkron: ' + res.data.syncedCount + ' baris contoh.\n' +
      'Silakan isi sheet tersebut lalu klik "Sync Sekarang".');
  } else {
    alertUser_('Gagal Membuat Template', res.message);
  }
  return res;
}

// ============================================================================
// FIND-BOX DRIVEN SEARCH (Laporan G3:Q4)
// ============================================================================

/**
 * Reads the FIND : box on Laporan and focuses or displays matching reports.
 * Safe to assign to the 🔍 drawing on F3:F4.
 * @return {Object} result envelope
 */
function wplFind() {
  return guarded_(function () {
    var sh = laporanSheet_();
    var query = readFindBox_(sh);

    if (!query) {
      var msg = 'Kotak "FIND :" masih kosong. Ketik IdLaporan, ID Titik, nama gedung, pekerjaan, atau pelapor di kotak kuning (G3:Q4).';
      alertUser_('FIND Kosong', msg);
      throwCoded_('EMPTY_QUERY', msg);
    }

    var matches = searchLaporan_(query, SEARCH_MAX_LIMIT);
    if (!matches.length) {
      var openNew = confirmUser_('Tidak Ditemukan',
        'Tidak ada laporan yang cocok dengan "' + query + '".\n\nBuka form untuk mencatat laporan baru?');
      if (openNew) {
        wplOpenReportDialog({ mode: 'NEW' });
        return { mode: 'new_prompted', query: query };
      }
      return { mode: 'not_found', query: query, count: 0 };
    }

    if (matches.length === 1) {
      focusLaporanRow_(matches[0]);
      toastUser_('Ditemukan: #' + matches[0].idLaporan + ' — ' + matches[0].pekerjaan, 'FIND');
      return { mode: 'focused', query: query, report: matches[0] };
    }

    wplOpenRekap({ tab: 'history', prefill: query, presetResults: matches });
    return { mode: 'picker', query: query, count: matches.length };
  })();
}

// ============================================================================
// CLIENT RPC BRIDGES (called by HTML dialogs via google.script.run)
// ============================================================================

function apiGetBootstrap() { return svcGetBootstrap(); }
function apiGetMasterPoints(g, s, q) { return svcGetMasterPoints(g, s, q); }
function apiGetPekerjaanList(onlyOpen) { return svcGetPekerjaanList(onlyOpen); }
function apiComputeVolumePercent(done, target) { return svcComputeVolumePercent(done, target); }
function apiSubmitReport(payload) { return svcSubmitReport(payload); }
function apiGetRecentReports(limit) { return svcGetRecentReports(limit); }
function apiGetPekerjaanDetail(idPekerjaan) { return svcGetPekerjaanDetail(idPekerjaan); }
function apiGetRekapGedung() { return svcGetRekapGedung(); }
function apiSearchLaporan(query, limit) { return svcSearchLaporan(query, limit); }
function apiSyncMaster(url, tabName) { return svcSyncMaster(url, tabName); }
function apiCreateMasterTemplate() { return svcCreateMasterTemplate(); }
function apiGetMasterConfig() { return svcGetMasterConfig(); }
function apiOpenMasterSync() { return wplOpenMasterSync(); }
function apiOpenRekap() { return wplOpenRekap(); }

function apiRememberOperator(name) {
  return guarded_(function () {
    return { recentOperators: rememberOperator_(name) };
  })();
}
