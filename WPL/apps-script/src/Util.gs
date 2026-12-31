/**
 * ============================================================================
 * Util.gs — Shared pure helpers, dates, hashing, and integrity-gated wrapper.
 * ============================================================================
 */

// ============================================================================
// STRINGS & SANITISATION
// ============================================================================

/**
 * Collapses all whitespace runs to a single space and trims.
 * @param {*} value
 * @return {string}
 */
function collapseWhitespace_(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

/**
 * Makes a text value safe to write into a spreadsheet cell.
 * Exempts the bare '-' placeholder and pure finite numbers so negative numbers
 * or empty placeholders are not turned into strings starting with apostrophe.
 *
 * @param {*} value
 * @return {string|number}
 */
function sanitizeCell_(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return isFinite(value) ? value : '';
  var s = String(value);
  if (s === 'null' || s === 'undefined') return '';
  var trimmed = s.trim();
  if (trimmed === '-' || /^-?\d+(\.\d+)?$/.test(trimmed)) return s;
  if (/^[=+\-@]/.test(trimmed)) return "'" + s;
  return s;
}

/**
 * Normalises common typos for Mekanikal / Elektrikal while preserving any
 * custom discipline name (e.g. Sipil, Plumbing, Arsitektur) as-is.
 *
 * @param {*} raw
 * @return {string}
 */
function normalizeSubPekerjaan_(raw) {
  var clean = collapseWhitespace_(raw);
  if (!clean) return '';
  var lower = clean.toLowerCase();
  if (lower.indexOf('mekan') === 0 || lower === 'mechanical' || lower === 'm') {
    return 'Mekanikal';
  }
  if (lower.indexOf('elek') === 0 || lower === 'electrical' || lower === 'electric' || lower === 'e') {
    return 'Elektrikal';
  }
  return clean;
}

/**
 * Extracts a Google Spreadsheet ID from either a full Google Sheets URL or a
 * bare spreadsheet ID string.
 *
 * @param {string} urlOrId
 * @return {string} '' when invalid
 */
function extractSpreadsheetId_(urlOrId) {
  var s = collapseWhitespace_(urlOrId);
  if (!s) return '';
  var m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(s)) return s;
  return '';
}

/**
 * Escapes text for safe embedding inside HTML templates / innerHTML.
 * @param {*} text
 * @return {string}
 */
function escapeHtml_(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Serialises an object safely for embedding inside an HTML <script> tag.
 * @param {*} obj
 * @return {string}
 */
function safeJsonForScript_(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// ============================================================================
// DATES & TIMES
// ============================================================================

/**
 * Returns the spreadsheet timezone.
 * @return {string}
 */
function tz_() {
  try {
    return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'Asia/Jakarta';
  } catch (err) {
    return 'Asia/Jakarta';
  }
}

/**
 * Current instant as an ISO-8601 string in the spreadsheet timezone.
 * @return {string}
 */
function nowIso_() {
  return Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd'T'HH:mm:ssXXX");
}

/**
 * Parses a datetime coming from a dialog, sheet cell, or bot payload.
 * Accepts Date objects, ISO strings, "yyyy-MM-dd HH:mm", and epoch millis.
 *
 * @param {*} value
 * @return {Date|null}
 */
function parseDateTime_(value) {
  if (value === null || value === undefined || value === '') return null;
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    var d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  var s = String(value).trim();
  if (!s) return null;

  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?!.*[Zz+\-]\d{2})/);
  if (m) {
    var local = new Date(
      Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      Number(m[4]), Number(m[5]), Number(m[6] || 0)
    );
    return isNaN(local.getTime()) ? null : local;
  }

  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) return parsed;

  return null;
}

/**
 * Formats a Date for sheet datetime columns.
 * @param {Date|null} date
 * @return {string}
 */
function formatDateTime_(date) {
  if (!date) return '';
  return Utilities.formatDate(date, tz_(), "yyyy-MM-dd'T'HH:mm:ssXXX");
}

/**
 * Formats a Date as 'yyyy-MM-dd'.
 * @param {Date|null} date
 * @return {string}
 */
function formatDateOnly_(date) {
  if (!date) return '';
  return Utilities.formatDate(date, tz_(), 'yyyy-MM-dd');
}

/**
 * Normalises a cell that may hold a Date object or string into 'yyyy-MM-dd'.
 * @param {*} value
 * @return {string}
 */
