/**
 * ============================================================================
 * Sheet.gs — Formatting, dynamic validations & documentation sheet for WPL.
 * ============================================================================
 *
 * Uses constants from Config.gs and sheet helpers from Repository.gs.
 * No duplicate globals or healthCheck() here (healthCheck lives in Setup.gs).
 */

function borderAll_(rng, color, style) {
  rng.setBorder(true, true, true, true, true, true, color,
                style || SpreadsheetApp.BorderStyle.SOLID);
}

// ============================================================================
// 1. FORMAT LAPORAN
// ============================================================================

/**
 * Formats the Laporan sheet: banner, FIND box, group header, 17-col header,
 * 200 zebra data rows (batched), freeze, filter, and dynamic data validations.
 * Idempotent: clears old merges/formats without touching data values.
 *
 * @return {string} summary report
 */
function formatLaporan() {
  assertAppIntegrity_();

  var sh = laporanSheet_();
  var log = [];

  var maxR = Math.max(sh.getMaxRows(), DATA_START + DATA_ROWS);
  var ownRows = Math.min(maxR, 400);
  var existingMerges = sh.getRange(1, 1, ownRows, NCOLS).getMergedRanges();
  for (var i = 0; i < existingMerges.length; i++) existingMerges[i].breakApart();
  sh.getRange(1, 1, ownRows, NCOLS).clearFormat();
  log.push('cleared ' + existingMerges.length + ' merges');

  for (var c = 0; c < NCOLS; c++) sh.setColumnWidth(c + 1, WIDTHS[c]);

  // ---- rows 1-2 : banner ----
  var b = sh.getRange(1, 1, 2, NCOLS);
  b.setBackground(PAL.banner);
  borderAll_(b, PAL.dataBorder);
  b.merge();
  sh.getRange(1, 1).setValue('WPL — WORK PROGRESS LOG')
    .setFontFamily('Arial').setFontSize(17).setFontWeight('bold')
    .setFontColor('#FFFFFF')
    .setHorizontalAlignment('center').setVerticalAlignment('center');
  sh.setRowHeight(1, 30);
  sh.setRowHeight(2, 20);
  log.push('banner A1:Q2');

  // ---- rows 3-4 : FIND box ----
  sh.getRange(3, 1, 2, 3).setBackground(PAL.findLabel);
  sh.getRange(3, 4, 2, NCOLS - 3).setBackground(PAL.findInput);
  borderAll_(sh.getRange(3, 1, 2, NCOLS), PAL.dataBorder);
  sh.getRange(3, 1, 2, 3).merge();          // A3:C4 label
  sh.getRange(3, 4, 2, 2).merge();          // D3:E4 spacer
  sh.getRange(3, 6, 2, 1).merge();          // F3:F4 button slot
  sh.getRange(3, 7, 2, NCOLS - 6).merge();  // G3:Q4 search input
  sh.getRange(3, 1).setValue('FIND :')
    .setFontFamily('Arial').setFontSize(16).setFontColor('#FFFFFF')
    .setHorizontalAlignment('center').setVerticalAlignment('center');
  sh.getRange(3, 6).setValue('🔍')
    .setFontFamily('Arial').setFontSize(14)
    .setHorizontalAlignment('center').setVerticalAlignment('center');
  sh.getRange(3, 7)
    .setFontFamily('Arial').setFontSize(12)
    .setHorizontalAlignment('left').setVerticalAlignment('center');
  sh.setRowHeight(3, 24);
  sh.setRowHeight(4, 24);
  log.push('FIND box A3:Q4');

  // ---- row 5 : group header ----
  var groups = [
    [1, 2, 'SISTEM', PAL.groupSys],
    [3, 5, 'SISTEM', PAL.groupSys],
    [6, 9, 'SISTEM · dari master', PAL.groupMast],
    [10, 12, 'MANUAL/App', PAL.groupMan],
    [13, 15, 'MANUAL/App', PAL.groupMan],
    [16, 17, 'MANUAL · upload/App', PAL.groupMan]
  ];
  for (var g = 0; g < groups.length; g++) {
    var c1 = groups[g][0], c2 = groups[g][1];
    var rng = sh.getRange(5, c1, 1, c2 - c1 + 1);
    rng.setBackground(groups[g][3]);
    borderAll_(rng, PAL.dataBorder);
    if (c2 > c1) rng.merge();
    sh.getRange(5, c1).setValue(groups[g][2])
      .setFontFamily('Calibri').setFontSize(11).setFontWeight('bold')
      .setFontColor('#000000')
      .setHorizontalAlignment('center').setVerticalAlignment('center');
  }
  sh.setRowHeight(5, 24);
  log.push('group header row 5');

  // ---- row 6 : 17-col header ----
  var hdr = sh.getRange(HDR_ROW, 1, 1, NCOLS);
  hdr.setValues([HEADERS])
     .setBackground(PAL.header)
     .setFontFamily('Arial').setFontSize(10).setFontWeight('bold')
     .setFontColor('#FFFFFF')
     .setHorizontalAlignment('center').setVerticalAlignment('center')
     .setWrap(true);
  borderAll_(hdr, PAL.hdrBorder);
  sh.setRowHeight(HDR_ROW, 42);
  log.push('column header row 6 (17 cols)');

  // ---- data block : batched zebra + alignments + border ----
  var lastRow = DATA_START + DATA_ROWS - 1;
  var dataBlock = sh.getRange(DATA_START, 1, DATA_ROWS, NCOLS);
  var alignTemplate = [
    'center', 'center', 'center', 'center', 'left',
    'center', 'center', 'center', 'left',
    'center', 'center', 'center',
    'center', 'left', 'center',
    'center', 'center'
  ];

  var bgMatrix = [];
  var alignMatrix = [];
  for (var r = 0; r < DATA_ROWS; r++) {
    var z = (r % 2 === 1) ? PAL.zebraA : PAL.zebraB;
    var bgRow = [];
    for (var colIdx = 0; colIdx < NCOLS; colIdx++) bgRow.push(z);
    bgMatrix.push(bgRow);
    alignMatrix.push(alignTemplate);
  }

  dataBlock
    .setBackgrounds(bgMatrix)
    .setHorizontalAlignments(alignMatrix)
    .setVerticalAlignment('middle')
    .setFontFamily('Arial').setFontSize(10);
  borderAll_(dataBlock, PAL.dataBorder);
  sh.getRange(DATA_START, COL.KETERANGAN, DATA_ROWS, 1).setWrap(true);
  if (sh.setRowHeights) sh.setRowHeights(DATA_START, DATA_ROWS, 24);
  log.push('data rows ' + DATA_START + '..' + lastRow + ' zebra (batched)');

  // ---- freeze + filter + gridlines ----
  sh.setFrozenRows(HDR_ROW);
  if (sh.getFilter()) sh.getFilter().remove();
  sh.getRange(HDR_ROW, 1, 1, NCOLS).createFilter();
  sh.setHiddenGridlines(true);
  log.push('freeze row ' + HDR_ROW + ' + filter + gridlines off');

  applyValidations_(sh);
  log.push('validations: Lokasi, Job, Status, JobStatus, Astatus, Progres');

  return log.join('\n');
}

