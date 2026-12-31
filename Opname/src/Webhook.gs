/**
 * ============================================================================
 * WEBHOOK.gs — Authenticated JSON Web App bridge for Opname (`app/` Phase 1).
 * ============================================================================
 *
 * Security model:
 *   1. Google Apps Script Web App doPost(e) does not expose custom HTTP
 *      headers, so authentication travels in the JSON body as HMAC-SHA256
 *      (`auth: { ts, nonce, sig }`) verified against `WEBHOOK_HMAC_SECRET`.
 *   2. Timestamp window (+-300s) + CacheService nonce cache prevent replay.
 *   3. Destructive setup/format/dummy/test functions are strictly blocked
 *      (`ACTION_FORBIDDEN`) from HTTP execution.
 *   4. `verifyAppSignature()` (About.gs) is explicitly checked before dispatch
 *      because `guarded_()` in Opname does not invoke it automatically.
 *   5. All Opname `{ success, data, error }` results are normalized into the V1
 *      `{ ok, data, error, meta }` envelope shared with WPL and `app/`.
 */

var WEBHOOK_SERVICE_NAME = 'opname';
var WEBHOOK_CLOCK_SKEW_SEC = 300;
var WEBHOOK_NONCE_TTL_SEC = 600;
var WEBHOOK_NONCE_PREFIX = 'opn_wh_nonce_';
var WEBHOOK_MIN_SECRET_LEN = 32;

var WEBHOOK_FORBIDDEN_OPNAME = Object.freeze({
  opnameSetup: true,
  opnameFormat: true,
  opnameRunTests: true,
  opnameRunPureTests: true,
  opnameAbout: true,
  openAboutDialog: true,
  opnamePrintCards: true,
  opnameBuildPrintCardsData: true,
  opnameGenerateDummy: true,
  opnameInspectDummy: true,
  opnameRemoveDummy: true,
  opnameGenerateDummyPrompt: true,
  opnameInspectDummyPrompt: true,
  opnameRemoveDummyPrompt: true,
  opnameBackfillIds: true,
  opnameInspectIds: true,
  opnameResetIdCounter: true,
  opnameResetIdCounterPrompt: true,
  opnameSetManualEdit: true,
  opnameSetLogManualQty: true,
  opnameToggleManualEdit: true,
  opnameFlushManualEdits: true,
  opnameClearRecentOperators: true,
  opnameSetSortMode: true,
  clean_sheets: true,
  setup_user_sheet: true,
  setup_log_sheet: true,
  'opname.setup': true,
  'opname.format': true,
  'opname.tests': true,
  'opname.dummy': true,
  'opname.clean': true,
  'opname.print': true,
  'opname.resetId': true
});

/**
 * Minimal public health ping (never exposes inventory rows or secrets).
 *
 * @param {Object=} e
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doGet(e) {
  var ver = (typeof ABOUT_CONFIG !== 'undefined' && ABOUT_CONFIG && ABOUT_CONFIG.VERSION)
    ? ABOUT_CONFIG.VERSION : '1.0.0';
  return webhookJsonOutput_({
    service: 'opname-webhook',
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

  // Claim nonce only after valid HMAC verification so invalid probes cannot poison valid nonces.
  if (!webhookClaimNonce_(nonce)) {
    return webhookFail_(action, 'NONCE_REPLAYED',
      'Nonce sudah pernah dipakai (replay ditolak).');
  }

  // Reject forbidden maintenance/destructive actions cleanly.
  if (WEBHOOK_FORBIDDEN_OPNAME[action]) {
    return webhookFail_(action, 'ACTION_FORBIDDEN',
      'Action "' + action + '" tidak diizinkan melalui HTTP. Jalankan dari menu Sheets.');
  }

  // Enforce About.gs system integrity seal explicitly on every HTTP call.
  if (!verifyAppSignature()) {
    return webhookFail_(action, 'SIGNATURE_INVALID',
      'Integritas sistem tidak valid. Hak cipta telah dimodifikasi.');
  }

  try {
    return webhookDispatch_(action, payload);
  } catch (err) {
    var code = (err && err.code) ? String(err.code) : 'UNHANDLED';
    var msg = (err && err.message) ? err.message : String(err);
    return webhookFail_(action, code, msg);
  }
}

/**
 * Routes authenticated actions to Opname domain/dialog functions.
 *
 * @param {string} action
 * @param {Object} payload
 * @return {Object} normalized V1 envelope
 */
