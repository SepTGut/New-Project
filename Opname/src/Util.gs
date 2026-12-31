/**
 * ============================================================================
 * UTIL.gs — Pure helpers: text normalisation, quantity parsing, sanitising,
 *           timestamps, idempotency ids, and the response envelope.
 * ============================================================================
 *
 * Everything in this file is deterministic and side-effect free (except
 * timestamp formatting, which reads the clock). That makes it unit-testable
 * from Tests.gs without touching the spreadsheet.
 */

// ============================================================================
// TEXT NORMALISATION
// ============================================================================

/**
 * Trims and collapses internal whitespace runs to a single space.
 * Non-breaking spaces (U+00A0) are converted first, because Google Sheets and
 * copy-paste from Excel both introduce them and they break naive comparison.
 *
 * @param {*} value
 * @return {string}
 */
function collapseWhitespace_(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\u00A0/g, ' ')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/**
 * Normalised form used for identity comparison: whitespace collapsed and
 * lower-cased. Deliberately does NOT strip punctuation — "MCB,ABB,S201 MT C6"
 * and "MCB ABB S201 MT C6" are different strings, and quietly merging them
 * would merge two physically distinct items.
 *
 * @param {*} value
 * @return {string}
 */
function normalizeKeyPart_(value) {
  return collapseWhitespace_(value).toLowerCase();
}

/**
 * Builds the identity key of an item.
 *
 * The key is now simply the ITEM ID, normalised to the zero-padded text form.
 * It replaced the old Lokasi+Kode+Spesification triple because that triple could
 * not tell two separate items on the same shelf with the same name apart.
 *
 * The other three fields are still stored on the row and copied into the Log as
 * readable snapshots — they are just no longer what identifies a row.
 *
 * @param {*} id the item id (number, padded text, or anything coercible)
 * @return {string} e.g. "00042", or '' when the id is unusable
 */
function buildItemKey_(id) {
  return normalizeId_(id);
}

/**
 * Normalises an id to the canonical zero-padded 5-character text form.
 *
 * Accepts 42, "42", "00042", " 00042 " and returns "00042".
 * Returns '' for anything that is not a valid id, so callers can treat "no id"
 * and "bad id" the same way.
 *
 * @param {*} value
 * @return {string}
 */
function normalizeId_(value) {
  if (value === null || value === undefined) return '';

  // A numeric cell arrives as a Number; convert without exponent notation.
  var text;
  if (typeof value === 'number') {
    if (!isFinite(value)) return '';
    text = String(Math.floor(value));
  } else {
    text = collapseWhitespace_(value);
  }

  if (text === '') return '';

  // Reject anything that is not purely digits — including the formula-injection
  // guard's leading apostrophe, which is stripped first.
  if (text.charAt(0) === "'") text = text.substring(1);
  if (!/^\d+$/.test(text)) return '';

  // More than 5 significant digits cannot be a valid id.
  if (text.length > ID_DIGITS) {
    var asNumber = Number(text);
    if (!isFinite(asNumber) || asNumber < ID_MIN || asNumber > ID_MAX) return '';
    text = String(asNumber);
  }

  var numeric = Number(text);
  if (!isFinite(numeric) || numeric < ID_MIN || numeric > ID_MAX) return '';

  return padId_(numeric);
}

/**
 * Formats a number as the canonical 5-character id.
 *
 * @param {number} numeric
 * @return {string}
 */
function padId_(numeric) {
  var text = String(Math.floor(numeric));
  while (text.length < ID_DIGITS) {
    text = ID_PAD_CHAR + text;
  }
  return text;
}

/**
 * True when a value is a usable id.
 *
 * @param {*} value
 * @return {boolean}
 */
function isValidId_(value) {
  return normalizeId_(value) !== '';
}

/**
 * Human-readable form for dialogs and messages. Identical to the stored form;
 * exists as a named seam so display can diverge from storage later if needed.
 *
 * @param {*} value
 * @return {string}
 */
function formatIdForDisplay_(value) {
  var normalised = normalizeId_(value);
  return normalised === '' ? '-' : normalised;
}

/**
 * Coerces a blank material code to the placeholder.
 *
 * @param {*} value
 * @return {string}
 */
function normalizeKodeMaterial_(value) {
  var text = collapseWhitespace_(value);
  return text === '' ? KODE_MATERIAL_BLANK : text;
}

/**
 * Coerces a blank UoM to the default.
 *
 * @param {*} value
 * @return {string}
 */