/**
 * Installs dropdowns & strict numeric rules on the Laporan data block.
 * Dynamically pulls Lokasi & Job values from the synced Master sheet.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sh
 */
function applyValidations_(sh) {
  var first = DATA_START;
  sh.getRange(first, 1, DATA_ROWS, NCOLS).setDataValidation(null);

  var master = masterSheet_();
  var masterLast = Math.max(master.getLastRow(), MASTER_HDR_ROW);
  if (masterLast > MASTER_HDR_ROW) {
    var idRange = master.getRange(MASTER_DATA_START, MCOL.ID_TITIK, masterLast - MASTER_HDR_ROW, 1);
    var vLokasi = SpreadsheetApp.newDataValidation()
      .requireValueInRange(idRange, true)
      .setAllowInvalid(false)
      .setHelpText('Pilih ID titik dari sheet Master (atau ketik lalu tekan Enter)')
      .build();
    sh.getRange(first, COL.LOKASI, DATA_ROWS, 1).setDataValidation(vLokasi);
  }

  var loaded = loadMaster_();
  var validJobs = loaded.subJobs && loaded.subJobs.length ? loaded.subJobs : SUB_DEFAULT;
  sh.getRange(first, COL.JOB, DATA_ROWS, 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(validJobs, true)
      .setAllowInvalid(false).build());

  sh.getRange(first, COL.STATUS_PERDAY, DATA_ROWS, 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(STATUS_PERDAY_VALID, true)
      .setAllowInvalid(false).build());

  sh.getRange(first, COL.JOB_STATUS, DATA_ROWS, 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(JOB_STATUS_VALID, true)
      .setAllowInvalid(false).build());

  sh.getRange(first, COL.ASTATUS, DATA_ROWS, 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(['\u2705', '\u26a0\ufe0f', '\u274c'], true)
      .setAllowInvalid(true).build());

  sh.getRange(first, COL.PROGRES, DATA_ROWS, 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireNumberBetween(0, 100)
      .setAllowInvalid(false)
      .setHelpText('Isi persen 0-100. Kuantitas (meter/titik) tulis di kolom Keterangan.')
      .build());
}

// ============================================================================
// 2. CATATAN SHEET
// ============================================================================

/**
 * Writes the documentation sheet covering layout, external Master Sheet format,
 * drawing button assignments, and system integrity.
 *
 * @return {string}
 */