function webhookDispatch_(action, payload) {
  var p = payload || {};

  if (action === 'opname.health') {
    var report = inspectSchema_();
    var items = [];
    try {
      items = readAllItems_();
    } catch (err) {
      items = [];
    }
    var photoFolder = describePhotoFolder_();
    var info = (typeof ABOUT_CONFIG !== 'undefined' && ABOUT_CONFIG) ? ABOUT_CONFIG : {};
    return webhookOk_(action, {
      healthy: Boolean(report && report.ok),
      schemaOk: Boolean(report && report.ok),
      totalItems: items.length,
      sortMode: getSortMode_(),
      photoFolderOk: Boolean(photoFolder && photoFolder.ok),
      about: {
        appName: info.APP_NAME || 'Opname Marketplace',
        version: info.VERSION || '1.0.0',
        author: info.AUTHOR || '',
        institution: info.INSTITUTION || ''
      }
    });
  }

  if (action === 'opname.list') {
    flushPendingEdit_();
    return webhookFromOpnameEnvelope_(action, apiListItems());
  }

  if (action === 'opname.get') {
    flushPendingEdit_();
    var key = (p.key !== undefined && p.key !== null && p.key !== '')
      ? p.key
      : ((p.id !== undefined && p.id !== null && p.id !== '') ? p.id : p.no);
    return webhookFromOpnameEnvelope_(action, apiGetItem(key === undefined ? '' : String(key)));
  }

  if (action === 'opname.search') {
    flushPendingEdit_();
    return webhookFromOpnameEnvelope_(
      action,
      opnameSearchItems(p.query === undefined ? '' : String(p.query), p.limit)
    );
  }

  if (action === 'opname.logs') {
    flushPendingEdit_();
    return webhookFromOpnameEnvelope_(action, opnameGetLogEntries(p.limit));
  }

  if (action === 'opname.apply') {
    flushPendingEdit_();
    return webhookFromOpnameEnvelope_(action, apiApplyMovement(p));
  }

  if (action === 'opname.add') {
    flushPendingEdit_();
    return webhookFromOpnameEnvelope_(action, apiAddItem(p));
  }

  if (action === 'opname.setBad') {
    flushPendingEdit_();
    return webhookFromOpnameEnvelope_(action, apiSetBadFlag(p));
  }

  if (action === 'opname.rememberOperator') {
    return webhookFromOpnameEnvelope_(
      action,
      apiRememberOperator(p.name === undefined ? '' : String(p.name))
    );
  }

  if (action === 'opname.sort') {
    flushPendingEdit_();
    return webhookFromOpnameEnvelope_(action, apiSortMain());
  }

  if (action === 'opname.refreshStatus') {
    flushPendingEdit_();
    return webhookFromOpnameEnvelope_(action, apiRefreshStatus());
  }

  return webhookFail_(action, 'UNKNOWN_ACTION', 'Action tidak dikenal: ' + action);
}

// ============================================================================
// CRYPTO & ENVELOPE HELPERS
// ============================================================================

/**
 * Deterministic JSON serialization with recursively sorted object keys.
 * Ensures Node.js and Apps Script compute the exact same signing string.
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
 * Builds the canonical signing string: `<ts>.<nonce>.<action>.<canonicalJson>`.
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
  var out = '';
  for (var i = 0; i < raw.length; i++) {
    var b = raw[i] & 0xff;
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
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
 * Converts Opname's `{ success, data, error }` envelope to V1 `{ ok, data, error, meta }`.
 *
 * @param {string} action
 * @param {Object} env
 * @return {Object}
 */
function webhookFromOpnameEnvelope_(action, env) {
  if (!env || typeof env !== 'object') {
    return webhookFail_(action, 'UNHANDLED', 'Respons internal Opname kosong.');
  }
  if (env.success) {
    return webhookOk_(action, env.data === undefined ? null : env.data);
  }
  var errObj = env.error || {};
  return webhookFail_(
    action,
    errObj.code || 'ERROR',
    errObj.message || 'Terjadi kesalahan.'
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
  var c = String(code || 'ERROR');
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
    return Utilities.formatDate(new Date(), TIMEZONE_, "yyyy-MM-dd'T'HH:mm:ssXXX");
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
