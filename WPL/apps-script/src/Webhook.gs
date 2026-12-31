/**
 * ============================================================================
 * Webhook.gs — Authenticated JSON Web App bridge for WPL (`app/` Phase 1).
 * ============================================================================
 *
 * Security model:
 *   1. Google Apps Script Web App doPost(e) does not expose custom HTTP
 *      headers, so authentication travels in the JSON body as HMAC-SHA256
 *      (`auth: { ts, nonce, sig }`) verified against `WEBHOOK_HMAC_SECRET`.
 *   2. Timestamp window (+-300s) + CacheService nonce cache prevent replay.
 *   3. Destructive setup/format/dummy/test functions and template creation are
 *      strictly blocked (`ACTION_FORBIDDEN`) from HTTP execution.
 *   4. About.gs system integrity seal (`verifyAppSignature()`) is enforced
 *      before dispatching any action (and inside `guarded_()`).
 *   5. WPL `{ ok, data, code, message }` responses are normalized into the V1
 *      `{ ok, data, error, meta }` envelope shared with Opname and `app/`.
 */

var WEBHOOK_SERVICE_NAME = 'wpl';
var WEBHOOK_CLOCK_SKEW_SEC = 300;
var WEBHOOK_NONCE_TTL_SEC = 600;
var WEBHOOK_NONCE_PREFIX = 'wpl_wh_nonce_';
var WEBHOOK_MIN_SECRET_LEN = 32;

var WEBHOOK_FORBIDDEN_WPL = Object.freeze({
  wplSetup: true,
  setupAll: true,
  wplFormat: true,
  wplFormatSheet: true,
  wplGenerateDummy: true,
  wplInspectDummy: true,
  wplRemoveDummy: true,
  wplGenerateDummyPrompt: true,
  wplInspectDummyPrompt: true,
  wplRemoveDummyPrompt: true,
  wplSeedDummyData: true,
  wplClearDummyData: true,
  wplRunTests: true,
  wplAbout: true,
  svcCreateMasterTemplate: true,
  'wpl.setup': true,
  'wpl.format': true,
  'wpl.dummy': true,
  'wpl.tests': true,
  clean_sheets: true
});

/**
 * Minimal public health ping (never exposes report data or secrets).
 *
 * @param {Object=} e
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doGet(e) {
  var ver = (typeof ABOUT_CONFIG !== 'undefined' && ABOUT_CONFIG && ABOUT_CONFIG.VERSION)
    ? ABOUT_CONFIG.VERSION : '1.0.0';
  return webhookJsonOutput_({
    service: 'wpl-webhook',
    version: ver,
    status: 'ready'
  });
}

/**
 * Main JSON POST entrypoint for `app/` clients (`apps/api`).
 *
 * @param {Object} e
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doPost(e) {
  return webhookJsonOutput_(webhookHandlePost_(e));
}

/**
 * Pure object handler for `doPost(e)` (directly callable in Node/GAS tests).
 *
 * @param {Object} e
 * @return {Object} normalized V1 envelope
 */
