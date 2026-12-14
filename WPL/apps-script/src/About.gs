/**
 * ============================================================================
 * About.gs — Locked About dialog, logo loader & digital signature (PKL standard).
 * ============================================================================
 * Author      : Setyo Guntur Samudro
 * Institution : SMK Negeri 1 Madiun
 * Faculty     : T.I.T.L (Teknik Instalasi Tenaga Listrik)
 * ============================================================================
 */

var ABOUT_CONFIG = {
  AUTHOR: 'Setyo Guntur Samudro',
  INSTITUTION: 'SMK Negeri 1 Madiun',
  FACULTY: 'T.I.T.L (Teknik Instalasi Tenaga Listrik)',
  APP_NAME: 'Work Progress Log (WPL)',
  SUBTITLE: 'Perencanaan & Pengendalian Operasional',
  VERSION: '1.0.0',
  YEAR: '2026',
  LOGO_ID: '1UWZKajgW8l1vJX7pTL8kYuF7A6tprIjT'
};

// ============================================================================
// PRE-HASHED DIGITAL SIGNATURE & SYSTEM SEAL
// ============================================================================
var _SYSTEM_SEAL = Object.freeze({
  _M_SEED: ['53475f53', '4d4b4e31', '4d414449', '554e5f54', '49544c5f', '32303236', '5f415554', '484f525f', '494e5445', '47524954', '595f5341', '4c545f56', '38'],
  EXPECTED_META_SEAL: '97e9f7759f553b611f20ef2908f8b4cb1670565f0a1cb066ebfefa4024d6b97f'
});

var _cachedIntegrityVerified = null;
var _aboutLogoMemoryCache = null;

function _decodeSeedChunks(chunks) {
  var hex = chunks.join('');
  var str = '';
  for (var i = 0; i < hex.length; i += 2) {
    str += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
  }
  return str;
}

function _normalizeText(str) {
  return String(str || '').trim().replace(/\s+/g, ' ');
}

function _computeSha256Hex(text) {
  var signature = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < signature.length; i++) {
    var byteVal = signature[i];
    if (byteVal < 0) byteVal += 256;
    var byteHex = byteVal.toString(16);
    if (byteHex.length === 1) byteHex = '0' + byteHex;
    hex += byteHex;
  }
  return hex;
}

/**
 * Resets the cached signature verdict (used by tests that probe tampering).
 */
function _resetSignatureCacheForTest_() {
  _cachedIntegrityVerified = null;
}

/**
 * Core security integrity check (PKL standard).
 * Validates the salted SHA-256 metadata seal and AboutDialog template presence.
 * If validation fails, all automation, service calls, dialogs, and sheet
 * triggers lock down.
 *
 * @return {boolean}
 */
function verifyAppSignature() {
  if (_cachedIntegrityVerified !== null) return _cachedIntegrityVerified;

  if (typeof ABOUT_CONFIG === 'undefined' || !ABOUT_CONFIG) {
    console.log('CRITICAL SECURITY: ABOUT_CONFIG is undefined.');
    _cachedIntegrityVerified = false;
    return false;
  }

  var metaSecret = _decodeSeedChunks(_SYSTEM_SEAL._M_SEED);
  var metaPayload = metaSecret + '::' +
    _normalizeText(ABOUT_CONFIG.AUTHOR) + '|' +
    _normalizeText(ABOUT_CONFIG.INSTITUTION) + '|' +
    _normalizeText(ABOUT_CONFIG.FACULTY) + '|' +
    _normalizeText(ABOUT_CONFIG.APP_NAME) + '|' +
    _normalizeText(ABOUT_CONFIG.YEAR) + '::' +
    metaSecret;

  var metaHash = _computeSha256Hex(metaPayload);
  if (metaHash !== _SYSTEM_SEAL.EXPECTED_META_SEAL) {
    console.log('CRITICAL SECURITY: Metadata integrity signature mismatch!');
    _cachedIntegrityVerified = false;
    return false;
  }

  try {
    var tpl = HtmlService.createTemplateFromFile('AboutDialog');
    if (!tpl) {
      console.log('CRITICAL SECURITY: AboutDialog template missing.');
      _cachedIntegrityVerified = false;
      return false;
    }
  } catch (err) {
    console.log('CRITICAL SECURITY: AboutDialog template missing or unreadable: ' + err.message);
    _cachedIntegrityVerified = false;
    return false;
  }

  _cachedIntegrityVerified = true;
  return true;
}

/**
 * Enforces system integrity. Throws SIGNATURE_INVALID when tampered.
 */
function assertAppIntegrity_() {
  if (!verifyAppSignature()) {
    throwCoded_('SIGNATURE_INVALID',
      'Integritas sistem tidak valid. Hak cipta telah dimodifikasi.');
  }
}

/**
 * Reads the institution logo file ID from Script Properties
 * (ABOUT_LOGO_ID or WPL_ABOUT_LOGO_ID) with fallback to ABOUT_CONFIG.LOGO_ID.
 *
 * @return {string}
 */
