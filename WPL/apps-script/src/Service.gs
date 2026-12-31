/**
 * ============================================================================
 * Service.gs — UI-agnostic core API (sheet-native today, wabot-ready later).
 * ============================================================================
 *
 * Every svc* function runs through guarded_(), which:
 *   1. Enforces About.gs system integrity verification (SIGNATURE_INVALID lock).
 *   2. Returns a uniform {ok, data, code, message} envelope.
 *
 * Because this layer contains zero SpreadsheetApp.getUi() or HtmlService calls,
 * connecting a WhatsApp bot later only requires a thin webhook calling these
 * exact same functions with source: 'whatsapp'.
 */

// ============================================================================
// BOOTSTRAP & QUERIES
// ============================================================================

/**
 * Returns reference data and Master configuration for dialogs or external bots.
 * @return {Object}
 */
function svcGetBootstrap() {
  return guarded_(function () {
    var master = loadMaster_();
    var cfg = getMasterConfig_();
    var regOps = listOperators_();
    return {
      gedung: master.gedung,
      subPekerjaan: master.subJobs.length ? master.subJobs : SUB_DEFAULT,
      statusPerday: STATUS_PERDAY_VALID,
      jobStatus: JOB_STATUS_VALID,
      astatus: ASTATUS_VALID,
      photoMaxBytes: PHOTO_MAX_BYTES,
      timezone: tz_(),
      today: formatDateOnly_(new Date()),
      nowLocal: Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm"),
      recentOperators: getRecentOperators_(),
      registeredOperators: regOps.map(function (o) { return o.nama; }),
      activeUserHint: getActiveUserHint_(),
      masterStats: {
        total: master.all.length,
        active: master.active.length,
        buildings: master.gedung.length,
        subJobs: master.subJobs
      },
      masterConfig: cfg,
      about: {
        appName: ABOUT_CONFIG.APP_NAME,
        version: ABOUT_CONFIG.VERSION,
        author: ABOUT_CONFIG.AUTHOR,
        institution: ABOUT_CONFIG.INSTITUTION
      }
    };
  })();
}

/**
 * Returns active Master points filtered by building, sub-job, and/or search query.
 * @param {string=} gedung
 * @param {string=} sub
 * @param {string=} query
 * @return {Object}
 */
function svcGetMasterPoints(gedung, sub, query) {
  return guarded_(function () {
    var g = collapseWhitespace_(gedung);
    var s = collapseWhitespace_(sub);
    var q = collapseWhitespace_(query);
    var active = loadMaster_().active;
    var filtered = [];

    for (var i = 0; i < active.length; i++) {
      if (g && active[i].gedung !== g) continue;
      if (s && active[i].sub !== s) continue;
      filtered.push(active[i]);
    }
    if (q) {
      filtered = searchMasterPoints_(filtered, q);
    }
    return filtered;
  })();
}

/**
 * Returns work items from _Pekerjaan (resolves the empty "Lanjutkan" bug).
 * @param {boolean=} onlyOpen default true
 * @return {Object}
 */
function svcGetPekerjaanList(onlyOpen) {
  return guarded_(function () {
    var openOnly = (onlyOpen === undefined || onlyOpen === null) ? true : !!onlyOpen;
    return listPekerjaan_(openOnly);
  })();
}

/**
 * Computes percentage from a done quantity and a Master point's Target.
 * @param {*} done
 * @param {*} target
 * @return {Object}
 */
function svcComputeVolumePercent(done, target) {
  return guarded_(function () {
    return computePercentFromVolume_(done, target);
  })();
}

/**
 * Returns active registered operators with role details from the Operator sheet.
 * @return {Object}
 */
function svcListOperators() {
  return guarded_(function () {
    return listOperators_();
  })();
}

// ============================================================================
// SUBMIT PROGRESS REPORT
// ============================================================================

/**
 * Submits one daily progress report.
 *
 * @param {Object} p {
 *   txnId, idPekerjaan ('' = new work item),
 *   user, astatus, lokasi, pekerjaan,
 *   tanggalMulai, tanggalSelesai,
 *   progres (0..100), statusPerday, keterangan, jobStatus,
 *   fotoMulai, fotoSelesai, source ('dialog'|'manual'|'whatsapp'|'web'|'dummy')
 * }
 * @return {Object}
 */
