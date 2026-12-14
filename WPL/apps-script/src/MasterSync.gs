/**
 * ============================================================================
 * MasterSync.gs — External Master Data Google Sheet Link Importer.
 * ============================================================================
 *
 * Operators maintain their Master Data in a separate Google Sheet and link its
 * URL into WPL. WPL opens it via SpreadsheetApp.openByUrl() (works for private
 * or internal Drive sheets), normalises rows, and caches them in the local
 * Master tab.
 *
 * ACCEPTED EXTERNAL FORMAT (Row 1 = Header, Row 2+ = Data, no merged cells):
 *   ID Titik       (optional — auto-generated as <BLDG>-<SUB>-<NNN> if blank)
 *   Gedung         (required — fill-down tolerated for pasted BOM blocks)
 *   Sub Pekerjaan  (required — normalises Mekanikal/Elektrikal typos & accepts
 *                   any custom discipline such as Sipil, Plumbing, etc.)
 *   Titik Lokasi   (required — room/work point name)
 *   Target         (optional — numeric target volume for % helper)
 *   Satuan         (optional — unit, e.g. titik, meter, unit)
 *   Aktif          (optional — Ya/Tidak, defaults to Ya)
 */

// ============================================================================
// CONFIG HELPERS
// ============================================================================

/**
 * Returns the saved external Master Sheet link configuration.
 * @return {{url: string, id: string, tabName: string, lastSync: string}}
 */
function getMasterConfig_() {
  var url = getScriptProp_(PROP_MASTER_URL, '');
  return {
    url: url,
    id: extractSpreadsheetId_(url),
    tabName: getScriptProp_(PROP_MASTER_TAB, ''),
    lastSync: getScriptProp_(PROP_MASTER_LAST_SYNC, '')
  };
}

/**
 * Saves external Master Sheet URL & optional tab name.
 * @param {string} url
 * @param {string=} tabName
 */
function saveMasterConfig_(url, tabName) {
  setScriptProp_(PROP_MASTER_URL, collapseWhitespace_(url));
  setScriptProp_(PROP_MASTER_TAB, collapseWhitespace_(tabName));
}

// ============================================================================
// CODE GENERATION FOR AUTO-IDS
// ============================================================================

/**
 * Short prefix code per building name (keeps familiar WPL codes like GSG,
 * RUMPOMPA, KAWASAN, SMP1, ASPA... and cleanly derives codes for new buildings).
 *
 * @param {string} g
 * @return {string}
 */
function codeForBuilding_(g) {
  var CODES = {
    'G.GSG': 'GSG', 'Rumah Pompa': 'RUMPOMPA', 'Power House': 'PWRHOUSE',
    'Gedung Dapur dan Gudang': 'DAPUR', 'Gedung Masjid': 'MASJID',
    'Gedung Ibadah': 'IBADAH', 'Kawasan': 'KAWASAN', 'G.SMP Lt.1': 'SMP1',
    'G.SMP Lt.2': 'SMP2', 'G. SD Lt.1': 'SD1', 'G. SD Lt.2': 'SD2',
    'Gedung Guesthouse Lt.1': 'GHS1', 'Gedung Guesthouse Lt.2': 'GHS2',
    'Kantin SD': 'KTSN', 'Kantin SMP': 'KTSMP', 'Kantin SMA': 'KTSMA',
    'Rusun Guru 1 Lt. 1': 'RG11', 'Rusun Guru 1 Lt. 2': 'RG12',
    'Rusun Guru 2 Lt. 1': 'RG21', 'Rusun Guru 2 Lt. 2': 'RG22'
  };
  if (CODES[g]) return CODES[g];
  var m = String(g || '').match(/^G\.Asrama (Putra|Putri) (SD1|SD2|SMP|SMA) Lt\.(\d)/);
  if (m) return 'AS' + (m[1] === 'Putra' ? 'PA' : 'PI') + m[2] + 'L' + m[3];
  var clean = String(g || '').replace(/^Gedung\s+/i, '').replace(/^G\./i, '')
    .replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return (clean || 'BLDG').substring(0, 10);
}

