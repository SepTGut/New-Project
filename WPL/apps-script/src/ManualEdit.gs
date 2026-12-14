/**
 * ============================================================================
 * ManualEdit.gs — Direct sheet typing support via onEdit(e).
 * ============================================================================
 *
 * Allows operators to pick/type a Lokasi (ID Titik) directly in row 7+ of the
 * Laporan sheet and automatically fills system & Master columns (No, IdLaporan,
 * Tanggal, Bangunan, Job, Pekerjaan, defaults, _Pekerjaan, _Audit), as well as
 * marking Astatus ✅ when a registered Operator name is typed.
 *
 * Toggleable via Script Property MANUAL_EDIT_ENABLED (true / false).
 */

/**
 * Checks whether direct manual sheet typing is enabled.
 * @return {boolean}
 */
function isManualEditEnabled_() {
  var raw = collapseWhitespace_(getScriptProp_(PROP_MANUAL_EDIT, 'true')).toLowerCase();
  return raw !== 'false' && raw !== '0' && raw !== 'no';
}

/**
 * Enables or disables direct manual sheet typing.
 * @param {boolean} enabled
 * @return {Object}
 */
function wplSetManualEdit(enabled) {
  return guarded_(function () {
    var flag = !!enabled;
    setScriptProp_(PROP_MANUAL_EDIT, flag ? 'true' : 'false');
    return { manualEditEnabled: flag };
  })();
}

/**
 * Menu wrapper to toggle direct manual typing on/off.
 * @return {Object}
 */
function wplToggleManualEdit() {
  return guarded_(function () {
    var next = !isManualEditEnabled_();
    setScriptProp_(PROP_MANUAL_EDIT, next ? 'true' : 'false');
    var msg = 'Input manual langsung di sheet Laporan sekarang: ' +
              (next ? 'AKTIF' : 'NONAKTIF') + '.';
    alertUser_('Input Manual', msg);
    return { manualEditEnabled: next };
  })();
}

/**
 * Simple onEdit trigger installed automatically by Google Sheets.
 * Enforces verifyAppSignature() before touching any cells.
 *
 * @param {Object} e
 */
function onEdit(e) {
  if (typeof verifyAppSignature !== 'function' || !verifyAppSignature()) return;
  if (!isManualEditEnabled_()) return;
  if (!e || !e.range) return;

  var rng = e.range;
  var sh = rng.getSheet();
  if (!sh || sh.getName() !== SH_LAPORAN) return;

  var startRow = rng.getRow();
  var numRows = rng.getNumRows();
  var startCol = rng.getColumn();
  var numCols = rng.getNumColumns();

  if (startRow < DATA_START) return;
  if (numRows !== 1) return;

  try {
    handleLaporanManualEdit_(sh, startRow, startCol, numCols);
  } catch (err) {
    console.log('ManualEdit note: ' + err.message);
  }
}

/**
 * Processes a single-row manual edit in Laporan.
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sh
 * @param {number} rowNum
 * @param {number} startCol
 * @param {number} numCols
 */
