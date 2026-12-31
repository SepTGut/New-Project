/**
 * ============================================================================
 * Repository.gs — Single source of truth for all spreadsheet I/O & locking.
 * ============================================================================
 *
 * RULES:
 *   1. Every mutation runs inside withLock_().
 *   2. Laporan is APPEND-ONLY (except optional DummyData removal by marker).
 *   3. After appending a report, identity columns (IdLaporan, Lokasi) are
 *      read back and verified.
 *   4. Master is cached locally from the operator's external Google Sheet URL
 *      via MasterSync.gs (never hardcoded).
 */

// ============================================================================
// LOCKING
// ============================================================================

/**
 * Runs fn while holding the script lock.
 * @param {Function} fn
 * @return {*}
 */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  var acquired = false;
  try {
    acquired = lock.tryLock(LOCK_TIMEOUT_MS);
  } catch (err) {
    acquired = false;
  }
  if (!acquired) {
    throwCoded_('LOCK_TIMEOUT',
      'Sistem sedang memproses laporan lain. Coba lagi beberapa detik lagi.');
  }
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

// ============================================================================
// SHEET ACCESS
// ============================================================================

/** @return {GoogleAppsScript.Spreadsheet.Spreadsheet} */
function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

/**
 * Returns a sheet by name, creating it with a header row if absent.
 * @param {string} name
 * @param {Array<string>} header
 * @param {number=} headerRow default 1
 * @return {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getOrCreate_(name, header, headerRow) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var hr = headerRow || 1;
  if (sh.getLastRow() === 0 && header && header.length) {
    sh.getRange(hr, 1, 1, header.length).setValues([header])
      .setFontWeight('bold').setBackground(PAL.header).setFontColor('#ffffff');
    sh.setFrozenRows(hr);
  }
  return sh;
}

/** @return {GoogleAppsScript.Spreadsheet.Sheet} */
function laporanSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SH_LAPORAN);
  if (sh) return sh;
  var sheets = ss.getSheets();
  if (sheets && sheets.length) {
    var first = sheets[0];
    var nm = first.getName();
    if (nm === 'Sheet1' || nm === 'Sheet 1' || /^Sheet\d+$/.test(nm)) {
      first.setName(SH_LAPORAN);
      return first;
    }
  }
  return ss.insertSheet(SH_LAPORAN);
}

/** @return {GoogleAppsScript.Spreadsheet.Sheet} */
function masterSheet_() {
  var ss = ss_();
  return ss.getSheetByName(SH_MASTER) || ss.insertSheet(SH_MASTER);
}

/** @return {GoogleAppsScript.Spreadsheet.Sheet} */
function operatorSheet_() {
  var sh = getOrCreate_(SH_OPERATOR, OHEADERS, 1);
  return sh;
}

/** @return {GoogleAppsScript.Spreadsheet.Sheet} */
function pekerjaanSheet_() {
  return getOrCreate_(SH_PEKERJAAN, PHEADERS, 1);
}

/** @return {GoogleAppsScript.Spreadsheet.Sheet} */
function auditSheet_() {
  return getOrCreate_(SH_AUDIT, AHEADERS, 1);
}

// ============================================================================
// GENERIC HELPERS
// ============================================================================

/**
 * Reads data rows as 2D arrays. Returns [] when empty.
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sh
 * @param {number} startRow
 * @param {number} ncols
 * @return {Array<Array<*>>}
 */
function readRows_(sh, startRow, ncols) {
  var last = sh.getLastRow();
  if (last < startRow) return [];
  return sh.getRange(startRow, 1, last - startRow + 1, ncols).getValues();
}

/** @return {number} next empty row for simple header-row-1 sheets */
function nextRow_(sh) {
  return Math.max(sh.getLastRow() + 1, 2);
}

/**
 * Interprets a cell value as a boolean.
 * @param {*} v
 * @return {boolean}
 */
function toBool_(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  var s = String(v).trim().toLowerCase();
  return s === 'true' || s === 'ya' || s === 'yes' || s === 'y' || s === '1' || s === 'aktif';
}

/**
 * Interprets the optional Master Aktif cell: blank defaults to true.
 * @param {*} v
 * @return {boolean}
 */