function normalizeUom_(value) {
  var text = collapseWhitespace_(value);
  return text === '' ? DEFAULT_UOM : text;
}

/**
 * Truncates a string defensively so a pathological paste cannot blow the
 * 50 000-character cell limit or the payload limit.
 *
 * @param {*} value
 * @param {number} max
 * @return {string}
 */
function clampText_(value, max) {
  var text = collapseWhitespace_(value);
  if (text.length <= max) return text;
  return text.substring(0, max - 1) + '\u2026';
}

// ============================================================================
// SPREADSHEET FORMULA-INJECTION DEFENCE
// ============================================================================

/**
 * Neutralises values that a spreadsheet would interpret as a formula.
 *
 * Any string starting with =, +, -, @, tab or carriage return is prefixed with
 * a single quote so Sheets stores it as text. This is the defence that
 * BLUEPRINT.md finding S8 flagged as missing in the old system.
 *
 * TWO EXCEPTIONS, both learned from real data:
 *
 *  1. The literal "-" placeholder used for "no material code" is TEXT, not a
 *     formula. Quoting it would store "'-" and break item identity, because the
 *     identity key is built from this value. 63 of the 64 real inventory rows
 *     carry exactly this placeholder, so this is the common path, not an edge
 *     case.
 *
 *  2. Pure numbers, including negative ones like "-5", are data. Quoting them
 *     would turn a quantity into a string.
 *
 * Numbers are also passed through untouched by type, so a legitimate numeric
 * quantity never reaches the string branch at all.
 *
 * @param {*} value
 * @return {*}
 */
function sanitizeCell_(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Object.prototype.toString.call(value) === '[object Date]') return value;

  var text = String(value);
  if (text === '') return '';

  // Exception 1: the "no material code" placeholder is a literal.
  if (text === KODE_MATERIAL_BLANK) return text;

  // Exception 2: pure numbers (optionally signed/decimal) are data.
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return text;

  // Leading characters that Google Sheets treats as formula starters.
  if (/^[=+\-@\t\r]/.test(text)) {
    return "'" + text;
  }
  return text;
}

/**
 * Reverses the quoting added by sanitizeCell_ when reading a cell back.
 *
 * Google Sheets normally hides the apostrophe (getValue returns the unquoted
 * text), but the value can still arrive quoted when it was written by an
 * external tool, imported from CSV, or typed by a human who used the prefix
 * deliberately. Stripping it on read keeps identity keys stable either way.
 *
 * Only a LEADING apostrophe is removed, and only when what follows would
 * otherwise have been formula-like. A legitimate string that merely starts with
 * an apostrophe followed by ordinary text is left alone.
 *
 * @param {*} value
 * @return {string}
 */
function desanitizeCell_(value) {
  var text = collapseWhitespace_(value);
  if (text.length < 2) return text;
  if (text.charAt(0) !== "'") return text;

  var rest = text.substring(1);
  if (/^[=+\-@\t\r]/.test(rest)) return rest;
  return text;
}

/**
 * Applies sanitizeCell_ to every string in a 2D array.
 *
 * @param {Array<Array<*>>} rows
 * @return {Array<Array<*>>}
 */
function sanitizeMatrix_(rows) {
  var out = [];
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    var next = [];
    for (var c = 0; c < row.length; c++) {
      next.push(sanitizeCell_(row[c]));
    }
    out.push(next);
  }
  return out;
}

// ============================================================================
// QUANTITY INPUT PARSING
// ============================================================================

/**
 * Parses one operator input string into a movement instruction.
 *
 * Grammar (whitespace tolerated anywhere):
 *   "+3"   -> add 3
 *   "-2"   -> remove 2
 *   "50"   -> set absolute to 50
 *   "set 50", "= 50"  -> also treated as an absolute set (convenience)
 *
 * A leading "+" or "-" is the ONLY way to request a delta. A bare number is
 * always an absolute set, because that is what a physical count produces.
 *
 * @param {*} raw
 * @return {{ok: boolean, mode: string, value: number, verb: string, error: string}}
 *         mode is 'ADD' | 'REMOVE' | 'SET'
 */
