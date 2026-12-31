/**
 * ============================================================================
 * DummyData.gs — Safe dummy report generator, inspector & marker-only remover.
 * ============================================================================
 *
 * SAFETY RULES (matching Opname/):
 *   1. Generate is ADDITIVE — appends rows using real svcSubmitReport(), never
 *      overwriting or clearing existing data.
 *   2. Every dummy row carries [DUMMY-XXXXXXXX] in Keterangan and
 *      Source = 'dummy' in _Audit.
 *   3. Removal deletes ONLY rows carrying the [DUMMY-...] marker (bottom-up),
 *      so real operator reports are never touched even if rows were moved.
 */

/**
 * Generates sample progress reports drawing locations from the synced Master.
 *
 * @param {number=} count default 5
 * @param {{user: string}=} opts
 * @return {Object} result envelope
 */
function wplGenerateDummy(count, opts) {
  return guarded_(function () {
    var n = Math.min(Math.max(Number(count) || 5, 1), 30);
    var options = opts || {};
    var master = loadMaster_();
    if (!master.active.length) {
      throwCoded_('MASTER_EMPTY',
        'Sheet Master masih kosong. Hubungkan Master atau jalankan "Buat Template Sheet Master" lebih dulu.');
    }

    var batchId = 'DUMMY-' + sha256Hex_(String(Date.now()) + Math.random()).substring(0, 8).toUpperCase();
    var marker = '[' + batchId + ']';
    var sampleUsers = ['Guntur', 'Fathur', 'Prasetya', 'Tio'];
    var sampleNotes = [
      'Pemasangan berjalan normal',
      'Menunggu material pendukung tiba di lokasi',
      'Finishing dan perapihan jalur',
      'Koordinasi jalur antar-sub pekerjaan'
    ];
    var created = [];
    var now = Date.now();

    for (var i = 0; i < n; i++) {
      var pt = master.active[i % master.active.length];
      var pct = ((i * 20 + 20) % 100) || 100;
      var statusPerday = pct === 100 ? 'Closed' : 'Open';
      var jobStatus = pct === 100 ? 'Selesai' : 'InProgress';
      var startDt = new Date(now - (n - i) * 3600000);
      var endDt = new Date(startDt.getTime() + 1800000);
      var operator = collapseWhitespace_(options.user) || sampleUsers[i % sampleUsers.length];

      var res = svcSubmitReport({
        txnId: 'dummy-' + batchId + '-' + i,
        idPekerjaan: '',
        user: operator,
        astatus: '',
        lokasi: pt.id,
        pekerjaan: pt.titik,
        tanggalMulai: formatDateTime_(startDt),
        tanggalSelesai: formatDateTime_(endDt),
        progres: pct,
        statusPerday: statusPerday,
        keterangan: sampleNotes[i % sampleNotes.length] + ' ' + marker,
        jobStatus: jobStatus,
        fotoMulai: '',
        fotoSelesai: '',
        source: 'dummy'
      });

      if (!res.ok) {
        throwCoded_(res.code, res.message);
      }
      created.push(res.data);
    }

    return {
      batchId: batchId,
      marker: marker,
      createdCount: created.length,
      items: created
    };
  })();
}

/**
 * Counts existing dummy rows and batch markers without modifying anything.
 * @return {Object} result envelope
 */
function wplInspectDummy() {
  return guarded_(function () {
    var rows = listLaporan_(0);
    var batches = {};
    var dummyRows = [];

    for (var i = 0; i < rows.length; i++) {
      var m = String(rows[i].keterangan || '').match(/\[(DUMMY-[A-Z0-9]+)\]/);
      if (m) {
        batches[m[1]] = (batches[m[1]] || 0) + 1;
        dummyRows.push({
          rowIndex: rows[i].rowIndex,
          idLaporan: rows[i].idLaporan,
          lokasi: rows[i].lokasi,
          batch: m[1]
        });
      }
    }

    return {
      totalDummy: dummyRows.length,
      batches: batches,
      rows: dummyRows
    };
  })();
}

/**
 * Removes dummy rows matching either all markers or a specific batchId.
 * Deletes bottom-up inside withLock_(). Real rows are never deleted.
 *
 * @param {{all: boolean, marker: string}=} opts
 * @return {Object} result envelope
 */