function toAktifBool_(v) {
  if (v === null || v === undefined || String(v).trim() === '') return true;
  var s = String(v).trim().toLowerCase();
  if (s === 'false' || s === 'tidak' || s === 'no' || s === 'n' || s === '0' || s === 'nonaktif') {
    return false;
  }
  return toBool_(v);
}

/** @param {number} n @return {string} */
function pad4_(n) {
  var s = String(n);
  while (s.length < 4) s = '0' + s;
  return s;
}

// ============================================================================
// MASTER (local cache synced from external Master Data Google Sheet link)
// ============================================================================

/**
 * Loads the synced Master table. Cached per execution; call
 * loadMaster_.cache = null after sync.
 *
 * @return {{byId: Object, all: Array<Object>, active: Array<Object>,
 *           gedung: Array<string>, subJobs: Array<string>}}
 */
function loadMaster_() {
  if (loadMaster_.cache) return loadMaster_.cache;

  var sh = masterSheet_();
  var rows = readRows_(sh, MASTER_DATA_START, MCOLS);
  var byId = {};
  var all = [];
  var active = [];
  var gedungSet = {};
  var subSet = {};

  for (var i = 0; i < rows.length; i++) {
    var id = collapseWhitespace_(rows[i][MCOL.ID_TITIK - 1]);
    if (!id) continue;
    var gedung = collapseWhitespace_(rows[i][MCOL.GEDUNG - 1]);
    var sub = collapseWhitespace_(rows[i][MCOL.SUB_PEKERJAAN - 1]);
    var titik = collapseWhitespace_(rows[i][MCOL.TITIK_LOKASI - 1]);
    var label = collapseWhitespace_(rows[i][MCOL.LABEL - 1]) || (gedung + ' | ' + sub + ' | ' + titik);
    var targetVal = toNumber_(rows[i][MCOL.TARGET - 1]);
    var satuan = collapseWhitespace_(rows[i][MCOL.SATUAN - 1]);
    var aktif = toAktifBool_(rows[i][MCOL.AKTIF - 1]);

    var rec = {
      id: id,
      gedung: gedung,
      sub: sub,
      titik: titik,
      label: label,
      target: targetVal,
      satuan: satuan,
      aktif: aktif
    };
    byId[id] = rec;
    all.push(rec);
    if (aktif) {
      active.push(rec);
      if (gedung) gedungSet[gedung] = true;
      if (sub) subSet[sub] = true;
    }
  }

  loadMaster_.cache = {
    byId: byId,
    all: all,
    active: active,
    gedung: Object.keys(gedungSet).sort(),
    subJobs: Object.keys(subSet).sort()
  };
  return loadMaster_.cache;
}

/**
 * Looks up one Master location point by ID or throws a clear coded error.
 * @param {string} idTitik
 * @return {Object}
 */
function requireMasterPoint_(idTitik) {
  var id = collapseWhitespace_(idTitik);
  if (!id) throwCoded_('LOKASI_REQUIRED', 'Pilih titik lokasi.');
  var master = loadMaster_();
  if (!master.all.length) {
    throwCoded_('MASTER_EMPTY',
      'Sheet Master masih kosong. Hubungkan & Sync Master Data dulu lewat menu WPL.');
  }
  var rec = master.byId[id];
  if (!rec) {
    throwCoded_('LOKASI_UNKNOWN',
      'Titik lokasi "' + id + '" tidak ada di Master. Sinkronkan Master atau pilih dari daftar.');
  }
  return rec;
}

// ============================================================================
// OPERATORS (no login wall — Opname-style remembered names + Operator sheet)
// ============================================================================

/**
 * Returns active rows from the Operator sheet.
 * @return {Array<{nama: string, role: string, aktif: boolean}>}
 */
function listOperators_() {
  var sh = ss_().getSheetByName(SH_OPERATOR);
  if (!sh) return [];
  var rows = readRows_(sh, 2, OCOLS);
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var nama = collapseWhitespace_(rows[i][OCOL.NAMA - 1]);
    if (!nama) continue;
    var aktif = toAktifBool_(rows[i][OCOL.AKTIF - 1]);
    if (!aktif) continue;
    out.push({
      nama: nama,
      role: collapseWhitespace_(rows[i][OCOL.ROLE - 1]) || 'teknisi',
      aktif: true
    });
  }
  return out;
}