function webhookHandlePost_(e) {
  var raw = (e && e.postData && typeof e.postData.contents === 'string')
    ? e.postData.contents : '';
  if (!raw) {
    return webhookFail_('', 'INVALID_JSON', 'Body permintaan kosong.');
  }

  var body;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    return webhookFail_('', 'INVALID_JSON', 'Body JSON tidak valid: ' + err.message);
  }

  if (!body || typeof body !== 'object' || body.v !== 1 ||
      typeof body.action !== 'string' || !body.action ||
      !body.auth || typeof body.auth !== 'object') {
    return webhookFail_('', 'INVALID_REQUEST',
      'Format request wajib { v: 1, action, auth: { ts, nonce, sig }, payload }.');
  }

  var action = String(body.action).trim();
  var payload = (body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload))
    ? body.payload : {};

  // Fail closed unless WEBHOOK_HMAC_SECRET is configured (>= 32 chars).
  var secret = getScriptProp_(PROP_WEBHOOK_SECRET, '');
  if (!secret || secret.length < WEBHOOK_MIN_SECRET_LEN) {
    return webhookFail_(action, 'WEBHOOK_NOT_CONFIGURED',
      'WEBHOOK_HMAC_SECRET belum dikonfigurasi di Script Properties (min 32 karakter).');
  }

  // Verify timestamp window before checking signature & nonce.
  var ts = Number(body.auth.ts);
  var nowSec = Math.floor(Date.now() / 1000);
  if (!isFinite(ts) || Math.abs(nowSec - ts) > WEBHOOK_CLOCK_SKEW_SEC) {
    return webhookFail_(action, 'TIMESTAMP_EXPIRED',
      'Timestamp autentikasi di luar batas toleransi 300 detik.');
  }

  var nonce = typeof body.auth.nonce === 'string' ? body.auth.nonce.trim() : '';
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) {
    return webhookFail_(action, 'INVALID_NONCE',
      'Nonce wajib string alfanumerik/_/- sepanjang 16..128 karakter.');
  }

  var providedSig = typeof body.auth.sig === 'string'
    ? body.auth.sig.trim().toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(providedSig)) {
    return webhookFail_(action, 'SIGNATURE_INVALID', 'Format signature HMAC tidak valid.');
  }

  var signingInput = webhookBuildSigningString_(ts, nonce, action, payload);
  var expectedSig = webhookComputeHmacHex_(signingInput, secret);
  if (!webhookTimingSafeEqual_(expectedSig, providedSig)) {
    return webhookFail_(action, 'SIGNATURE_INVALID', 'Tanda tangan HMAC tidak valid.');
  }

  // Claim nonce only after valid HMAC verification.
  if (!webhookClaimNonce_(nonce)) {
    return webhookFail_(action, 'NONCE_REPLAYED',
      'Nonce sudah pernah dipakai (replay ditolak).');
  }

  // Reject forbidden maintenance/destructive actions cleanly.
  if (WEBHOOK_FORBIDDEN_WPL[action]) {
    return webhookFail_(action, 'ACTION_FORBIDDEN',
      'Action "' + action + '" tidak diizinkan melalui HTTP. Jalankan dari menu WPL.');
  }

  // Enforce About.gs system integrity seal before running any probe or service.
  if (!verifyAppSignature()) {
    return webhookFail_(action, 'SIGNATURE_INVALID',
      'Integritas sistem tidak valid. Hak cipta telah dimodifikasi.');
  }

  try {
    return webhookDispatch_(action, payload);
  } catch (err) {
    var code = (err && err.code) ? String(err.code) : 'INTERNAL';
    var msg = (err && err.message) ? err.message : String(err);
    return webhookFail_(action, code, msg);
  }
}

/**
 * Routes authenticated actions to WPL `Service.gs` functions.
 *
 * @param {string} action
 * @param {Object} payload
 * @return {Object} normalized V1 envelope
 */
function webhookDispatch_(action, payload) {
  var p = payload || {};

  if (action === 'wpl.health') {
    var master = loadMaster_();
    var cfg = getMasterConfig_();
    var photoFolder = describePhotoFolder_();
    return webhookOk_(action, {
      healthy: true,
      masterStats: {
        total: master.all.length,
        active: master.active.length,
        buildings: master.gedung.length,
        subJobs: master.subJobs
      },
      masterConfig: cfg,
      photoFolderOk: Boolean(photoFolder && photoFolder.ok),
      about: {
        appName: ABOUT_CONFIG.APP_NAME,
        version: ABOUT_CONFIG.VERSION,
        author: ABOUT_CONFIG.AUTHOR,
        institution: ABOUT_CONFIG.INSTITUTION
      }
    });
  }

  if (action === 'wpl.bootstrap') {
    return webhookFromWplEnvelope_(action, svcGetBootstrap());
  }

  if (action === 'wpl.master.list') {
    return webhookFromWplEnvelope_(
      action,
      svcGetMasterPoints(p.gedung || '', p.sub || '', p.query || '')
    );
  }

  if (action === 'wpl.master.config') {
    return webhookFromWplEnvelope_(action, svcGetMasterConfig());
  }

  if (action === 'wpl.master.sync') {
    var urlOrId = p.urlOrId !== undefined ? p.urlOrId : p.url;
    return webhookFromWplEnvelope_(action, svcSyncMaster(urlOrId || '', p.tabName || ''));
  }

  if (action === 'wpl.operators.list') {
    return webhookFromWplEnvelope_(action, svcListOperators());
  }

  if (action === 'wpl.jobs.list') {
    return webhookFromWplEnvelope_(action, svcGetPekerjaanList(p.onlyOpen));
  }

  if (action === 'wpl.jobs.detail') {
    return webhookFromWplEnvelope_(
      action,
      svcGetPekerjaanDetail(p.idPekerjaan === undefined ? '' : String(p.idPekerjaan))
    );
  }

  if (action === 'wpl.volume.calc') {
    return webhookFromWplEnvelope_(action, svcComputeVolumePercent(p.done, p.target));
  }

  if (action === 'wpl.report.submit') {
    return webhookFromWplEnvelope_(action, svcSubmitReport(p));
  }

  if (action === 'wpl.report.recent') {
    return webhookFromWplEnvelope_(action, svcGetRecentReports(p.limit));
  }

  if (action === 'wpl.report.search') {
    return webhookFromWplEnvelope_(
      action,
      svcSearchLaporan(p.query === undefined ? '' : String(p.query), p.limit)
    );
  }

  if (action === 'wpl.rekap') {
    return webhookFromWplEnvelope_(action, svcGetRekapGedung());
  }

  return webhookFail_(action, 'UNKNOWN_ACTION', 'Action tidak dikenal: ' + action);
}