function parseQuantityInput(raw) {
  var text = collapseWhitespace_(raw);
  var failure = function (message) {
    return { ok: false, mode: '', value: 0, verb: '', error: message };
  };

  if (text === '') {
    return failure('Jumlah belum diisi. Contoh: +3, -2, atau 50.');
  }

  // Tolerate "set 50" / "= 50" / "set:50" as an explicit absolute set.
  var setMatch = text.match(/^(?:set|=|:)\s*([+-]?\d+(?:[.,]\d+)?)$/i);
  if (setMatch) {
    var setValue = toNumber_(setMatch[1]);
    if (setValue === null) return failure('Angka tidak valid: ' + text);
    if (setValue < 0) return failure('Jumlah fisik tidak boleh negatif.');
    return { ok: true, mode: 'SET', value: setValue, verb: VERB_CHANGE, error: '' };
  }

  var match = text.match(/^([+-]?)\s*(\d+(?:[.,]\d+)?)$/);
  if (!match) {
    return failure('Format tidak dikenal: "' + text + '". Gunakan +3 (masuk), -2 (keluar), atau 50 (set).');
  }

  var sign = match[1];
  var magnitude = toNumber_(match[2]);
  if (magnitude === null) {
    return failure('Angka tidak valid: "' + text + '".');
  }

  if (sign === '+') {
    if (magnitude <= 0) return failure('Jumlah penambahan harus lebih dari 0.');
    return { ok: true, mode: 'ADD', value: magnitude, verb: VERB_ADD, error: '' };
  }

  if (sign === '-') {
    if (magnitude <= 0) return failure('Jumlah pengurangan harus lebih dari 0.');
    return { ok: true, mode: 'REMOVE', value: magnitude, verb: VERB_REMOVE, error: '' };
  }

  // Bare number -> absolute set (physical count).
  if (magnitude < 0) return failure('Jumlah fisik tidak boleh negatif.');
  return { ok: true, mode: 'SET', value: magnitude, verb: VERB_CHANGE, error: '' };
}

/**
 * Parses a numeric string that may use a comma as the decimal separator.
 *
 * @param {*} raw
 * @return {number|null} null when not a finite number
 */
function toNumber_(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return isFinite(raw) ? raw : null;
  var text = collapseWhitespace_(raw).replace(',', '.');
  if (text === '') return null;
  var value = Number(text);
  return isFinite(value) ? value : null;
}

/**
 * Applies a parsed movement to a current quantity, clamping at zero.
 *
 * Clamping is reported explicitly rather than silently swallowed — the old
 * system told users a write succeeded when it had failed (BLUEPRINT B6).
 *
 * @param {number} currentQty
 * @param {{mode: string, value: number}} movement
 * @return {{newQty: number, delta: number, clamped: boolean, applied: number}}
 */
function applyMovement_(currentQty, movement) {
  var current = toNumber_(currentQty);
  if (current === null) current = 0;

  var target;
  if (movement.mode === 'ADD') {
    target = current + movement.value;
  } else if (movement.mode === 'REMOVE') {
    target = current - movement.value;
  } else {
    target = movement.value;
  }

  var clamped = false;
  if (target < 0) {
    target = 0;
    clamped = true;
  }

  return {
    newQty: target,
    delta: target - current,
    clamped: clamped,
    applied: Math.abs(target - current)
  };
}

/**
 * Renders the Log column H text for a movement.
 *
 *   Add +3        -> stock in
 *   Remove -2     -> stock out
 *   Change set 50 -> absolute correction
 *
 * The signed value is derived from the ACTUAL delta, not the requested amount,
 * so a clamped removal reads "Remove 0" instead of claiming to have removed 5.
 *
 * @param {string} mode ADD | REMOVE | SET
 * @param {number} requested the amount the operator typed
 * @param {number} actualDelta the real change after clamping
 * @return {string}
 */
function formatChangeLabel_(mode, requested, actualDelta) {
  var delta = toNumber_(actualDelta);
  if (delta === null) delta = 0;

  if (mode === 'ADD') {
    // The real change may be less than requested only if the caller passed a
    // different delta; the sign is always positive for an addition.
    return VERB_ADD + ' +' + formatNumber_(Math.abs(delta));
  }
  if (mode === 'REMOVE') {
    // actualDelta is negative by nature; Math.abs prevents "Remove --2".
    return VERB_REMOVE + ' -' + formatNumber_(Math.abs(delta));
  }
  return VERB_CHANGE + ' set ' + formatNumber_(requested);
}

/**
 * Formats a number without trailing ".0" noise.
 *
 * @param {number} value
 * @return {string}
 */
function formatNumber_(value) {
  var num = toNumber_(value);
  if (num === null) return '0';
  if (Math.abs(num - Math.round(num)) < 1e-9) return String(Math.round(num));
  return String(num);
}