/**
 * Checks if a name is registered as an active operator in the Operator sheet.
 * @param {string} name
 * @return {boolean}
 */
function isRegisteredOperator_(name) {
  var target = collapseWhitespace_(name).toLowerCase();
  if (!target) return false;
  var ops = listOperators_();
  for (var i = 0; i < ops.length; i++) {
    if (ops[i].nama.toLowerCase() === target) return true;
  }
  return false;
}

/**
 * Returns up to 10 recently used operator names from Script Properties.
 * @return {Array<string>}
 */
function getRecentOperators_() {
  var raw = getScriptProp_(PROP_RECENT_OPERATORS, '');
  if (!raw) return [];
  try {
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

/**
 * Prepends an operator name to the recent list and saves it.
 * @param {string} name
 * @return {Array<string>}
 */
function rememberOperator_(name) {
  var clean = collapseWhitespace_(name);
  if (!clean) return getRecentOperators_();
  var current = getRecentOperators_();
  var next = [clean];
  for (var i = 0; i < current.length && next.length < 10; i++) {
    if (current[i].toLowerCase() !== clean.toLowerCase()) {
      next.push(current[i]);
    }
  }
  setScriptProp_(PROP_RECENT_OPERATORS, JSON.stringify(next));
  return next;
}

/**
 * Best-effort current Google account email hint (may be blank in restricted domains).
 * @return {string}
 */
function getActiveUserHint_() {
  try {
    if (typeof Session !== 'undefined' && Session.getActiveUser) {
      return collapseWhitespace_(Session.getActiveUser().getEmail());
    }
  } catch (err) {}
  return '';
}

// ============================================================================
// LAPORAN — append-only daily progress journal
// ============================================================================

/**
 * Reads all report rows as plain objects, newest first.
 * @param {number=} limit
 * @return {Array<Object>}
 */
function listLaporan_(limit) {
  var last = lastLaporanRow_();
  if (!last || last < DATA_START) return [];
  var sh = laporanSheet_();
  var rows = sh.getRange(DATA_START, 1, last - DATA_START + 1, NCOLS).getValues();
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var rowNum = DATA_START + i;
    if (!collapseWhitespace_(rows[i][COL.ID_LAPORAN - 1]) &&
        !collapseWhitespace_(rows[i][COL.LOKASI - 1])) continue;
    var obj = laporanRowToObject_(rows[i]);
    obj.rowIndex = rowNum;
    out.push(obj);
  }
  out.reverse();
  if (limit && limit > 0) out = out.slice(0, limit);
  return out;
}

/**
 * Converts a 17-element Laporan sheet row into a plain object.
 * @param {Array<*>} row
 * @return {Object}
 */
function laporanRowToObject_(row) {
  return {
    no: row[COL.NO - 1],
    idLaporan: Number(row[COL.ID_LAPORAN - 1]) || collapseWhitespace_(row[COL.ID_LAPORAN - 1]),
    tanggal: normalizeDateCell_(row[COL.TANGGAL - 1]),
    user: collapseWhitespace_(row[COL.USER - 1]),
    astatus: collapseWhitespace_(row[COL.ASTATUS - 1]),
    lokasi: collapseWhitespace_(row[COL.LOKASI - 1]),
    bangunan: collapseWhitespace_(row[COL.BANGUNAN - 1]),
    job: collapseWhitespace_(row[COL.JOB - 1]),
    pekerjaan: collapseWhitespace_(row[COL.PEKERJAAN - 1]),
    tanggalMulai: normalizeDateTimeCell_(row[COL.TANGGAL_MULAI - 1]),
    tanggalSelesai: normalizeDateTimeCell_(row[COL.TANGGAL_SELESAI - 1]),
    progres: row[COL.PROGRES - 1] === '' || row[COL.PROGRES - 1] === null ? null : toNumber_(row[COL.PROGRES - 1]),
    statusPerday: collapseWhitespace_(row[COL.STATUS_PERDAY - 1]),
    keterangan: collapseWhitespace_(row[COL.KETERANGAN - 1]),
    jobStatus: collapseWhitespace_(row[COL.JOB_STATUS - 1]),
    fotoMulai: collapseWhitespace_(row[COL.FOTO_MULAI - 1]),
    fotoSelesai: collapseWhitespace_(row[COL.FOTO_SELESAI - 1])
  };
}

/**
 * Finds the last used data row number in Laporan (ignores pre-formatted empty rows).
 * @return {number} 0 when empty
 */
function lastLaporanRow_() {
  var sh = laporanSheet_();
  var last = sh.getLastRow();
  if (last < DATA_START) return 0;
  var vals = sh.getRange(DATA_START, 1, last - DATA_START + 1, COL.LOKASI).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    var hasId = collapseWhitespace_(vals[i][COL.ID_LAPORAN - 1]) !== '';
    var hasLoc = collapseWhitespace_(vals[i][COL.LOKASI - 1]) !== '';
    if (hasId || hasLoc) return DATA_START + i;
  }
  return 0;
}