function getEffectiveLogoId() {
  try {
    var props = PropertiesService.getScriptProperties();
    var envLogoId = props.getProperty('ABOUT_LOGO_ID') || props.getProperty('WPL_ABOUT_LOGO_ID');
    if (envLogoId && String(envLogoId).trim() && String(envLogoId).trim() !== 'PASTE_YOUR_ABOUT_LOGO_FILE_ID_HERE') {
      return String(envLogoId).trim();
    }
  } catch (e) {
    console.log('getEffectiveLogoId warning: ' + e.message);
  }
  return ABOUT_CONFIG.LOGO_ID || '';
}

/**
 * Returns author, institution, faculty, app version, and logo data URL.
 *
 * @return {Object}
 */
function getAppAuthorInfo() {
  var version = ABOUT_CONFIG.VERSION;
  try {
    var envVersion = PropertiesService.getScriptProperties().getProperty('APP_VERSION');
    if (envVersion && String(envVersion).trim()) {
      version = String(envVersion).trim();
    }
  } catch (e) {}

  return {
    author: ABOUT_CONFIG.AUTHOR,
    institution: ABOUT_CONFIG.INSTITUTION,
    faculty: ABOUT_CONFIG.FACULTY,
    appName: ABOUT_CONFIG.APP_NAME,
    subtitle: ABOUT_CONFIG.SUBTITLE,
    version: version,
    year: ABOUT_CONFIG.YEAR,
    logo: getAboutLogoSafe()
  };
}

/**
 * Safely fetches the institution logo using a multi-tier cache:
 *   1. RAM memory cache
 *   2. ScriptCache (6 hours)
 *   3. DriveApp.getFileById
 *   4. UrlFetchApp thumbnail fetch
 *   5. Inline SMKN 1 SVG fallback
 *
 * @return {string} data URI
 */
function getAboutLogoSafe() {
  var defaultLogo = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'><circle cx='60' cy='60' r='54' fill='none' stroke='%231d4ed8' stroke-width='4'/><text x='50%' y='54%' dominant-baseline='middle' text-anchor='middle' font-family='sans-serif' font-size='24' font-weight='bold' fill='%231d4ed8'>SMKN 1</text></svg>";

  var logoId = getEffectiveLogoId();
  if (!logoId || logoId === 'PASTE_YOUR_ABOUT_LOGO_FILE_ID_HERE') {
    return defaultLogo;
  }

  if (_aboutLogoMemoryCache && _aboutLogoMemoryCache.logoId === logoId) {
    return _aboutLogoMemoryCache.dataUrl;
  }

  try {
    var cache = CacheService.getScriptCache();
    var cached = cache.get('WPL_ABOUT_LOGO_' + logoId);
    if (cached) {
      _aboutLogoMemoryCache = { logoId: logoId, dataUrl: cached };
      return cached;
    }
  } catch (e) {}

  var dataUrl = null;

  try {
    var file = DriveApp.getFileById(logoId);
    var blob = file.getBlob();
    var contentType = blob.getContentType();
    var base64 = Utilities.base64Encode(blob.getBytes());
    if (base64) {
      dataUrl = 'data:' + contentType + ';base64,' + base64;
    }
  } catch (err) {
    console.log('getAboutLogoSafe DriveApp note: ' + err.message);
  }

  if (!dataUrl && typeof UrlFetchApp !== 'undefined') {
    try {
      var thumbUrl = 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(logoId) + '=w400';
      var res = UrlFetchApp.fetch(thumbUrl, { muteHttpExceptions: true });
      if (res && res.getResponseCode() === 200) {
        var resBlob = res.getBlob();
        var mime = resBlob ? resBlob.getContentType() : '';
        if (mime && String(mime).indexOf('image/') === 0) {
          var b64 = Utilities.base64Encode(resBlob.getBytes());
          if (b64) {
            dataUrl = 'data:' + mime + ';base64,' + b64;
          }
        }
      }
    } catch (fetchErr) {
      console.log('getAboutLogoSafe UrlFetchApp note: ' + fetchErr.message);
    }
  }

  if (!dataUrl) {
    return defaultLogo;
  }

  _aboutLogoMemoryCache = { logoId: logoId, dataUrl: dataUrl };
  try {
    if (dataUrl.length < 100000) {
      CacheService.getScriptCache().put('WPL_ABOUT_LOGO_' + logoId, dataUrl, 21600);
    }
  } catch (ce) {}

  return dataUrl;
}

/**
 * Opens the locked KPM-style About dialog.
 * @return {Object} result envelope
 */
function wplAbout() {
  if (!verifyAppSignature()) {
    var msg = 'Integritas sistem tidak valid. Hak cipta telah dimodifikasi.';
    alertUser_('Peringatan Kritis', msg);
    return { ok: false, data: null, code: 'SIGNATURE_INVALID', message: msg };
  }

  return guarded_(function () {
    var info = getAppAuthorInfo();
    var template = HtmlService.createTemplateFromFile('AboutDialog');
    template.info = info;

    var output = template.evaluate()
      .setWidth(DIALOG_ABOUT_WIDTH)
      .setHeight(DIALOG_ABOUT_HEIGHT)
      .setTitle('Tentang Pembuat & Instansi');

    SpreadsheetApp.getUi().showModalDialog(output, 'Tentang Pembuat & Instansi');
    return info;
  })();
}

/**
 * KPM-compatible alias for wplAbout().
 * @return {Object} result envelope
 */
function openAboutDialog() {
  return wplAbout();
}