// ============================================================================
// TIMESTAMPS
// ============================================================================

var TIMEZONE_ = 'Asia/Jakarta';

/**
 * Current time formatted for sheet display: "yyyy-MM-dd HH:mm:ss".
 * Stored as a STRING on purpose: a Date object renders differently depending on
 * the viewer's locale, and a physical-count audit trail must be unambiguous.
 *
 * @return {string}
 */
function nowStamp_() {
  return Utilities.formatDate(new Date(), TIMEZONE_, 'yyyy-MM-dd HH:mm:ss');
}

/**
 * Compact stamp used inside photo filenames.
 *
 * @return {string}
 */
function nowFileStamp_() {
  return Utilities.formatDate(new Date(), TIMEZONE_, 'yyyyMMdd-HHmmss');
}

/**
 * Converts any cell value into a sortable/displayable timestamp string.
 *
 * @param {*} value
 * @return {string}
 */
function toStampString_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    if (isNaN(value.getTime())) return '';
    return Utilities.formatDate(value, TIMEZONE_, 'yyyy-MM-dd HH:mm:ss');
  }
  return collapseWhitespace_(value);
}

// ============================================================================
// IDS
// ============================================================================

/**
 * Random hex token used as a transaction id.
 *
 * @param {number=} bytes
 * @return {string}
 */
function randomToken_(bytes) {
  var size = bytes || 16;
  var chars = [];
  for (var i = 0; i < size; i++) {
    chars.push(('0' + Math.floor(Math.random() * 256).toString(16)).slice(-2));
  }
  return chars.join('');
}

/**
 * Returns a transaction id, generating one when the caller did not supply it.
 * The dialog always supplies one; this fallback keeps direct function calls
 * (menu, macro, editor Run) working.
 *
 * @param {*} provided
 * @return {string}
 */
function resolveTxnId_(provided) {
  var text = collapseWhitespace_(provided);
  if (text !== '' && /^[A-Za-z0-9_\-]{8,64}$/.test(text)) return text;
  return 'auto-' + randomToken_(12);
}

// ============================================================================
// RESPONSE ENVELOPE
// ============================================================================

/**
 * Standard success/failure envelope shared by every public function and by the
 * dialog bridge. Matches the convention documented in
 * KPM&LineFeeding_scirpt/.agents/rules/gas_best_practices.md §4.
 *
 * @param {boolean} success
 * @param {*} data
 * @param {string=} code
 * @param {string=} message
 * @return {{success: boolean, data: *, error: ?{code: string, message: string}}}
 */
function makeResult_(success, data, code, message) {
  return {
    success: Boolean(success),
    data: data === undefined ? null : data,
    error: success ? null : { code: code || 'ERROR', message: message || 'Terjadi kesalahan.' }
  };
}

/**
 * @param {*} data
 * @return {Object} success envelope
 */
function okResult_(data) {
  return makeResult_(true, data);
}

/**
 * @param {string} code
 * @param {string} message
 * @return {Object} failure envelope
 */
function failResult_(code, message) {
  return makeResult_(false, null, code, message);
}

/**
 * Wraps a function so any thrown error becomes a failure envelope instead of an
 * unhandled exception. Used by every public entry point.
 *
 * @param {string} label human-readable context for the log
 * @param {Function} fn
 * @return {Object} envelope
 */
function guarded_(label, fn) {
  try {
    return fn();
  } catch (err) {
    var message = (err && err.message) ? err.message : String(err);
    try {
      console.error('[' + label + '] ' + message + '\n' + (err && err.stack ? err.stack : ''));
    } catch (logErr) {
      // console may be unavailable in some contexts
    }
    return failResult_('UNHANDLED', label + ': ' + message);
  }
}

/**
 * Throws a coded error that guarded_ will surface verbatim.
 *
 * @param {string} code
 * @param {string} message
 */
function throwCoded_(code, message) {
  var err = new Error(message);
  err.code = code;
  throw err;
}

/**
 * Shows an alert when a spreadsheet UI is available; logs otherwise.
 * Public functions are often run from the Apps Script editor, where
 * SpreadsheetApp.getUi() throws.
 *
 * @param {string} title
 * @param {string} message
 * @return {boolean} true when the alert was actually shown
 */
function alertUser_(title, message) {
  try {
    SpreadsheetApp.getUi().alert(title, message, SpreadsheetApp.getUi().ButtonSet.OK);
    return true;
  } catch (err) {
    console.log('[' + title + '] ' + message);
    return false;
  }
}