/**
 * Allocates the next global IdLaporan. Caller must hold the lock.
 * @return {number}
 */
function nextIdLaporan_() {
  var last = lastLaporanRow_();
  if (!last || last < DATA_START) return 1;
  var sh = laporanSheet_();
  var vals = sh.getRange(DATA_START, COL.ID_LAPORAN, last - DATA_START + 1, 1).getValues();
  var max = 0;
  for (var i = 0; i < vals.length; i++) {
    var n = Number(vals[i][0]);
    if (isFinite(n) && n > max) max = n;
  }
  return max + 1;
}

/**
 * Appends one report row and verifies identity columns landed. Caller holds the lock.
 * @param {Object} r
 * @return {{row: number, idLaporan: number, no: number}}
 */
function appendLaporan_(r) {
  var sh = laporanSheet_();
  var prevLast = lastLaporanRow_();
  var rowNum = prevLast ? prevLast + 1 : DATA_START;
  if (rowNum < DATA_START) rowNum = DATA_START;

  var row = new Array(NCOLS);
  row[COL.NO - 1] = r.no;
  row[COL.ID_LAPORAN - 1] = r.idLaporan;
  row[COL.TANGGAL - 1] = sanitizeCell_(r.tanggal);
  row[COL.USER - 1] = sanitizeCell_(r.user);
  row[COL.ASTATUS - 1] = sanitizeCell_(r.astatus);
  row[COL.LOKASI - 1] = sanitizeCell_(r.lokasi);
  row[COL.BANGUNAN - 1] = sanitizeCell_(r.bangunan);
  row[COL.JOB - 1] = sanitizeCell_(r.job);
  row[COL.PEKERJAAN - 1] = sanitizeCell_(r.pekerjaan);
  row[COL.TANGGAL_MULAI - 1] = sanitizeCell_(r.tanggalMulai);
  row[COL.TANGGAL_SELESAI - 1] = sanitizeCell_(r.tanggalSelesai);
  row[COL.PROGRES - 1] = r.progres;
  row[COL.STATUS_PERDAY - 1] = sanitizeCell_(r.statusPerday);
  row[COL.KETERANGAN - 1] = sanitizeCell_(r.keterangan);
  row[COL.JOB_STATUS - 1] = sanitizeCell_(r.jobStatus);
  row[COL.FOTO_MULAI - 1] = sanitizeCell_(r.fotoMulai);
  row[COL.FOTO_SELESAI - 1] = sanitizeCell_(r.fotoSelesai);

  sh.getRange(rowNum, 1, 1, NCOLS).setValues([row]);

  var idBack = sh.getRange(rowNum, COL.ID_LAPORAN).getValue();
  var lokasiBack = sh.getRange(rowNum, COL.LOKASI).getValue();

  if (Number(idBack) !== Number(r.idLaporan)) {
    throwCoded_('WRITE_UNVERIFIED',
      'Laporan gagal diverifikasi setelah ditulis (baris ' + rowNum + ', IdLaporan=' + idBack + ').');
  }
  if (collapseWhitespace_(lokasiBack) !== collapseWhitespace_(r.lokasi)) {
    throwCoded_('WRITE_UNVERIFIED',
      'Lokasi tidak cocok setelah ditulis (baris ' + rowNum + ', ' + lokasiBack + ' != ' + r.lokasi + ').');
  }

  return { row: rowNum, idLaporan: r.idLaporan, no: r.no };
}

// ============================================================================
// _PEKERJAAN — work item registry (hidden)
// ============================================================================

/**
 * Lists work items from _Pekerjaan, newest first.
 * @param {boolean=} onlyOpen when true, excludes status === 'Selesai'
 * @return {Array<Object>}
 */