function writeCatatan() {
  assertAppIntegrity_();

  var ss = ss_();
  var sh = ss.getSheetByName(SH_CATATAN) || ss.insertSheet(SH_CATATAN);
  sh.clear();
  sh.setHiddenGridlines(true);
  sh.setColumnWidth(1, 180);
  sh.setColumnWidth(2, 210);
  sh.setColumnWidth(3, 560);

  sh.getRange(1, 1, 1, 3).setBackground(PAL.banner).merge();
  sh.getRange(1, 1).setValue('CATATAN & PANDUAN WPL v' + ABOUT_CONFIG.VERSION)
    .setFontFamily('Arial').setFontSize(14).setFontWeight('bold')
    .setFontColor('#FFFFFF')
    .setHorizontalAlignment('center').setVerticalAlignment('center');

  var notes = [
    ['', 'STRUKTUR SHEET LAPORAN', ''],
    ['row 1-2', 'Banner', 'merged A1:Q2 — judul WPL (#1B3A4B)'],
    ['row 3-4', 'FIND box', 'label A3:C4, spacer D3:E4, tombol 🔍 F3:F4, input G3:Q4'],
    ['row 5', 'Group header', 'SISTEM / MASTER / MANUAL'],
    ['row 6', 'Header 17 kolom', 'No..Foto Selesai ("Tanggal Selesai" sudah diperbaiki)'],
    ['row 7+', 'Data', DATA_ROWS + ' baris berformat zebra (#FFE6DD / #FFFFFF)'],
    ['', '', ''],
    ['', 'FORMAT SHEET MASTER EKSTERNAL (LINK)', ''],
    ['Baris 1', 'Header wajib', 'Gedung | Sub Pekerjaan | Titik Lokasi'],
    ['Baris 1', 'Header opsional', 'ID Titik (auto-generate jika kosong) | Target | Satuan | Aktif (Ya/Tidak)'],
    ['Cara pakai', 'Hubungkan Link', 'Menu ⚡ WPL -> 📚 Master Data -> 🔗 Hubungkan & Sync Master'],
    ['Template', 'Buat Otomatis', 'Menu ⚡ WPL -> 📚 Master Data -> 📄 Buat Template Sheet Master'],
    ['', '', ''],
    ['', 'TOMBOL GAMBAR (DRAWING BUTTONS)', ''],
    ['wplOpenReportDialog', 'Lapor Progres', 'Membuka form input laporan lengkap + upload foto Drive'],
    ['wplNewReport', 'Pekerjaan Baru', 'Langsung buka mode Pekerjaan Baru'],
    ['wplContinueReport', 'Lanjutkan Pekerjaan', 'Langsung buka mode Lanjutkan Pekerjaan (WI-xxxx)'],
    ['wplFind', 'Cari (FIND :)', 'Membaca kotak G3:Q4 dan melompat ke baris laporan cocok'],
    ['wplOpenRekap', 'Rekap & Riwayat', 'Membuka ringkasan progres per gedung & cari riwayat'],
    ['wplOpenMasterSync', 'Sync Master', 'Membuka panel link Google Sheet Master Data'],
    ['wplFormat', 'Rapikan Sheet', 'Memformat ulang Laporan + Catatan tanpa menghapus data'],
    ['wplAbout', 'Tentang Sistem', 'Menampilkan kartu identitas pengembang & segel integritas'],
    ['', '', ''],
    ['', 'KEAMANAN & INTEGRITAS', ''],
    ['Progres', 'Hanya persen 0-100', 'Kuantitas (meter/titik) ditulis di Keterangan; kalkulator Target tersedia'],
    ['Foto', 'Drive + SHA-256', 'Setiap foto diverifikasi ulang byte-by-byte di _Audit'],
    ['Pengembang', ABOUT_CONFIG.AUTHOR, ABOUT_CONFIG.INSTITUTION + ' — ' + ABOUT_CONFIG.FACULTY]
  ];

  var rowsMatrix = [];
  for (var i = 0; i < notes.length; i++) rowsMatrix.push(notes[i]);
  var range = sh.getRange(3, 1, rowsMatrix.length, 3);
  range.setValues(rowsMatrix).setFontFamily('Arial').setFontSize(9).setVerticalAlignment('middle');
  sh.getRange(3, 3, rowsMatrix.length, 1).setWrap(true);

  for (var r = 0; r < notes.length; r++) {
    if (notes[r][1] && !notes[r][0] && !notes[r][2]) {
      sh.getRange(r + 3, 1, 1, 3).setBackground(PAL.note).setFontWeight('bold').setFontSize(10);
    }
  }

  return 'Catatan ditulis: ' + notes.length + ' baris';
}

/**
 * Public zero-arg wrapper for menu or drawing button: formats Laporan + Catatan.
 * @return {Object} result envelope
 */
function wplFormat() {
  return guarded_(function () {
    var a = formatLaporan();
    var b = writeCatatan();
    var msg = a + '\n\n' + b;
    alertUser_('Format Selesai', msg);
    return { laporan: a, catatan: b };
  })();
}
