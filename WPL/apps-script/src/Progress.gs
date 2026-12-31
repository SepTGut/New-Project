/**
 * ============================================================================
 * Progress.gs — Percentage-only progress model + Target/Satuan helper.
 * ============================================================================
 *
 * Progres is always stored as a numeric percentage 0-100 so AVG(), SUM(),
 * and building-level rollups remain accurate across every report.
 *
 * When a synced Master point includes Target & Satuan, the dialog offers an
 * optional volume -> percentage calculator (computePercentFromVolume_).
 */

/**
 * Validates and normalises a percentage (0..100, rounded to 2 decimals).
 * Accepts number or string like "40", "40%", "40,5".
 *
 * @param {*} raw
 * @return {number}
 */
function normalizeProgres_(raw) {
  var n = toNumber_(raw);
  if (n === null) {
    throwCoded_('PROGRES_REQUIRED', 'Isi progres dalam persen (0-100).');
  }
  if (n < 0 || n > 100) {
    throwCoded_('PROGRES_OUT_OF_RANGE', 'Progres harus antara 0 dan 100.');
  }
  return round2_(n);
}

/**
 * Coerces a value to a finite number or null. Accepts "15", 15, "15,5", "15%".
 * @param {*} value
 * @return {number|null}
 */
function toNumber_(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return isFinite(value) ? value : null;
  var s = String(value).trim().replace('%', '').replace(',', '.').trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  var n = Number(s);
  return isFinite(n) ? n : null;
}

/**
 * Rounds to 2 decimal places.
 * @param {number} n
 * @return {number}
 */
function round2_(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Formats a percentage for display.
 * @param {number|null} n
 * @return {string}
 */
function formatProgres_(n) {
  if (n === null || n === undefined || isNaN(n)) return '-';
  var r = round2_(n);
  return (r === Math.floor(r) ? String(Math.floor(r)) : String(r)) + '%';
}

/**
 * Computes a clamped percentage from a done volume and a Master target.
 *
 * @param {*} doneRaw
 * @param {*} targetRaw
 * @return {{percent: number, done: number, target: number, rawRatio: string, clamped: boolean}}
 */
function computePercentFromVolume_(doneRaw, targetRaw) {
  var done = toNumber_(doneRaw);
  var target = toNumber_(targetRaw);

  if (done === null || done < 0) {
    throwCoded_('VOLUME_INVALID', 'Jumlah selesai harus angka >= 0.');
  }
  if (target === null || target <= 0) {
    throwCoded_('TARGET_INVALID', 'Target titik harus lebih dari 0.');
  }

  var rawPct = (done / target) * 100;
  var clamped = rawPct > 100;
  var pct = round2_(clamped ? 100 : rawPct);

  return {
    percent: pct,
    done: round2_(done),
    target: round2_(target),
    rawRatio: round2_(done) + '/' + round2_(target),
    clamped: clamped
  };
}