function listPekerjaan_(onlyOpen) {
  var rows = readRows_(pekerjaanSheet_(), 2, PCOLS);
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var id = collapseWhitespace_(rows[i][PCOL.ID_PEKERJAAN - 1]);
    if (!id) continue;
    var obj = pekerjaanRowToObject_(rows[i]);
    if (onlyOpen && obj.status === 'Selesai') continue;
    out.push(obj);
  }
  out.reverse();
  return out;
}

/**
 * Finds a work item by id.
 * @param {string} id
 * @return {{row: number, obj: Object}|null}
 */
function findPekerjaan_(id) {
  var target = collapseWhitespace_(id);
  if (!target) return null;
  var rows = readRows_(pekerjaanSheet_(), 2, PCOLS);
  for (var i = 0; i < rows.length; i++) {
    if (collapseWhitespace_(rows[i][PCOL.ID_PEKERJAAN - 1]) === target) {
      return { row: i + 2, obj: pekerjaanRowToObject_(rows[i]) };
    }
  }
  return null;
}

/**
 * @param {Array<*>} row
 * @return {Object}
 */
function pekerjaanRowToObject_(row) {
  return {
    idPekerjaan: collapseWhitespace_(row[PCOL.ID_PEKERJAAN - 1]),
    lokasi: collapseWhitespace_(row[PCOL.LOKASI - 1]),
    bangunan: collapseWhitespace_(row[PCOL.BANGUNAN - 1]),
    job: collapseWhitespace_(row[PCOL.JOB - 1]),
    pekerjaan: collapseWhitespace_(row[PCOL.PEKERJAAN - 1]),
    tanggalAssign: normalizeDateCell_(row[PCOL.TANGGAL_ASSIGN - 1]),
    status: collapseWhitespace_(row[PCOL.STATUS - 1]),
    progres: row[PCOL.PROGRES - 1] === '' || row[PCOL.PROGRES - 1] === null ? null : Number(row[PCOL.PROGRES - 1]),
    totalLaporan: Number(row[PCOL.TOTAL_LAPORAN - 1] || 0),
    dibuatAt: normalizeDateTimeCell_(row[PCOL.DIBUAT_AT - 1]),
    dibuatOleh: collapseWhitespace_(row[PCOL.DIBUAT_OLEH - 1])
  };
}

/**
 * Allocates the next work-item id (WI-0001). Caller holds the lock.
 * @return {string}
 */
function nextIdPekerjaan_() {
  var sh = pekerjaanSheet_();
  var last = sh.getLastRow();
  if (last < 2) return 'WI-0001';
  var vals = sh.getRange(2, PCOL.ID_PEKERJAAN, last - 1, 1).getValues();
  var max = 0;
  for (var i = 0; i < vals.length; i++) {
    var m = String(vals[i][0]).match(/^WI-(\d+)$/);
    if (m) {
      var n = Number(m[1]);
      if (n > max) max = n;
    }
  }
  return 'WI-' + pad4_(max + 1);
}

/**
 * Appends a work item. Caller holds the lock.
 * @param {Object} w
 * @return {string}
 */
function appendPekerjaan_(w) {
  var sh = pekerjaanSheet_();
  var rowNum = nextRow_(sh);
  var row = new Array(PCOLS);
  row[PCOL.ID_PEKERJAAN - 1] = sanitizeCell_(w.idPekerjaan);
  row[PCOL.LOKASI - 1] = sanitizeCell_(w.lokasi);
  row[PCOL.BANGUNAN - 1] = sanitizeCell_(w.bangunan);
  row[PCOL.JOB - 1] = sanitizeCell_(w.job);
  row[PCOL.PEKERJAAN - 1] = sanitizeCell_(w.pekerjaan);
  row[PCOL.TANGGAL_ASSIGN - 1] = sanitizeCell_(w.tanggalAssign);
  row[PCOL.STATUS - 1] = sanitizeCell_(w.status || 'InProgress');
  row[PCOL.PROGRES - 1] = (w.progres === null || w.progres === undefined) ? '' : w.progres;
  row[PCOL.TOTAL_LAPORAN - 1] = 0;
  row[PCOL.DIBUAT_AT - 1] = sanitizeCell_(w.dibuatAt || nowIso_());
  row[PCOL.DIBUAT_OLEH - 1] = sanitizeCell_(w.dibuatOleh);
  sh.getRange(rowNum, 1, 1, PCOLS).setValues([row]);
  return w.idPekerjaan;
}