function normalizeDateCell_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? '' : Utilities.formatDate(value, tz_(), 'yyyy-MM-dd');
  }
  var s = String(value).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  var d = parseDateTime_(s);
  if (d) return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
  return '';
}

/**
 * Normalises a datetime cell that Sheets may have auto-converted into a Date.
 * @param {*} value
 * @return {string}
 */
function normalizeDateTimeCell_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? '' : formatDateTime_(value);
  }
  return collapseWhitespace_(value);
}

// ============================================================================
// HASHING & IDS
// ============================================================================

/**
 * SHA-256 of a UTF-8 string as lowercase hex.
 * @param {string} text
 * @return {string}
 */
function sha256Hex_(text) {
  var raw = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return bytesToHex_(raw);
}

/**
 * SHA-256 of raw bytes as lowercase hex.
 * @param {GoogleAppsScript.Byte[]} bytes
 * @return {string}
 */
function sha256HexBytes_(bytes) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
  return bytesToHex_(raw);
}

/**
 * @param {GoogleAppsScript.Byte[]} bytes
 * @return {string}
 */
function bytesToHex_(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] & 0xff;
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

/**
 * Formats a work-item ID from a numeric sequence ('WI-0001').
 * @param {number} n
 * @return {string}
 */
function workItemId_(n) {
  var s = String(n);
  while (s.length < 4) s = '0' + s;
  return 'WI-' + s;
}

// ============================================================================
// UI ALERT HELPERS (safe in headless / test runtimes)
// ============================================================================

/**
 * Shows an OK alert when a spreadsheet UI is attached; logs otherwise.
 * @param {string} title
 * @param {string} msg
 */
function alertUser_(title, msg) {
  try {
    SpreadsheetApp.getUi().alert(title, msg, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (err) {
    Logger.log('[' + title + '] ' + msg);
  }
}

/**
 * Prompts YES/NO when a UI is attached; returns false when headless.
 * @param {string} title
 * @param {string} msg
 * @return {boolean}
 */
function confirmUser_(title, msg) {
  try {
    var ui = SpreadsheetApp.getUi();
    return ui.alert(title, msg, ui.ButtonSet.YES_NO) === ui.Button.YES;
  } catch (err) {
    Logger.log('[' + title + '] ' + msg);
    return false;
  }
}

/**
 * Displays a non-blocking toast when a spreadsheet is active.
 * @param {string} msg
 * @param {string=} title
 */
function toastUser_(msg, title) {
  try {
    SpreadsheetApp.getActiveSpreadsheet().toast(msg, title || 'WPL', 5);
  } catch (err) {
    Logger.log('[Toast ' + (title || 'WPL') + '] ' + msg);
  }
}

// ============================================================================
// ENVELOPES & INTEGRITY-GATED EXECUTION
// ============================================================================

/**
 * Throws an Error carrying a machine-readable code.
 * @param {string} code
 * @param {string} message
 */
function throwCoded_(code, message) {
  var err = new Error(message);
  err.code = code;
  throw err;
}

/**
 * Wraps a public/service function so:
 *   1. System integrity lock (About.gs) is verified BEFORE any logic runs.
 *   2. Any thrown error becomes {ok: false, data: null, code, message}.
 *
 * Supports both guarded_(fn) and guarded_(tag, fn).
 *
 * @param {Function|string} fnOrTag
 * @param {Function=} optFn
 * @return {*} wrapped function (when 1 arg) or immediate envelope (when 2 args)
 */
function guarded_(fnOrTag, optFn) {
  if (typeof fnOrTag === 'string' && typeof optFn === 'function') {
    try {
      assertAppIntegrity_();
      var res = optFn();
      return { ok: true, data: res === undefined ? null : res, code: '', message: '' };
    } catch (err) {
      console.error('WPL error [' + fnOrTag + ']: ' + (err && err.message));
      return {
        ok: false,
        data: null,
        code: (err && err.code) || 'INTERNAL',
        message: (err && err.message) || 'Terjadi kesalahan pada server.'
      };
    }
  }

  var fn = fnOrTag;
  return function () {
    try {
      assertAppIntegrity_();
      var data = fn.apply(null, arguments);
      return { ok: true, data: data === undefined ? null : data, code: '', message: '' };
    } catch (err) {
      console.error('WPL error: ' + (err && err.message));
      return {
        ok: false,
        data: null,
        code: (err && err.code) || 'INTERNAL',
        message: (err && err.message) || 'Terjadi kesalahan pada server.'
      };
    }
  };
}