function handleLaporanManualEdit_(sh, rowNum, startCol, numCols) {
  var endCol = startCol + numCols - 1;
  var touchedLokasi = startCol <= COL.LOKASI && endCol >= COL.LOKASI;
  var touchedUser = startCol <= COL.USER && endCol >= COL.USER;
  var touchedProgres = startCol <= COL.PROGRES && endCol >= COL.PROGRES;

  if (!touchedLokasi && !touchedUser && !touchedProgres) return;

  if (touchedLokasi) {
    var rawLoc = collapseWhitespace_(sh.getRange(rowNum, COL.LOKASI).getValue());
    if (rawLoc) {
      var master = loadMaster_();
      var pt = master.byId[rawLoc];
      if (!pt) {
        toastUser_('ID Lokasi "' + rawLoc + '" tidak ada di sheet Master.', 'Lokasi Tidak Dikenal');
      } else {
        withLock_(function () {
          var rowVals = sh.getRange(rowNum, 1, 1, NCOLS).getValues()[0];
          var now = new Date();
          var todayStr = formatDateOnly_(now);
          var nowStr = formatDateTime_(now);

          var no = rowVals[COL.NO - 1] ? rowVals[COL.NO - 1] : (rowNum - DATA_START + 1);
          var idLap = Number(rowVals[COL.ID_LAPORAN - 1]) || nextIdLaporan_();
          var tanggal = rowVals[COL.TANGGAL - 1] ? normalizeDateCell_(rowVals[COL.TANGGAL - 1]) : todayStr;
          var userVal = collapseWhitespace_(rowVals[COL.USER - 1]);
          var astatus = collapseWhitespace_(rowVals[COL.ASTATUS - 1]);
          if (!astatus && userVal && isRegisteredOperator_(userVal)) {
            astatus = '\u2705';
          }
          var pekerjaan = collapseWhitespace_(rowVals[COL.PEKERJAAN - 1]) || pt.titik;
          var mulai = rowVals[COL.TANGGAL_MULAI - 1] ? rowVals[COL.TANGGAL_MULAI - 1] : nowStr;
          var statusPerday = collapseWhitespace_(rowVals[COL.STATUS_PERDAY - 1]) || 'Open';
          var jobStatus = collapseWhitespace_(rowVals[COL.JOB_STATUS - 1]) || 'InProgress';

          sh.getRange(rowNum, COL.NO, 1, 3).setValues([[no, idLap, tanggal]]);
          if (astatus && !rowVals[COL.ASTATUS - 1]) {
            sh.getRange(rowNum, COL.ASTATUS).setValue(astatus);
          }
          sh.getRange(rowNum, COL.BANGUNAN, 1, 4).setValues([[
            sanitizeCell_(pt.gedung),
            sanitizeCell_(pt.sub),
            sanitizeCell_(pekerjaan),
            mulai
          ]]);
          if (!rowVals[COL.STATUS_PERDAY - 1]) {
            sh.getRange(rowNum, COL.STATUS_PERDAY).setValue(statusPerday);
          }
          if (!rowVals[COL.JOB_STATUS - 1]) {
            sh.getRange(rowNum, COL.JOB_STATUS).setValue(jobStatus);
          }

          // Register _Pekerjaan + _Audit once for this row
          if (!findAudit_(idLap)) {
            var idPekerjaan = nextIdPekerjaan_();
            var progVal = toNumber_(rowVals[COL.PROGRES - 1]);
            appendPekerjaan_({
              idPekerjaan: idPekerjaan,
              lokasi: pt.id,
              bangunan: pt.gedung,
              job: pt.sub,
              pekerjaan: pekerjaan,
              tanggalAssign: tanggal,
              status: jobStatus,
              progres: progVal,
              dibuatAt: nowIso_(),
              dibuatOleh: userVal || 'Manual Sheet'
            });
            appendAudit_({
              idLaporan: idLap,
              idPekerjaan: idPekerjaan,
              inputAt: nowIso_(),
              fotoMulaiSha: '',
              fotoSelesaiSha: '',
              verified: true,
              txnId: 'manual-' + idLap,
              source: 'manual'
            });
            updatePekerjaanSummary_(idPekerjaan, {
              status: jobStatus,
              progres: progVal,
              totalLaporan: 1
            });
          }
        });
      }
    }
  }

  if (touchedUser) {
    var uname = collapseWhitespace_(sh.getRange(rowNum, COL.USER).getValue());
    if (uname && !collapseWhitespace_(sh.getRange(rowNum, COL.ASTATUS).getValue())) {
      if (isRegisteredOperator_(uname)) {
        sh.getRange(rowNum, COL.ASTATUS).setValue('\u2705');
      }
    }
    if (uname) rememberOperator_(uname);
  }

  if (touchedProgres) {
    var rawProg = sh.getRange(rowNum, COL.PROGRES).getValue();
    if (rawProg !== '' && rawProg !== null) {
      var parsed = toNumber_(rawProg);
      if (parsed === null || parsed < 0 || parsed > 100) {
        toastUser_('Kolom Progres harus angka 0-100 (%). Kuantitas teks taruh di Keterangan.',
          'Progres Tidak Valid');
      } else if (typeof rawProg === 'string') {
        sh.getRange(rowNum, COL.PROGRES).setValue(round2_(parsed));
      }
    }
  }
}
