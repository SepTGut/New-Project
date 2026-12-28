/**
 * ============================================================================
 * MENU.gs — The ⚡ Opname menu.
 * ============================================================================
 *
 * onOpen runs on every spreadsheet open (simple trigger). It must be FAST: the
 * Apps Script UI is blocked until it returns. So it does no spreadsheet reads
 * and no Drive access — it only builds the menu.
 *
 * Every item here points at a plain global function with no required arguments,
 * which is also what makes them usable as "Assign script" targets on a drawing
 * or image. You can re-home any of these later without touching this file.
 */

/**
 * Builds the menu. Bound to the simple onOpen trigger automatically.
 */
function onOpen() {
  try {
    var ui = SpreadsheetApp.getUi();

    var moveMenu = ui.createMenu('📦 Pergerakan Stok')
      .addItem('➕ Stok Masuk', 'opnameAddStock')
      .addItem('➖ Stok Keluar', 'opnameRemoveStock')
      .addItem('✏️ Set Qty (Koreksi)', 'opnameSetQty')
      .addSeparator()
      .addItem('🔎 Cari Item (dari kotak FIND)', 'opnameFind');

    var itemMenu = ui.createMenu('📋 Data Item')
      .addItem('➕ Tambah Item Baru', 'opnameAddItem')
      .addItem('🏷️ Cetak Kartu Material (4/A4)', 'opnamePrintCards')
      .addSeparator()
      .addItem('🔢 Isi Id yang Kosong', 'opnameBackfillIds')
      .addItem('🔍 Status Id Item', 'opnameInspectIds')
      .addItem('🔄 Reset Counter Id (00000)', 'opnameResetIdCounterPrompt')
      .addSeparator()
      .addItem('✨ Format & Rapikan Sheet', 'opnameFormat')
      .addItem('🔃 Urutkan Main-Interface', 'opnameSortMain')
      .addItem('🔄 Hitung Ulang Status', 'opnameRefreshStatus')
      .addItem('✅ Rapikan Baris Manual', 'opnameFlushManualEdits')
      .addSeparator()
      .addItem('📜 Lihat Log', 'opnameShowLog');

    var setupMenu = ui.createMenu('⚙️ Sistem')
      .addItem('✅ Setup / Validasi Sheet', 'opnameSetup')
      .addItem('📁 Cek Folder Foto', 'opnameShowPhotoFolder')
      .addItem('⌨️ Input Manual: Aktif/Nonaktif', 'opnameToggleManualEdit')
      .addSeparator()
      .addItem('🔴 𝗗𝗔𝗡𝗚𝗘𝗥 · 🎲 Buat Data Dummy', 'opnameGenerateDummyPrompt')
      .addItem('🔴 𝗗𝗔𝗡𝗚𝗘𝗥 · 🔍 Lihat Data Dummy', 'opnameInspectDummy')
      .addItem('🔴 𝗗𝗔𝗡𝗚𝗘𝗥 · 🗑️ Hapus Data Dummy', 'opnameRemoveDummyPrompt')
      .addSeparator()
      .addItem('🔴 𝗗𝗔𝗡𝗚𝗘𝗥 · 🧪 Jalankan Tes', 'opnameRunTests')
      .addSeparator()
      .addItem('ℹ️ Tentang Sistem & Developer', 'opnameAbout');

    ui.createMenu('⚡ Opname')
      .addItem('🔎 Cari / Opname Item', 'opnameOpenDialog')
      .addSeparator()
      .addSubMenu(moveMenu)
      .addSubMenu(itemMenu)
      .addSeparator()
      .addSubMenu(setupMenu)
      .addToUi();

  } catch (err) {
    // onOpen also fires for editors without a UI; failing loudly there would
    // block the sheet from opening.
    try {
      console.log('onOpen note: ' + err.message);
    } catch (logErr) {
      // ignore
    }
  }
}

/**
 * Adds a second menu inside the Apps Script editor for developer convenience.
 * Optional — Google shows "Help" in the editor, not a custom menu, so this is
 * only registered for completeness when available.
 */
function onInstall() {
  onOpen();
}
