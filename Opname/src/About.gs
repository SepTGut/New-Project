/**
 * ============================================================================
 * ABOUT.gs — About dialog, logo loader & digital signature (KPM pattern).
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
  APP_NAME: 'Opname Marketplace',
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
  EXPECTED_META_SEAL: '0e72173813ec1bbb39e079fd5b8d10770d08d77bf16575ea68c2d0bc70b41904'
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
 * Validates pre-hashed digital signatures for author/institution metadata
 * and verifies that the AboutDialog template exists.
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
 * Reads the institution logo file ID from Script Properties
 * (ABOUT_LOGO_ID or OPNAME_ABOUT_LOGO_ID) with fallback to ABOUT_CONFIG.LOGO_ID.
 *
 * @return {string}
 */
function getEffectiveLogoId() {
  try {
    var props = PropertiesService.getScriptProperties();
    var envLogoId = props.getProperty('ABOUT_LOGO_ID') || props.getProperty('OPNAME_ABOUT_LOGO_ID');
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
 *   3. DriveApp.getFileById (when accessible under drive.file)
 *   4. UrlFetchApp thumbnail fetch (fallback for drive.file scope)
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

  // 1. RAM in-memory cache
  if (_aboutLogoMemoryCache && _aboutLogoMemoryCache.logoId === logoId) {
    return _aboutLogoMemoryCache.dataUrl;
  }

  // 2. ScriptCache
  try {
    var cache = CacheService.getScriptCache();
    var cached = cache.get('APP_ABOUT_LOGO_' + logoId);
    if (cached) {
      _aboutLogoMemoryCache = { logoId: logoId, dataUrl: cached };
      return cached;
    }
  } catch (e) {}

  var dataUrl = null;

  // 3. DriveApp fetch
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

  // 4. UrlFetchApp fallback (useful under drive.file OAuth scope)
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
      CacheService.getScriptCache().put('APP_ABOUT_LOGO_' + logoId, dataUrl, 21600);
    }
  } catch (ce) {}

  return dataUrl;
}

/**
 * Opens the KPM-style About dialog.
 *
 * @return {Object} result envelope
 */
function opnameAbout() {
  return guarded_('opnameAbout', function () {
    if (!verifyAppSignature()) {
      var msg = 'Integritas sistem tidak valid. Hak cipta telah dimodifikasi.';
      alertUser_('Peringatan Kritis', msg);
      return failResult_('SIGNATURE_INVALID', msg);
    }

    var info = getAppAuthorInfo();
    var template = HtmlService.createTemplateFromFile('AboutDialog');
    template.info = info;

    var output = template.evaluate()
      .setWidth(DIALOG_ABOUT_WIDTH)
      .setHeight(DIALOG_ABOUT_HEIGHT)
      .setTitle('Tentang Pembuat & Instansi');

    SpreadsheetApp.getUi().showModalDialog(output, 'Tentang Pembuat & Instansi');

    return okResult_(info);
  });
}

/**
 * KPM-compatible alias for opnameAbout().
 *
 * @return {Object} result envelope
 */
function openAboutDialog() {
  return opnameAbout();
}