/**
 * Short code for Sub Pekerjaan.
 * @param {string} sub
 * @return {string}
 */
function codeForSub_(sub) {
  if (sub === 'Mekanikal') return 'MEK';
  if (sub === 'Elektrikal') return 'ELE';
  var clean = String(sub || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return (clean || 'SUB').substring(0, 3);
}

function pad3_(n) {
  var s = String(n);
  while (s.length < 3) s = '0' + s;
  return s;
}

// ============================================================================
// HEADER DETECTION & PARSING
// ============================================================================

/**
 * Scans up to the first 5 rows for expected Master headers.
 * Throws MASTER_HEADER_INVALID if Gedung, Sub Pekerjaan, or Titik Lokasi is missing.
 *
 * @param {Array<Array<*>>} values
 * @return {{headerRowIdx: number, map: Object}}
 */
function detectMasterHeader_(values) {
  if (!values || !values.length) {
    throwCoded_('MASTER_EMPTY_SOURCE', 'Sheet Master eksternal kosong.');
  }

  var maxScan = Math.min(values.length, 5);
  for (var r = 0; r < maxScan; r++) {
    var row = values[r] || [];
    var map = { id: -1, gedung: -1, sub: -1, titik: -1, target: -1, satuan: -1, aktif: -1 };

    for (var c = 0; c < row.length; c++) {
      var h = collapseWhitespace_(row[c]).toLowerCase();
      if (!h) continue;
      if (map.id === -1 && (h === 'id titik' || h === 'id_titik' || h === 'id' || h === 'kode titik' || h === 'location_id')) {
        map.id = c;
      } else if (map.gedung === -1 && (h === 'gedung' || h === 'nama gedung' || h === 'bangunan' || h === 'workshop' || h === 'building')) {
        map.gedung = c;
      } else if (map.sub === -1 && (h === 'sub pekerjaan' || h === 'sub_pekerjaan' || h === 'sub' || h === 'job' || h === 'disiplin' || h === 'bidang')) {
        map.sub = c;
      } else if (map.titik === -1 && (h === 'titik lokasi' || h === 'titik_lokasi' || h === 'titik' || h === 'lokasi' || h === 'nama titik' || h === 'pekerjaan')) {
        map.titik = c;
      } else if (map.target === -1 && (h === 'target' || h === 'target qty' || h === 'volume' || h === 'qty')) {
        map.target = c;
      } else if (map.satuan === -1 && (h === 'satuan' || h === 'uom' || h === 'unit')) {
        map.satuan = c;
      } else if (map.aktif === -1 && (h === 'aktif' || h === 'active' || h === 'status')) {
        map.aktif = c;
      }
    }

    if (map.gedung !== -1 && map.sub !== -1 && map.titik !== -1) {
      return { headerRowIdx: r, map: map };
    }
  }

  throwCoded_('MASTER_HEADER_INVALID',
    'Header sheet Master tidak dikenali. Minimal harus memiliki kolom: ' +
    '"Gedung", "Sub Pekerjaan", dan "Titik Lokasi" (opsional: ID Titik, Target, Satuan, Aktif).');
}

/**
 * Parses a 2D sheet matrix into normalised 8-column Master rows.
 *
 * @param {Array<Array<*>>} values
 * @return {{rows: Array<Array<*>>, count: number, activeCount: number,
 *           buildings: Array<string>, subJobs: Array<string>,
 *           skipped: number, warnings: Array<string>}}
 */
function parseMasterTable_(values) {
  var hdr = detectMasterHeader_(values);
  var map = hdr.map;
  var rows = [];
  var warnings = [];
  var skipped = 0;

  var cnt = {};
  var seenIds = {};
  var buildingSet = {};
  var subSet = {};
  var lastGedung = '';
  var lastSub = '';
  var activeCount = 0;

  for (var r = hdr.headerRowIdx + 1; r < values.length; r++) {
    var rawRow = values[r] || [];
    var rawGedung = collapseWhitespace_(rawRow[map.gedung]);
    var rawSub = collapseWhitespace_(rawRow[map.sub]);
    var titik = collapseWhitespace_(rawRow[map.titik]);

    if (rawGedung) lastGedung = rawGedung;
    if (rawSub) lastSub = normalizeSubPekerjaan_(rawSub);

    // Skip trailing or empty-titik rows (e.g. BOM spacer rows)
    if (!titik) {
      if (rawGedung || rawSub || (map.id !== -1 && collapseWhitespace_(rawRow[map.id]))) {
        skipped++;
      }
      continue;
    }

    var gedung = rawGedung || lastGedung;
    var sub = rawSub ? normalizeSubPekerjaan_(rawSub) : lastSub;

    if (!gedung || !sub) {
      skipped++;
      warnings.push('Baris ' + (r + 1) + ' dilewati: Gedung atau Sub Pekerjaan kosong.');
      continue;
    }

    var key = gedung + '|' + sub;
    cnt[key] = (cnt[key] || 0) + 1;

    var rawId = map.id !== -1 ? collapseWhitespace_(rawRow[map.id]) : '';
    var id = rawId || (codeForBuilding_(gedung) + '-' + codeForSub_(sub) + '-' + pad3_(cnt[key]));

    if (seenIds[id]) {
      var bump = 1;
      while (seenIds[id + '-' + bump]) bump++;
      var nextId = id + '-' + bump;
      warnings.push('ID duplikat "' + id + '" di baris ' + (r + 1) + ' diubah menjadi "' + nextId + '".');
      id = nextId;
    }
    seenIds[id] = true;

    var target = '';
    if (map.target !== -1) {
      var rawTarget = rawRow[map.target];
      if (rawTarget !== '' && rawTarget !== null && rawTarget !== undefined) {
        var parsedTarget = toNumber_(rawTarget);
        if (parsedTarget === null || parsedTarget <= 0) {
          warnings.push('Baris ' + (r + 1) + ' (' + id + '): Target "' + rawTarget + '" bukan angka > 0, diabaikan.');
        } else {
          target = parsedTarget;
        }
      }
    }

    var satuan = map.satuan !== -1 ? collapseWhitespace_(rawRow[map.satuan]) : '';
    var aktif = map.aktif !== -1 ? toAktifBool_(rawRow[map.aktif]) : true;
    var label = gedung + ' | ' + sub + ' | ' + titik;

    if (aktif) {
      activeCount++;
      buildingSet[gedung] = true;
      subSet[sub] = true;
    }

    rows.push([
      sanitizeCell_(id),
      sanitizeCell_(gedung),
      sanitizeCell_(sub),
      sanitizeCell_(titik),
      sanitizeCell_(label),
      target,
      sanitizeCell_(satuan),
      aktif
    ]);
  }

  if (!rows.length) {
    throwCoded_('MASTER_NO_ROWS', 'Tidak ada baris titik lokasi valid yang ditemukan di sheet Master.');
  }

  return {
    rows: rows,
    count: rows.length,
    activeCount: activeCount,
    buildings: Object.keys(buildingSet).sort(),
    subJobs: Object.keys(subSet).sort(),
    skipped: skipped,
    warnings: warnings
  };
}

// ============================================================================
// LOCAL MASTER CACHE WRITER & EXTERNAL SYNC
// ============================================================================

/**
 * Replaces the local Master sheet contents with parsed rows in batched calls.
 * @param {Array<Array<*>>} rows 8-column rows
 * @return {number} verified row count written
 */
function writeMasterRows_(rows) {
  var sh = masterSheet_();
  sh.clear();

  sh.getRange(1, 1, 2, MCOLS).setBackground(PAL.banner).merge();
  sh.getRange(1, 1)
    .setValue('MASTER TITIK LOKASI — ' + rows.length + ' titik (tersinkron)')
    .setFontFamily('Arial').setFontSize(14).setFontWeight('bold')
    .setFontColor('#FFFFFF')
    .setHorizontalAlignment('center').setVerticalAlignment('center');
  sh.setRowHeight(1, 26);

  var hdrRng = sh.getRange(MASTER_HDR_ROW, 1, 1, MCOLS);
  hdrRng.setValues([MHEADERS])
    .setBackground(PAL.header).setFontColor('#FFFFFF').setFontWeight('bold')
    .setFontFamily('Arial').setFontSize(10)
    .setHorizontalAlignment('center').setVerticalAlignment('center');
  hdrRng.setBorder(true, true, true, true, true, true, PAL.hdrBorder, SpreadsheetApp.BorderStyle.SOLID);

  if (rows.length > 0) {
    var dataRng = sh.getRange(MASTER_DATA_START, 1, rows.length, MCOLS);
    dataRng.setValues(rows)
      .setFontFamily('Arial').setFontSize(9)
      .setBorder(true, true, true, true, true, true, PAL.dataBorder, SpreadsheetApp.BorderStyle.SOLID);

    var bgs = [];
    for (var i = 0; i < rows.length; i++) {
      var bg = (i % 2 === 0) ? PAL.zebraC : PAL.zebraB;
      bgs.push([bg, bg, bg, bg, bg, bg, bg, bg]);
    }
    dataRng.setBackgrounds(bgs);
  }

  var widths = [150, 200, 130, 380, 480, 80, 90, 70];
  for (var c = 0; c < MCOLS; c++) sh.setColumnWidth(c + 1, widths[c]);
  sh.setFrozenRows(MASTER_HDR_ROW);
  if (sh.getFilter()) sh.getFilter().remove();
  sh.getRange(MASTER_HDR_ROW, 1, Math.max(rows.length + 1, 2), MCOLS).createFilter();
  sh.setHiddenGridlines(true);

  loadMaster_.cache = null;

  var back = Math.max(sh.getLastRow() - MASTER_HDR_ROW, 0);
  if (back !== rows.length) {
    throwCoded_('MASTER_WRITE_UNVERIFIED',
      'Verifikasi tulis Master gagal: tertulis ' + back + ' baris, seharusnya ' + rows.length);
  }
  return back;
}

/**
 * Connects to an external Master Data Google Sheet via URL or ID, reads and
 * normalises its rows, writes the local Master cache, and refreshes Laporan
 * dropdowns.
 *
 * @param {string} urlOrId
 * @param {string=} tabName optional sheet tab name
 * @return {Object} sync summary
 */
function syncMasterFromExternal_(urlOrId, tabName) {
  var rawRef = collapseWhitespace_(urlOrId);
  if (!rawRef) {
    throwCoded_('MASTER_URL_REQUIRED', 'Masukkan link Google Sheet Master Data terlebih dahulu.');
  }

  var id = extractSpreadsheetId_(rawRef);
  if (!id) {
    throwCoded_('MASTER_URL_INVALID',
      'Link atau ID Google Sheet Master tidak valid. Tempel URL lengkap dari Google Sheets.');
  }

  var extBook;
  try {
    extBook = /^https?:\/\//i.test(rawRef)
      ? SpreadsheetApp.openByUrl(rawRef)
      : SpreadsheetApp.openById(id);
  } catch (err) {
    throwCoded_('MASTER_OPEN_FAILED',
      'Tidak bisa membuka Google Sheet Master: ' + err.message +
      ' — pastikan akun Anda punya akses lihat ke sheet tersebut.');
  }

  var wantedTab = collapseWhitespace_(tabName);
  var extSheet = null;
  if (wantedTab) {
    extSheet = extBook.getSheetByName(wantedTab);
    if (!extSheet) {
      throwCoded_('MASTER_TAB_NOT_FOUND',
        'Tab "' + wantedTab + '" tidak ditemukan di sheet Master "' + extBook.getName() + '".');
    }
  } else {
    extSheet = extBook.getSheetByName(SH_MASTER) || extBook.getSheets()[0];
  }

  if (!extSheet) {
    throwCoded_('MASTER_EMPTY_SOURCE', 'Sheet Master eksternal tidak memiliki tab.');
  }

  var values = extSheet.getDataRange().getValues();
  var parsed = parseMasterTable_(values);
  var written = writeMasterRows_(parsed.rows);

  var canonicalUrl = (extBook.getUrl && extBook.getUrl()) || rawRef;
  var actualTab = extSheet.getName();
  var syncedAt = nowIso_();

  saveMasterConfig_(canonicalUrl, actualTab);
  setScriptProp_(PROP_MASTER_LAST_SYNC, syncedAt);

  // Refresh dynamic dropdowns (Lokasi & Job) in Laporan
  try {
    applyValidations_(laporanSheet_());
  } catch (err) {
    console.log('syncMasterFromExternal_ validation refresh note: ' + err.message);
  }

  return {
    sourceName: extBook.getName(),
    sourceUrl: canonicalUrl,
    tabName: actualTab,
    count: written,
    activeCount: parsed.activeCount,
    buildingsCount: parsed.buildings.length,
    subJobs: parsed.subJobs,
    skipped: parsed.skipped,
    warnings: parsed.warnings,
    syncedAt: syncedAt
  };
}

/**
 * Creates a clean, formatted external Master Data Google Sheet template in the
 * operator's Drive, pre-populated with example rows, links it to WPL, and
 * performs an initial sync.
 *
 * @return {Object}
 */
function createMasterTemplateSheet_() {
  var book = SpreadsheetApp.create('WPL - Template Master Data');
  var sh = book.getSheets()[0];
  sh.setName(SH_MASTER);

  var header = ['ID Titik', 'Gedung', 'Sub Pekerjaan', 'Titik Lokasi', 'Target', 'Satuan', 'Aktif'];
  var sampleRows = [
    ['GSG-MEK-001', 'G.GSG', 'Mekanikal', 'Pekerjaan Tata Udara Lantai 1 (Gudang Alat)', 4, 'unit', 'Ya'],
    ['GSG-ELE-001', 'G.GSG', 'Elektrikal', 'Lighting Dan Stop Kontak Lantai 1 (Ruang Direktur)', 10, 'titik', 'Ya'],
    ['', 'G.SMP Lt.1', 'Elektrikal', 'Pemasangan Panel SDP Lantai 1', '', '', 'Ya'],
    ['RUMPOMPA-MEK-001', 'Rumah Pompa', 'Mekanikal', 'Pemipaan Ruang Pompa Kawasan', 30, 'meter', 'Ya'],
    ['', 'Kawasan', 'Sipil', 'Pekerjaan Galian Jalur Kabel Utama', 100, 'meter', 'Ya']
  ];

  sh.getRange(1, 1, 1, header.length).setValues([header])
    .setBackground(PAL.banner).setFontColor('#FFFFFF').setFontWeight('bold')
    .setFontFamily('Arial').setFontSize(10)
    .setHorizontalAlignment('center').setVerticalAlignment('center');
  sh.getRange(2, 1, sampleRows.length, header.length).setValues(sampleRows)
    .setFontFamily('Arial').setFontSize(10);

  var widths = [150, 180, 140, 380, 90, 90, 75];
  for (var i = 0; i < widths.length; i++) sh.setColumnWidth(i + 1, widths[i]);
  sh.setFrozenRows(1);

  var url = (book.getUrl && book.getUrl()) ||
    ('https://docs.google.com/spreadsheets/d/' + book.getId() + '/edit');

  // Populate local Master immediately from the newly created template
  var parsed = parseMasterTable_([header].concat(sampleRows));
  var written = writeMasterRows_(parsed.rows);
  var syncedAt = nowIso_();

  saveMasterConfig_(url, SH_MASTER);
  setScriptProp_(PROP_MASTER_LAST_SYNC, syncedAt);
  try {
    applyValidations_(laporanSheet_());
  } catch (err) {}

  return {
    id: book.getId(),
    name: book.getName(),
    url: url,
    tabName: SH_MASTER,
    syncedCount: written,
    syncedAt: syncedAt
  };
}