function wplRemoveDummy(opts) {
  return guarded_(function () {
    var o = opts || { all: true };
    var targetMarker = collapseWhitespace_(o.marker).replace(/^\[|\]$/g, '');

    return withLock_(function () {
      var rows = listLaporan_(0);
      var auditMap = listAuditMap_().byLaporan;
      var toDelete = [];
      var touchedPekerjaan = {};

      for (var i = 0; i < rows.length; i++) {
        var m = String(rows[i].keterangan || '').match(/\[(DUMMY-[A-Z0-9]+)\]/);
        if (!m) continue;
        if (targetMarker && m[1] !== targetMarker) continue;
        toDelete.push(rows[i].rowIndex);
        var au = auditMap[String(rows[i].idLaporan)];
        if (au && au.idPekerjaan) touchedPekerjaan[au.idPekerjaan] = true;
      }

      if (!toDelete.length) {
        return { removedCount: 0, message: 'Tidak ada baris dummy yang ditemukan.' };
      }

      toDelete.sort(function (a, b) { return b - a; }); // bottom-up
      var sh = laporanSheet_();
      for (var d = 0; d < toDelete.length; d++) {
        sh.deleteRow(toDelete[d]);
      }

      // Remove dummy-only work items from _Pekerjaan so "Lanjutkan Pekerjaan" stays clean
      var remainingLaporan = listLaporan_(0);
      var livePekerjaan = {};
      for (var r = 0; r < remainingLaporan.length; r++) {
        var remAu = auditMap[String(remainingLaporan[r].idLaporan)];
        if (remAu && remAu.idPekerjaan) livePekerjaan[remAu.idPekerjaan] = true;
      }
      var pRows = readRows_(pekerjaanSheet_(), 2, PCOLS);
      var pToDelete = [];
      for (var p = 0; p < pRows.length; p++) {
        var wi = collapseWhitespace_(pRows[p][PCOL.ID_PEKERJAAN - 1]);
        if (wi && touchedPekerjaan[wi] && !livePekerjaan[wi]) {
          pToDelete.push(p + 2);
        }
      }
      pToDelete.sort(function (a, b) { return b - a; });
      var pSh = pekerjaanSheet_();
      for (var pd = 0; pd < pToDelete.length; pd++) {
        pSh.deleteRow(pToDelete[pd]);
      }

      return {
        removedCount: toDelete.length,
        removedWorkItems: pToDelete.length,
        message: toDelete.length + ' baris dummy dihapus.'
      };
    });
  })();
}

/** Menu wrapper: asks how many dummy rows to generate. */
function wplGenerateDummyPrompt() {
  if (!verifyAppSignature()) {
    alertUser_('Peringatan Kritis', 'Integritas sistem tidak valid.');
    return;
  }
  var count = 5;
  try {
    var ui = SpreadsheetApp.getUi();
    var resp = ui.prompt('Buat Data Dummy',
      'Masukkan jumlah laporan contoh (1-30). Setiap baris ditandai [DUMMY-...] agar mudah dihapus:',
      ui.ButtonSet.OK_CANCEL);
    if (resp.getSelectedButton() !== ui.Button.OK) return;
    count = Number(resp.getResponseText()) || 5;
  } catch (err) {}

  var res = wplGenerateDummy(count);
  if (res.ok) {
    alertUser_('Data Dummy Dibuat',
      res.data.createdCount + ' laporan contoh ditambahkan.\nBatch: ' + res.data.marker);
  } else {
    alertUser_('Gagal Membuat Dummy', res.message);
  }
}

/** Menu wrapper: removes dummy rows after showing count. */
function wplRemoveDummyPrompt() {
  var info = wplInspectDummy();
  if (!info.ok) {
    alertUser_('Error', info.message);
    return;
  }
  if (!info.data.totalDummy) {
    alertUser_('Data Dummy', 'Tidak ada baris dummy di sheet Laporan.');
    return;
  }
  var ok = confirmUser_('Hapus Data Dummy',
    'Ditemukan ' + info.data.totalDummy + ' baris dummy ([DUMMY-...]).\n' +
    'Data laporan asli TIDAK akan disentuh.\n\nLanjutkan hapus?');
  if (!ok) return;

  var res = wplRemoveDummy({ all: true });
  alertUser_(res.ok ? 'Selesai' : 'Gagal',
    res.ok ? res.data.message : res.message);
}