/**
 * Updates the denormalised summary of a work item.
 * @param {string} idPekerjaan
 * @param {{status: string, progres: (number|null), totalLaporan: number}} s
 * @return {boolean}
 */
function updatePekerjaanSummary_(idPekerjaan, s) {
  var found = findPekerjaan_(idPekerjaan);
  if (!found) return false;
  var sh = pekerjaanSheet_();
  sh.getRange(found.row, PCOL.STATUS, 1, 3).setValues([[
    sanitizeCell_(s.status),
    (s.progres === null || s.progres === undefined) ? '' : s.progres,
    s.totalLaporan
  ]]);
  return true;
}

// ============================================================================
// _AUDIT — photo hashes, input time, idempotency key, source
// ============================================================================

/**
 * Appends an audit row. Caller holds the lock.
 * @param {Object} a
 */
function appendAudit_(a) {
  var sh = auditSheet_();
  var rowNum = nextRow_(sh);
  var row = new Array(ACOLS);
  row[ACOL.ID_LAPORAN - 1] = a.idLaporan;
  row[ACOL.ID_PEKERJAAN - 1] = sanitizeCell_(a.idPekerjaan);
  row[ACOL.INPUT_AT - 1] = sanitizeCell_(a.inputAt);
  row[ACOL.FOTO_MULAI_SHA - 1] = sanitizeCell_(a.fotoMulaiSha);
  row[ACOL.FOTO_SELESAI_SHA - 1] = sanitizeCell_(a.fotoSelesaiSha);
  row[ACOL.VERIFIED - 1] = !!a.verified;
  row[ACOL.TXN_ID - 1] = sanitizeCell_(a.txnId);
  row[ACOL.SOURCE - 1] = sanitizeCell_(a.source || 'dialog');
  sh.getRange(rowNum, 1, 1, ACOLS).setValues([row]);
}

/**
 * Reads _Audit in one pass and builds lookup maps by IdLaporan and IdPekerjaan.
 * @return {{byLaporan: Object, countByPekerjaan: Object}}
 */
function listAuditMap_() {
  var rows = readRows_(auditSheet_(), 2, ACOLS);
  var byLaporan = {};
  var countByPekerjaan = {};
  for (var i = 0; i < rows.length; i++) {
    var idLap = collapseWhitespace_(rows[i][ACOL.ID_LAPORAN - 1]);
    if (!idLap) continue;
    var idPek = collapseWhitespace_(rows[i][ACOL.ID_PEKERJAAN - 1]);
    var obj = {
      idLaporan: Number(idLap) || idLap,
      idPekerjaan: idPek,
      inputAt: normalizeDateTimeCell_(rows[i][ACOL.INPUT_AT - 1]),
      fotoMulaiSha: collapseWhitespace_(rows[i][ACOL.FOTO_MULAI_SHA - 1]),
      fotoSelesaiSha: collapseWhitespace_(rows[i][ACOL.FOTO_SELESAI_SHA - 1]),
      verified: toBool_(rows[i][ACOL.VERIFIED - 1]),
      txnId: collapseWhitespace_(rows[i][ACOL.TXN_ID - 1]),
      source: collapseWhitespace_(rows[i][ACOL.SOURCE - 1]) || 'dialog'
    };
    byLaporan[String(idLap)] = obj;
    if (idPek) {
      countByPekerjaan[idPek] = (countByPekerjaan[idPek] || 0) + 1;
    }
  }
  return { byLaporan: byLaporan, countByPekerjaan: countByPekerjaan };
}

/**
 * Counts reports belonging to a work item.
 * @param {string} idPekerjaan
 * @return {number}
 */
function countLaporanFor_(idPekerjaan) {
  var target = collapseWhitespace_(idPekerjaan);
  if (!target) return 0;
  return listAuditMap_().countByPekerjaan[target] || 0;
}

/**
 * Reads the audit record for one report id.
 * @param {number|string} idLaporan
 * @return {Object|null}
 */
function findAudit_(idLaporan) {
  return listAuditMap_().byLaporan[String(idLaporan)] || null;
}
