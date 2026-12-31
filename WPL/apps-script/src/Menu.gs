/**
 * ============================================================================
 * Menu.gs — Adds the integrity-locked "⚡ WPL" spreadsheet menu.
 * ============================================================================
 *
 * Every menu handler is a zero-argument global function so any item can also be
 * assigned directly to a Sheet Drawing button (Insert > Drawing > Assign script).
 */

function onOpen() {
  try {
    var ui = SpreadsheetApp.getUi();

    if (typeof verifyAppSignature !== 'function' || !verifyAppSignature()) {
      ui.createMenu('⛔ WPL (Terkunci)')
        .addItem('ℹ️ Tentang Sistem & Integritas', 'wplAbout')
        .addToUi();
      return;
    }

    var masterMenu = ui.createMenu('📚 Master Data')
      .addItem('🔗 Hubungkan & Sync Master (Link)', 'wplOpenMasterSync')
      .addItem('🔄 Sync Master Sekarang', 'wplSyncMaster')
      .addItem('📄 Buat Template Sheet Master', 'wplCreateMasterTemplate');

    var systemMenu = ui.createMenu('⚙️ Sistem')
      .addItem('✨ Format & Rapikan Sheet', 'wplFormat')
      .addItem('✅ Setup / Validasi Sheet', 'wplSetup')
      .addItem('🩺 Health Check', 'wplHealthCheck')
      .addItem('⌨️ Input Manual (onEdit): On/Off', 'wplToggleManualEdit')
      .addSeparator()
      .addItem('🎲 Buat Data Dummy', 'wplGenerateDummyPrompt')
      .addItem('🔍 Lihat Data Dummy', 'wplInspectDummyPrompt')
      .addItem('🗑️ Hapus Data Dummy', 'wplRemoveDummyPrompt')
      .addSeparator()
      .addItem('🧪 Jalankan Tes', 'wplRunTests')
      .addItem('ℹ️ Tentang Sistem & Developer', 'wplAbout');

    ui.createMenu('⚡ WPL')
      .addItem('📝 Lapor Progres', 'wplOpenReportDialog')
      .addItem('🆕 Pekerjaan Baru', 'wplNewReport')
      .addItem('🔄 Lanjutkan Pekerjaan', 'wplContinueReport')
      .addItem('🔎 Cari Laporan (FIND)', 'wplFind')
      .addSeparator()
      .addItem('📊 Rekap & Riwayat', 'wplOpenRekap')
      .addSubMenu(masterMenu)
      .addSubMenu(systemMenu)
      .addToUi();
  } catch (err) {
    Logger.log('onOpen menu skipped: ' + err.message);
  }
}

/** Menu wrapper: shows dummy batch summary alert. */
function wplInspectDummyPrompt() {
  var res = wplInspectDummy();
  if (!res.ok) {
    alertUser_('Error', res.message);
    return;
  }
  var d = res.data;
  if (!d.totalDummy) {
    alertUser_('Data Dummy', 'Tidak ada baris dummy ([DUMMY-...]) di sheet Laporan.');
    return;
  }
  var lines = ['Total baris dummy: ' + d.totalDummy, 'Batch:'];
  for (var b in d.batches) {
    if (Object.prototype.hasOwnProperty.call(d.batches, b)) {
      lines.push('  - [' + b + ']: ' + d.batches[b] + ' baris');
    }
  }
  alertUser_('Data Dummy', lines.join('\n'));
}
