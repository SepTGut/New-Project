/**
 * ============================================================================
 * Search.gs — Three-layer lookup over Laporan & Master (Opname/KPM pattern).
 * ============================================================================
 *
 * Layers in decreasing priority:
 *   1. EXACT ID      — IdLaporan, ID Titik (Lokasi), or IdPekerjaan
 *   2. TOKEN MATCH   — every query token present (order-independent)
 *   3. COMPACT/FUZZY — punctuation-blind & bigram Dice + bounded Levenshtein
 */

var SEARCH_FUZZY_MIN_DICE = 0.6;
var SEARCH_FUZZY_MIN_LEN = 3;
var SEARCH_FUZZY_MAX_LEN = 32;
var SEARCH_FUZZY_BUDGET = 400;
var SEARCH_COMPACT_MAX_LEN = 400;

/**
 * Reduces text to lowercase alphanumeric form for punctuation-blind search.
 * @param {*} value
 * @return {string}
 */
function compactSearchText_(value) {
  if (value === null || value === undefined) return '';
  var text = String(value);
  if (text.length > SEARCH_COMPACT_MAX_LEN) text = text.substring(0, SEARCH_COMPACT_MAX_LEN);
  text = text.toLowerCase();
  if (/[^\x00-\x7F]/.test(text)) {
    try {
      if (text.normalize) text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    } catch (err) {}
  }
  return text.replace(/[^a-z0-9]/g, '');
}

/**
 * Bigram Dice coefficient (0..1).
 * @param {string} a
 * @param {string} b
 * @return {number}
 */
function diceCoefficient_(a, b) {
  var la = a.length, lb = b.length;
  if (!la || !lb) return 0;
  if (a === b) return 1;
  if (la < 2 || lb < 2) return 0;
  if (la > SEARCH_FUZZY_MAX_LEN || lb > SEARCH_FUZZY_MAX_LEN) return 0;

  var keys = [], counts = [];
  var i, j, found;
  for (i = 0; i < la - 1; i++) {
    var gram = a.substr(i, 2);
    found = -1;
    for (j = 0; j < keys.length; j++) { if (keys[j] === gram) { found = j; break; } }
    if (found >= 0) counts[found]++;
    else { keys.push(gram); counts.push(1); }
  }

  var matches = 0;
  for (i = 0; i < lb - 1; i++) {
    var bGram = b.substr(i, 2);
    for (j = 0; j < keys.length; j++) {
      if (keys[j] === bGram && counts[j] > 0) {
        counts[j]--;
        matches++;
        break;
      }
    }
  }
  return (2 * matches) / ((la - 1) + (lb - 1));
}

/**
 * Bounded Levenshtein edit distance.
 * @param {string} a
 * @param {string} b
 * @param {number} maxDistance
 * @return {number}
 */
function boundedLevenshtein_(a, b, maxDistance) {
  var la = a.length, lb = b.length;
  if (a === b) return 0;
  if (la === 0) return lb <= maxDistance ? lb : maxDistance + 1;
  if (lb === 0) return la <= maxDistance ? la : maxDistance + 1;
  if (Math.abs(la - lb) > maxDistance) return maxDistance + 1;

  var prev = [], curr = [];
  var i, j;
  for (j = 0; j <= lb; j++) prev[j] = j;

  for (i = 1; i <= la; i++) {
    curr[0] = i;
    var rowMin = curr[0];
    for (j = 1; j <= lb; j++) {
      var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      var best = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = best;
      if (best < rowMin) rowMin = best;
    }
    if (rowMin > maxDistance) return maxDistance + 1;
    var tmp = prev; prev = curr; curr = tmp;
  }
  return prev[lb] <= maxDistance ? prev[lb] : maxDistance + 1;
}

/**
 * @param {string} query
 * @return {Object}
 */
function prepareWplQuery_(query) {
  var raw = collapseWhitespace_(query);
  var lower = raw.toLowerCase();
  var tokens = lower ? lower.split(/[\s,;|]+/).filter(function (t) { return t !== ''; }) : [];
  var compact = compactSearchText_(raw);
  return {
    raw: raw,
    lower: lower,
    tokens: tokens,
    compact: compact,
    fuzzyEligible: compact.length >= SEARCH_FUZZY_MIN_LEN && compact.length <= SEARCH_FUZZY_MAX_LEN
  };
}

/**
 * Generic 3-layer scorer across exact IDs and text fields.
 * @param {Array<string>} exactIds
 * @param {Array<string>} textFields
 * @param {Object} q
 * @param {Object} budget
 * @return {number}
 */