// ============================================================================
// CRYPTO & ENVELOPE HELPERS
// ============================================================================

/**
 * Deterministic JSON serialization with recursively sorted object keys.
 *
 * @param {*} value
 * @return {string}
 */
function webhookCanonicalJson_(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    var arrParts = [];
    for (var i = 0; i < value.length; i++) {
      var elem = value[i];
      if (elem === undefined || typeof elem === 'function' || typeof elem === 'symbol') {
        arrParts.push('null');
      } else {
        arrParts.push(webhookCanonicalJson_(elem));
      }
    }
    return '[' + arrParts.join(',') + ']';
  }

  var keys = Object.keys(value).sort();
  var parts = [];
  for (var k = 0; k < keys.length; k++) {
    var prop = keys[k];
    var v = value[prop];
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
    parts.push(JSON.stringify(prop) + ':' + webhookCanonicalJson_(v));
  }
  return '{' + parts.join(',') + '}';
}

/**
 * Builds canonical signing string: `<ts>.<nonce>.<action>.<canonicalJson>`.
 *
 * @param {number} ts
 * @param {string} nonce
 * @param {string} action
 * @param {Object} payload
 * @return {string}
 */
function webhookBuildSigningString_(ts, nonce, action, payload) {
  return String(ts) + '.' + String(nonce) + '.' + String(action) + '.' +
    webhookCanonicalJson_(payload || {});
}

/**
 * Computes lowercase hex HMAC-SHA256 via GAS Utilities.
 *
 * @param {string} data
 * @param {string} secret
 * @return {string}
 */
function webhookComputeHmacHex_(data, secret) {
  var raw = Utilities.Charset && Utilities.Charset.UTF_8
    ? Utilities.computeHmacSha256Signature(data, secret, Utilities.Charset.UTF_8)
    : Utilities.computeHmacSha256Signature(data, secret);
  return bytesToHex_(raw);
}

/**
 * Fixed-time string comparison for fixed-length hex digests.
 *
 * @param {string} a
 * @param {string} b
 * @return {boolean}
 */
function webhookTimingSafeEqual_(a, b) {
  var s1 = String(a || '');
  var s2 = String(b || '');
  if (s1.length !== s2.length || s1.length === 0) return false;
  var diff = 0;
  for (var i = 0; i < s1.length; i++) {
    diff |= (s1.charCodeAt(i) ^ s2.charCodeAt(i));
  }
  return diff === 0;
}

/**
 * Claims a single-use nonce in ScriptCache.
 *
 * @param {string} nonce
 * @return {boolean}
 */
function webhookClaimNonce_(nonce) {
  try {
    var cache = CacheService.getScriptCache();
    var key = WEBHOOK_NONCE_PREFIX + nonce;
    if (cache.get(key)) return false;
    cache.put(key, '1', WEBHOOK_NONCE_TTL_SEC);
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * Converts WPL's `{ ok, data, code, message }` envelope to V1 `{ ok, data, error, meta }`.
 *
 * @param {string} action
 * @param {Object} env
 * @return {Object}
 */
function webhookFromWplEnvelope_(action, env) {
  if (!env || typeof env !== 'object') {
    return webhookFail_(action, 'INTERNAL', 'Respons internal WPL kosong.');
  }
  if (env.ok) {
    return webhookOk_(action, env.data === undefined ? null : env.data);
  }
  return webhookFail_(
    action,
    env.code || 'INTERNAL',
    env.message || 'Terjadi kesalahan.'
  );
}

/**
 * @param {string} action
 * @param {*} data
 * @return {Object}
 */
function webhookOk_(action, data) {
  return {
    ok: true,
    data: data === undefined ? null : data,
    error: null,
    meta: {
      service: WEBHOOK_SERVICE_NAME,
      action: action,
      gasCode: null,
      executedAt: webhookNowIso_()
    }
  };
}

/**
 * @param {string} action
 * @param {string} code
 * @param {string} message
 * @return {Object}
 */
function webhookFail_(action, code, message) {
  var c = String(code || 'INTERNAL');
  return {
    ok: false,
    data: null,
    error: {
      code: c,
      message: String(message || 'Terjadi kesalahan.')
    },
    meta: {
      service: WEBHOOK_SERVICE_NAME,
      action: action || '',
      gasCode: c,
      executedAt: webhookNowIso_()
    }
  };
}

/**
 * @return {string}
 */
function webhookNowIso_() {
  try {
    return formatDateTime_(new Date());
  } catch (err) {
    return new Date().toISOString();
  }
}

/**
 * @param {Object} obj
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function webhookJsonOutput_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