function svcSubmitReport(p) {
  return guarded_(function () {
    var data = p || {};

    // ---- 1. idempotency ----
    var txnId = collapseWhitespace_(data.txnId);
    var claim = claimTxn_(txnId);
    if (!claim.claimed) {
      throwCoded_('DUPLICATE_SUBMIT',
        'Laporan ini sudah terkirim. Tidak dikirim dua kali.');
    }

    // ---- 2. operator identity (no-login-wall Opname pattern) ----
    var user = collapseWhitespace_(data.user);
    if (!user) {
      throwCoded_('USER_REQUIRED', 'Isi nama pelapor / teknisi terlebih dahulu.');
    }

    // ---- 3. enums ----
    var statusPerday = collapseWhitespace_(data.statusPerday) || 'Open';
    if (STATUS_PERDAY_VALID.indexOf(statusPerday) === -1) {
      throwCoded_('STATUS_INVALID', 'Status harian harus Open atau Closed.');
    }

    var jobStatus = collapseWhitespace_(data.jobStatus) || 'InProgress';
    if (JOB_STATUS_VALID.indexOf(jobStatus) === -1) {
      throwCoded_('JOB_STATUS_INVALID',
        'Job status harus InProgress, Selesai, atau Ditunda.');
    }

    var astatus = (data.astatus === undefined || data.astatus === null)
      ? '' : String(data.astatus).trim();
    if (!astatus && isRegisteredOperator_(user)) {
      astatus = '\u2705';
    }
    if (ASTATUS_VALID.indexOf(astatus) === -1) {
      throwCoded_('ASTATUS_INVALID', 'Nilai status akun tidak dikenal.');
    }

    // ---- 4. location ----
    var point = requireMasterPoint_(data.lokasi);

    // ---- 5. percentage ----
    var progres = normalizeProgres_(data.progres);

    // ---- 6. times ----
    var mulai = parseDateTime_(data.tanggalMulai);
    if (!mulai) {
      throwCoded_('TANGGAL_MULAI_REQUIRED', 'Isi tanggal dan jam mulai kerja.');
    }
    var selesai = parseDateTime_(data.tanggalSelesai);
    if (selesai && selesai.getTime() < mulai.getTime()) {
      throwCoded_('WAKTU_TIDAK_VALID',
        'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
    }

    var keterangan = collapseWhitespace_(data.keterangan);
    var pekerjaanText = collapseWhitespace_(data.pekerjaan) || point.titik;
    var source = collapseWhitespace_(data.source) || 'dialog';

    // ---- 7-11: atomic under lock ----
    return withLock_(function () {
      var idPekerjaan = collapseWhitespace_(data.idPekerjaan);
      var isNew = !idPekerjaan;
      var tanggalAssign;

      if (isNew) {
        idPekerjaan = nextIdPekerjaan_();
        tanggalAssign = formatDateOnly_(new Date());
      } else {
        var found = findPekerjaan_(idPekerjaan);
        if (!found) {
          throwCoded_('PEKERJAAN_UNKNOWN',
            'ID pekerjaan "' + idPekerjaan + '" tidak ditemukan.');
        }
        tanggalAssign = normalizeDateCell_(found.obj.tanggalAssign) ||
                        formatDateOnly_(new Date());
      }

      // ---- verified Drive photo upload ----
      var stamp = formatDateOnly_(new Date());
      var base = point.id + '_' + stamp + '_' + Date.now();
      var fotoMulai = savePhotoOptional_(data.fotoMulai, base + '_mulai.jpg');
      var fotoSelesai = savePhotoOptional_(data.fotoSelesai, base + '_selesai.jpg');

      var warnings = [];
      if (fotoMulai.shareWarning) warnings.push(fotoMulai.shareWarning);
      if (fotoSelesai.shareWarning) warnings.push(fotoSelesai.shareWarning);

      // ---- sequences ----
      var idLaporan = nextIdLaporan_();
      var prevLast = lastLaporanRow_();
      var no = prevLast ? prevLast - DATA_START + 2 : 1;

      // ---- append Laporan (verified read-back) ----
      var written = appendLaporan_({
        no: no,
        idLaporan: idLaporan,
        tanggal: tanggalAssign,
        user: user,
        astatus: astatus,
        lokasi: point.id,
        bangunan: point.gedung,
        job: point.sub,
        pekerjaan: pekerjaanText,
        tanggalMulai: formatDateTime_(mulai),
        tanggalSelesai: selesai ? formatDateTime_(selesai) : '',
        progres: progres,
        statusPerday: statusPerday,
        keterangan: keterangan,
        jobStatus: jobStatus,
        fotoMulai: fotoMulai.url,
        fotoSelesai: fotoSelesai.url
      });

      // ---- append _Audit ----
      appendAudit_({
        idLaporan: idLaporan,
        idPekerjaan: idPekerjaan,
        inputAt: nowIso_(),
        fotoMulaiSha: fotoMulai.sha256,
        fotoSelesaiSha: fotoSelesai.sha256,
        verified: true,
        txnId: txnId,
        source: source
      });

      // ---- work item summary ----
      if (isNew) {
        appendPekerjaan_({
          idPekerjaan: idPekerjaan,
          lokasi: point.id,
          bangunan: point.gedung,
          job: point.sub,
          pekerjaan: pekerjaanText,
          tanggalAssign: tanggalAssign,
          status: jobStatus,
          progres: progres,
          dibuatAt: nowIso_(),
          dibuatOleh: user
        });
      }

      var total = countLaporanFor_(idPekerjaan);
      updatePekerjaanSummary_(idPekerjaan, {
        status: jobStatus,
        progres: progres,
        totalLaporan: total
      });

      rememberOperator_(user);

      return {
        idLaporan: idLaporan,
        idPekerjaan: idPekerjaan,
        row: written.row,
        no: no,
        tanggal: tanggalAssign,
        user: user,
        astatus: astatus,
        progres: progres,
        fotoMulaiTersimpan: !!(fotoMulai.url),
        fotoSelesaiTersimpan: !!(fotoSelesai.url),
        fotoMulaiUrl: fotoMulai.url,
        fotoSelesaiUrl: fotoSelesai.url,
        fotoMulaiSha: fotoMulai.sha256,
        fotoSelesaiSha: fotoSelesai.sha256,
        totalLaporan: total,
        warnings: warnings
      };
    });
  })();
}

// ============================================================================
// READS, REKAP & SEARCH
// ============================================================================

/**
 * Recent reports enriched with _Audit fields (idPekerjaan, photo SHA, source).
 * @param {number=} limit
 * @return {Object}
 */
function svcGetRecentReports(limit) {
  return guarded_(function () {
    var reports = listLaporan_(limit || SEARCH_DEFAULT_LIMIT);
    var auditMap = listAuditMap_().byLaporan;
    for (var i = 0; i < reports.length; i++) {
      var a = auditMap[String(reports[i].idLaporan)] || {};
      reports[i].idPekerjaan = a.idPekerjaan || '';
      reports[i].fotoMulaiSha = a.fotoMulaiSha || '';
      reports[i].fotoSelesaiSha = a.fotoSelesaiSha || '';
      reports[i].source = a.source || '';
      reports[i].inputAt = a.inputAt || '';
    }
    return reports;
  })();
}

/**
 * One work item plus all of its reports (single _Audit read, no N+1).
 * @param {string} idPekerjaan
 * @return {Object}
 */
function svcGetPekerjaanDetail(idPekerjaan) {
  return guarded_(function () {
    var found = findPekerjaan_(idPekerjaan);
    if (!found) throwCoded_('PEKERJAAN_UNKNOWN', 'Pekerjaan tidak ditemukan.');

    var all = listLaporan_(0);
    var auditMap = listAuditMap_().byLaporan;
    var reports = [];
    for (var i = 0; i < all.length; i++) {
      var a = auditMap[String(all[i].idLaporan)];
      if (a && a.idPekerjaan === found.obj.idPekerjaan) {
        all[i].idPekerjaan = a.idPekerjaan;
        all[i].source = a.source;
        reports.push(all[i]);
      }
    }
    return { pekerjaan: found.obj, laporan: reports };
  })();
}

/**
 * Aggregated progress per building:
 *   - rataRataProgres: average across all reports in that building
 *   - latestProgresAvg: average of the latest report per unique reported point
 *
 * @return {Object}
 */
function svcGetRekapGedung() {
  return guarded_(function () {
    var master = loadMaster_();
    var reports = listLaporan_(0);
    var byGedung = {};
    var i;

    for (i = 0; i < master.active.length; i++) {
      var g = master.active[i].gedung;
      if (!byGedung[g]) {
        byGedung[g] = {
          gedung: g, totalTitik: 0, latestByTitik: {},
          laporan: 0, sum: 0, n: 0
        };
      }
      byGedung[g].totalTitik++;
    }

    // reports is newest-first, so the first time we see a lokasi is its latest.
    for (i = 0; i < reports.length; i++) {
      var r = reports[i];
      var gName = r.bangunan || '(Tanpa Gedung)';
      if (!byGedung[gName]) {
        byGedung[gName] = {
          gedung: gName, totalTitik: 0, latestByTitik: {},
          laporan: 0, sum: 0, n: 0
        };
      }
      var rec = byGedung[gName];
      rec.laporan++;
      if (r.progres !== null && !isNaN(r.progres)) {
        rec.sum += r.progres;
        rec.n++;
        if (r.lokasi && !(r.lokasi in rec.latestByTitik)) {
          rec.latestByTitik[r.lokasi] = r.progres;
        }
      } else if (r.lokasi && !(r.lokasi in rec.latestByTitik)) {
        rec.latestByTitik[r.lokasi] = null;
      }
    }

    var out = [];
    for (var k in byGedung) {
      if (!Object.prototype.hasOwnProperty.call(byGedung, k)) continue;
      var b = byGedung[k];
      var keys = Object.keys(b.latestByTitik);
      var latestSum = 0, latestN = 0;
      for (var j = 0; j < keys.length; j++) {
        var v = b.latestByTitik[keys[j]];
        if (v !== null && v !== undefined && !isNaN(v)) {
          latestSum += v;
          latestN++;
        }
      }
      out.push({
        gedung: b.gedung,
        totalTitik: b.totalTitik,
        titikDilaporkan: keys.length,
        laporan: b.laporan,
        rataRataProgres: b.n ? round2_(b.sum / b.n) : null,
        latestProgresAvg: latestN ? round2_(latestSum / latestN) : null
      });
    }

    out.sort(function (a, b) {
      if (b.laporan !== a.laporan) return b.laporan - a.laporan;
      return a.gedung.localeCompare(b.gedung);
    });
    return out;
  })();
}

/**
 * Searches Laporan rows using 3-layer matching.
 * @param {string} query
 * @param {number=} limit
 * @return {Object}
 */
function svcSearchLaporan(query, limit) {
  return guarded_(function () {
    return searchLaporan_(query, limit);
  })();
}

// ============================================================================
// MASTER SYNC SERVICES
// ============================================================================

/**
 * Syncs local Master cache from an external Master Data Google Sheet link.
 * @param {string} urlOrId
 * @param {string=} tabName
 * @return {Object}
 */
function svcSyncMaster(urlOrId, tabName) {
  return guarded_(function () {
    return withLock_(function () {
      return syncMasterFromExternal_(urlOrId, tabName);
    });
  })();
}

/**
 * Creates a template external Master Data Google Sheet in Drive and links it.
 * @return {Object}
 */
function svcCreateMasterTemplate() {
  return guarded_(function () {
    return withLock_(function () {
      return createMasterTemplateSheet_();
    });
  })();
}

/**
 * Returns current external Master Sheet link configuration and local stats.
 * @return {Object}
 */
function svcGetMasterConfig() {
  return guarded_(function () {
    var master = loadMaster_();
    var cfg = getMasterConfig_();
    return {
      url: cfg.url,
      id: cfg.id,
      tabName: cfg.tabName,
      lastSync: cfg.lastSync,
      total: master.all.length,
      active: master.active.length,
      buildings: master.gedung.length,
      subJobs: master.subJobs
    };
  })();
}

// ============================================================================
// IDEMPOTENCY
// ============================================================================

/**
 * Claims a transaction ID in ScriptCache (fails open if cache unavailable).
 * @param {string} txnId
 * @return {{claimed: boolean, note: string}}
 */
function claimTxn_(txnId) {
  var id = collapseWhitespace_(txnId);
  if (!id) return { claimed: true, note: 'Tanpa ID transaksi.' };

  var cache;
  try {
    cache = CacheService.getScriptCache();
  } catch (err) {
    return { claimed: true, note: 'Cache tidak tersedia.' };
  }

  var key = TXN_CACHE_PREFIX + id;
  try {
    if (cache.get(key)) return { claimed: false, note: 'Sudah dipakai.' };
    cache.put(key, '1', TXN_CACHE_TTL_SEC);
    return { claimed: true, note: '' };
  } catch (err) {
    return { claimed: true, note: 'Cache error.' };
  }
}