function scoreRecord_(exactIds, textFields, q, budget) {
  if (!q.lower && !q.compact) return 0;

  var i;
  for (i = 0; i < exactIds.length; i++) {
    var ex = collapseWhitespace_(exactIds[i]).toLowerCase();
    if (ex && ex === q.lower) return 20000 - i * 100;
  }

  var hay = textFields.concat(exactIds).map(function (v) {
    return collapseWhitespace_(v).toLowerCase();
  }).join(' ');

  var score = 0;
  if (q.tokens.length > 0) {
    var allPresent = true;
    for (i = 0; i < q.tokens.length; i++) {
      if (hay.indexOf(q.tokens[i]) === -1) { allPresent = false; break; }
    }
    if (allPresent) {
      score = 1000 + q.tokens.length * 100;
      if (hay.indexOf(q.lower) !== -1) score += 400;
    }
  }

  if (q.compact) {
    var compactHay = compactSearchText_(hay);
    if (compactHay.indexOf(q.compact) !== -1) {
      score = Math.max(score, 900);
    }
  }

  if (score >= 600 || !q.fuzzyEligible) return score;
  if (budget && budget.used >= SEARCH_FUZZY_BUDGET) return score;

  var words = (hay.match(/[a-z0-9]+/g) || []).filter(function (w) { return w.length >= 2; });
  var probes = q.tokens.length > 1
    ? q.tokens.map(compactSearchText_).filter(function (t) { return t.length >= SEARCH_FUZZY_MIN_LEN; })
    : [q.compact];

  for (var p = 0; p < probes.length; p++) {
    var probe = probes[p];
    if (!probe || probe.length < SEARCH_FUZZY_MIN_LEN) continue;
    for (var w = 0; w < words.length; w++) {
      var word = words[w];
      if (word.length > SEARCH_FUZZY_MAX_LEN) continue;
      if (Math.abs(probe.length - word.length) > Math.max(2, Math.floor(Math.max(probe.length, word.length) * 0.5))) {
        continue;
      }
      if (budget) budget.used++;
      var dice = diceCoefficient_(probe, word);
      if (dice >= SEARCH_FUZZY_MIN_DICE) {
        score = Math.max(score, Math.floor(250 + dice * 400));
        continue;
      }
      var allow = word.length <= 4 ? 1 : 2;
      var dist = boundedLevenshtein_(probe, word, allow);
      if (dist <= allow) {
        score = Math.max(score, dist === 1 ? 500 : 410);
      }
    }
  }

  return score;
}

/**
 * Searches Master points using the 3-layer matcher.
 * @param {Array<Object>} points
 * @param {string} query
 * @return {Array<Object>}
 */
function searchMasterPoints_(points, query) {
  var q = prepareWplQuery_(query);
  if (!q.lower && !q.compact) return points;

  var budget = { used: 0 };
  var scored = [];
  for (var i = 0; i < points.length; i++) {
    var pt = points[i];
    var sc = scoreRecord_(
      [pt.id],
      [pt.gedung, pt.sub, pt.titik, pt.satuan],
      q, budget
    );
    if (sc > 0) scored.push({ item: pt, score: sc, order: i });
  }
  scored.sort(function (a, b) {
    return b.score !== a.score ? b.score - a.score : a.order - b.order;
  });
  return scored.map(function (s) { return s.item; });
}

/**
 * Searches Laporan rows (newest first on ties), enriched with _Audit fields.
 * @param {string} query
 * @param {number=} limit
 * @return {Array<Object>}
 */
function searchLaporan_(query, limit) {
  var max = toNumber_(limit);
  if (max === null || max <= 0) max = SEARCH_DEFAULT_LIMIT;
  if (max > SEARCH_MAX_LIMIT) max = SEARCH_MAX_LIMIT;

  var reports = listLaporan_(0);
  var auditMap = listAuditMap_().byLaporan;
  var enriched = [];
  for (var i = 0; i < reports.length; i++) {
    var r = reports[i];
    var a = auditMap[String(r.idLaporan)] || {};
    r.idPekerjaan = a.idPekerjaan || '';
    r.source = a.source || '';
    enriched.push(r);
  }

  var q = prepareWplQuery_(query);
  if (!q.lower && !q.compact) return enriched.slice(0, max);

  var budget = { used: 0 };
  var scored = [];
  for (var j = 0; j < enriched.length; j++) {
    var rep = enriched[j];
    var sc = scoreRecord_(
      [String(rep.idLaporan), rep.lokasi, rep.idPekerjaan],
      [rep.bangunan, rep.job, rep.pekerjaan, rep.user, rep.keterangan, rep.statusPerday, rep.jobStatus, rep.tanggal],
      q, budget
    );
    if (sc > 0) scored.push({ item: rep, score: sc, order: j });
  }
  scored.sort(function (a, b) {
    return b.score !== a.score ? b.score - a.score : a.order - b.order;
  });

  var out = [];
  for (var k = 0; k < scored.length && out.length < max; k++) {
    out.push(scored[k].item);
  }
  return out;
}

/**
 * Reads the FIND box from Laporan (primary input G3:Q4, fallback D3:E4).
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {string}
 */
function readFindBox_(sheet) {
  var v = collapseWhitespace_(sheet.getRange('G3').getValue());
  if (!v) v = collapseWhitespace_(sheet.getRange('D3').getValue());
  return v;
}

/**
 * Focuses and highlights a report row in Laporan.
 * @param {Object} report
 */
function focusLaporanRow_(report) {
  try {
    var sh = laporanSheet_();
    ss_().setActiveSheet(sh);
    var target = sh.getRange(report.rowIndex, COL.PEKERJAAN);
    sh.getRange(report.rowIndex, 1, 1, NCOLS).activate();
    sh.setActiveRange(target);
  } catch (err) {
    console.log('focusLaporanRow_ note: ' + err.message);
  }
}
