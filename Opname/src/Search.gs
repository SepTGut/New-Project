/**
 * ============================================================================
 * SEARCH.gs — Item lookup over Main-Interface.
 * ============================================================================
 *
 * Three matching layers, in decreasing order of confidence:
 *
 *   1. EXACT ID / NO   — the primary key. Always wins, always returns one item.
 *   2. TOKEN MATCH     — every query token must appear in the item's text.
 *                        Order-independent ("abb relay" == "relay abb").
 *   3. COMPACT + FUZZY — punctuation-blind matching ("bearing6204" finds
 *                        "Bearing 6204 ZZ") and typo tolerance ("bearng" still
 *                        finds "Bearing").
 *
 * Layers 1 and 2 are the everyday path. Layers 3 are ported from
 * KPM&LineFeeding_scirpt/gas/SearchBar.gs, where they were tuned against real
 * operator input — specifically:
 *
 *   - COMPACT: strip everything but [a-z0-9]. "JST J24 DFS-40V-KE" becomes
 *     "jstj24dfs40vke", so a query without spaces or hyphens still matches.
 *   - DICE: bigram similarity, not Levenshtein. KPM's notes record that
 *     Levenshtein contributed little and cost the most in the hot path.
 *
 * WHAT IS DELIBERATELY NOT PORTED: the client-side index, the CacheService
 * chunking, and the hybrid client/server mode. Those exist to keep a 28-column
 * monitor sheet with thousands of rows responsive inside a dialog. This sheet
 * holds tens to hundreds of items, where a linear scan is single-digit
 * milliseconds — see tests/search_bench.js for the measurements behind that
 * claim.
 */

// ============================================================================
// TUNABLES
// ============================================================================

// Minimum Dice similarity (0..1) for a fuzzy match to count.
// 0.6 is KPM's value: below that, unrelated words start matching.
var SEARCH_FUZZY_MIN_DICE = 0.6;

// Fuzzy is only attempted for queries in this length range. Very short queries
// produce meaningless bigrams; very long ones are almost never typos.
//
// KPM uses 4. This project uses 3, because a warehouse name is usually
// "Word Number-suffix" ("Wago 769-413") and operators abbreviate the WORD:
// "wgo", "wag", "brg". A 3-character query is a plausible abbreviation here in a
// way it is not in KPM's free-text description column.
var SEARCH_FUZZY_MIN_LEN = 3;
var SEARCH_FUZZY_MAX_LEN = 32;

// Hard cap on fuzzy comparisons per search, so a pathological query cannot make
// the dialog feel stuck. KPM uses the same idea (its SEARCH_FUZZY_BUDGET).
var SEARCH_FUZZY_BUDGET = 400;

// Cells longer than this are truncated before compaction. Guards against a
// pasted blob being scanned in full.
var SEARCH_COMPACT_MAX_LEN = 400;

// ============================================================================
// COMPACT FORM
// ============================================================================

/**
 * Reduces a value to its searchable compact form: lowercase, accents removed,
 * everything except [a-z0-9] stripped.
 *
 * This is what makes "bearing6204" match "Bearing 6204 ZZ" and
 * "JST J24 DFS-40V-KE" match "jstj24dfs40vke".
 *
 * @param {*} value
 * @return {string}
 */
function compactSearchText_(value) {
  if (value === null || value === undefined) return '';

  var text = String(value);
  if (text.length > SEARCH_COMPACT_MAX_LEN) {
    text = text.substring(0, SEARCH_COMPACT_MAX_LEN);
  }

  text = text.toLowerCase();

  // Strip diacritics when the engine supports it (V8 does).
  if (/[^\x00-\x7F]/.test(text)) {
    try {
      if (text.normalize) {
        text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      }
    } catch (err) {
      // Older engine — fall through with the accents intact.
    }
  }

  return text.replace(/[^a-z0-9]/g, '');
}

/**
 * Removes leading zeros from each numeric run, so "001" == "1" and
 * "mtr000123" == "mtr123", while "100" stays "100".
 *
 * Ported from KPM's searchStripZeroPad_.
 *
 * @param {string} compact
 * @return {string}
 */
function stripZeroPad_(compact) {
  var text = String(compact || '');
  var next = text.replace(/(^|\D)0+(\d)/g, '$1$2');

  // A run like "0000" needs more than one pass to collapse fully.
  while (next !== text) {
    text = next;
    next = text.replace(/(^|\D)0+(\d)/g, '$1$2');
  }
  return text;
}

/**
 * Splits a compact query into word tokens at letter/digit boundaries.
 *
 * The query is already stripped of separators, so "bearing6204" is split into
 * ["bearing", "6204"] by the letter→digit transition.
 *
 * @param {string} compact
 * @return {Array<string>} empty when the query is effectively one word
 */
function buildCompactTokens_(compact) {
  var words = String(compact || '').match(/[a-z]+|\d+/g);
  if (!words || words.length < 2) return [];

  var out = [];
  for (var i = 0; i < words.length; i++) {
    if (words[i].length >= 2) out.push(words[i]);
  }
  return out.length >= 2 ? out : [];
}

// ============================================================================
// FUZZY SIMILARITY
// ============================================================================

/**
 * Dice coefficient over bigrams: 0 = unrelated, 1 = identical.
 *
 * Chosen over Levenshtein because it tolerates transpositions ("wgao" vs "wago")
 * and costs one pass instead of a matrix.
 *
 * @param {string} a
 * @param {string} b
 * @return {number}
 */
function diceCoefficient_(a, b) {
  var la = a.length;
  var lb = b.length;

  if (!la || !lb) return 0;
  if (a === b) return 1;
  if (la < 2 || lb < 2) return 0;
  if (la > SEARCH_FUZZY_MAX_LEN || lb > SEARCH_FUZZY_MAX_LEN) return 0;

  // Bigram counts for `a`. Parallel arrays are faster than an object here,
  // which matters because this runs inside the per-item loop.
  var keys = [];
  var counts = [];
  var i, j, found;

  for (i = 0; i < la - 1; i++) {
    var gram = a.substr(i, 2);
    found = -1;
    for (j = 0; j < keys.length; j++) {
      if (keys[j] === gram) { found = j; break; }
    }
    if (found >= 0) {
      counts[found]++;
    } else {
      keys.push(gram);
      counts.push(1);
    }
  }

  // Count how many of b's bigrams are covered.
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
 *
 * Returns the true distance when it is <= maxDistance, otherwise maxDistance+1
 * (an "at least this far" sentinel). The bound lets the inner loop exit early,
 * so this stays cheap.
 *
 * WHY THIS EXISTS ALONGSIDE DICE:
 * Bigram Dice cannot recover a DELETED or INSERTED middle letter in a short
 * word. "wgo" has bigrams [wg,go]; "wago" has [wa,ag,go] — only one matches, so
 * Dice = 0.4, well under the 0.6 gate. Yet "wgo" is obviously "Wago" with a
 * dropped 'a', and that is exactly how warehouse staff abbreviate.
 *
 * Dice stays for longer strings (it tolerates transposition and is one pass),
 * and this handles the short-abbreviation case Dice structurally misses.
 *
 * Cost control: only called for words whose length is already within the gate,
 * and only when Dice has failed, so it runs on very few candidates.
 *
 * @param {string} a
 * @param {string} b
 * @param {number} maxDistance
 * @return {number} distance, or maxDistance+1 when further than that
 */
function boundedLevenshtein_(a, b, maxDistance) {
  var la = a.length;
  var lb = b.length;

  if (a === b) return 0;
  if (la === 0) return lb <= maxDistance ? lb : maxDistance + 1;
  if (lb === 0) return la <= maxDistance ? la : maxDistance + 1;

  // Length difference alone can exceed the budget.
  if (Math.abs(la - lb) > maxDistance) return maxDistance + 1;

  // Single rolling row: O(min(la,lb)) memory, O(la*lb) time.
  var previous = [];
  var current = [];
  var i, j;

  for (j = 0; j <= lb; j++) previous[j] = j;

  for (i = 1; i <= la; i++) {
    current[0] = i;
    var rowMin = current[0];

    for (j = 1; j <= lb; j++) {
      var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;

      var deletion = previous[j] + 1;
      var insertion = current[j - 1] + 1;
      var substitution = previous[j - 1] + cost;

      var best = deletion < insertion ? deletion : insertion;
      if (substitution < best) best = substitution;

      current[j] = best;
      if (best < rowMin) rowMin = best;
    }

    // Every remaining cell in this row is already over budget.
    if (rowMin > maxDistance) return maxDistance + 1;

    var swap = previous;
    previous = current;
    current = swap;
  }

  var distance = previous[lb];
  return distance <= maxDistance ? distance : maxDistance + 1;
}

// ============================================================================
// QUERY PREPARATION
// ============================================================================

/**
 * Pre-computes everything that depends only on the query, once per search.
 *
 * Doing this here rather than per item is the single biggest reason the
 * per-item work stays cheap.
 *
 * @param {string} query
 * @return {Object}
 */
function prepareQuery_(query) {
  var raw = collapseWhitespace_(query);
  var normalised = normalizeKeyPart_(raw);
  var compact = compactSearchText_(raw);

  var variants = compact === '' ? [] : [compact];
  var stripped = stripZeroPad_(compact);
  if (stripped !== '' && stripped !== compact) variants.push(stripped);

  return {
    raw: raw,
    normalised: normalised,
    tokens: tokenizeQuery_(raw),
    compact: compact,
    compactVariants: variants,
    compactTokens: buildCompactTokens_(compact),
    id: normalizeId_(raw),
    fuzzyEligible: compact.length >= SEARCH_FUZZY_MIN_LEN &&
      compact.length <= SEARCH_FUZZY_MAX_LEN
  };
}

// ============================================================================
// MATCHING
// ============================================================================

/**
 * Splits a query into normalised tokens.
 *
 * @param {string} query
 * @return {Array<string>}
 */
function tokenizeQuery_(query) {
  var normalised = normalizeKeyPart_(query);
  if (normalised === '') return [];
  return normalised.split(/[\s,;|]+/).filter(function (token) {
    return token !== '';
  });
}

/**
 * Scores one item against a prepared query.
 *
 * Higher is better. 0 means "no match".
 *
 * Precedence, highest first:
 *   1. Exact Id — the primary key. Must always resolve to exactly one item.
 *   2. Exact display No.
 *   3. Exact whole-field match (name, material code, shelf).
 *   4. All tokens present — order-independent.
 *   5. Compact match — punctuation-blind.
 *   6. Compact token match — partial coverage, e.g. "bearing6204" vs a cell
 *      containing both words.
 *   7. Fuzzy — typo tolerance, budget-limited.
 *
 * @param {Object} item
 * @param {Object} q prepared query from prepareQuery_
 * @param {Object} budget mutable {used: number}
 * @return {number}
 */
function scoreItem_(item, q, budget) {
  if (q.compact === '' && q.normalised === '') return 0;

  var itemId = normalizeId_(item.id);
  var spec = normalizeKeyPart_(item.spesification);
  var kode = normalizeKeyPart_(item.kodeMaterial);
  var lokasi = normalizeKeyPart_(item.lokasi);
  var desc = normalizeKeyPart_(item.description);
  var noText = normalizeKeyPart_(item.no);

  // ── 1. Exact Id ──────────────────────────────────────────────────────
  if (q.id !== '' && itemId !== '' && q.id === itemId) {
    return 20000;
  }

  // ── 2. Exact display No ──────────────────────────────────────────────
  if (q.normalised !== '' && q.normalised === noText) {
    return 10000;
  }

  // ── 3. Exact whole-field ─────────────────────────────────────────────
  if (q.normalised !== '') {
    if (q.normalised === spec) return 9000;
    if (q.normalised === kode && kode !== KODE_MATERIAL_BLANK) return 8500;
    if (q.normalised === lokasi) return 8000;
  }

  // ── 4. All tokens present (order-independent) ────────────────────────
  var haystack = [itemId, spec, kode, lokasi, desc].join(' ');
  var allTokens = q.tokens.length > 0;
  if (allTokens) {
    for (var t = 0; t < q.tokens.length; t++) {
      if (haystack.indexOf(q.tokens[t]) === -1) { allTokens = false; break; }
    }
  }

  var score = 0;

  if (allTokens) {
    score = 100 * q.tokens.length;
    for (var i = 0; i < q.tokens.length; i++) {
      var token = q.tokens[i];
      if (itemId !== '' && itemId.indexOf(token) !== -1) score += 90;
      if (spec.indexOf(token) !== -1) score += 60;
      if (kode !== KODE_MATERIAL_BLANK && kode.indexOf(token) !== -1) score += 55;
      if (lokasi.indexOf(token) !== -1) score += 25;
      if (desc.indexOf(token) !== -1) score += 10;
    }
    if (spec.indexOf(q.normalised) === 0) score += 400;
    if (kode !== KODE_MATERIAL_BLANK && kode.indexOf(q.normalised) === 0) score += 380;
  }

  // ── 5. Compact match (punctuation-blind) ─────────────────────────────
  // This is what makes "bearing6204" find "Bearing 6204 ZZ".
  if (q.compactVariants.length > 0) {
    var compactSpec = compactSearchText_(item.spesification);
    var compactKode = compactSearchText_(item.kodeMaterial);
    var compactLokasi = compactSearchText_(item.lokasi);
    var compactDesc = compactSearchText_(item.description);
    var compactHay = compactSpec + compactKode + compactLokasi + compactDesc;

    for (var v = 0; v < q.compactVariants.length; v++) {
      var variant = q.compactVariants[v];
      if (variant === '') continue;

      if (compactSpec === variant) { score = Math.max(score, 7000); break; }
      if (compactHay.indexOf(variant) === 0) { score = Math.max(score, 1200); }
      else if (compactHay.indexOf(variant) !== -1) { score = Math.max(score, 900); }
      else if (compactSpec.indexOf(variant) === 0) { score = Math.max(score, 1100); }
    }

    // ── 6. Compact token coverage ─────────────────────────────────────
    // "bearing6204" splits into ["bearing","6204"]; a cell containing both
    // scores even though the whole compact string never appears verbatim.
    if (q.compactTokens.length > 1) {
      var matched = 0;
      for (var ct = 0; ct < q.compactTokens.length; ct++) {
        if (compactHay.indexOf(q.compactTokens[ct]) !== -1) matched++;
      }
      if (matched > 0) {
        var coverage = matched / q.compactTokens.length;
        var tokenScore = coverage >= 1 ? 1000
                       : coverage >= 0.5 ? 600
                       : 300;
        score = Math.max(score, tokenScore);
      }
    }
  }

  // A confident hit needs no fuzzy work.
  if (score >= 600) return score;

  // ── 7. Fuzzy (typo tolerance) ────────────────────────────────────────
  if (!q.fuzzyEligible) return score;
  if (budget && budget.used >= SEARCH_FUZZY_BUDGET) return score;

  var qMain = q.compactVariants.length > 0 ? q.compactVariants[0] : q.compact;
  if (qMain === '') return score;

  // Candidates are the item's individual WORDS, not just the whole cell text.
  //
  // WHY THIS BEATS KPM'S APPROACH: KPM compares the query against the entire
  // compacted cell. For "Wago 769-413" that is "wago769413", so a 3-letter query
  // like "wgo" scores Dice("wgo","wago769413") = 0.18 — far below the 0.6 gate,
  // and the length gate rejects it outright. But Dice("wgo","wago") = 0.4, and
  // comparing against the word "wago" is what the operator actually means.
  //
  // Comparing per-word costs one extra split per item and makes abbreviation
  // and typo matching work on the first word of a name, which is how warehouse
  // items are named.
  var candidateWords = collectSearchWords_(item);

  // For a multi-word query, each QUERY word is matched against each ITEM word.
  //
  // Comparing only the whole compacted query against item words fails when a
  // single word carries the typo: "rely abb" compacts to "relyabb", and
  // Lev("relyabb","relay") = 3, well over any sane allowance. But
  // Lev("rely","relay") = 1. Splitting the query is what makes per-word typo
  // tolerance actually work.
  var queryWords = q.tokens.length > 1
    ? q.tokens.map(function (t) { return compactSearchText_(t); })
        .filter(function (t) { return t.length >= SEARCH_FUZZY_MIN_LEN; })
    : [qMain];

  if (queryWords.length === 0) queryWords = [qMain];

  for (var qw = 0; qw < queryWords.length; qw++) {
    var probe = queryWords[qw];
    if (probe === '') continue;
    if (probe.length < SEARCH_FUZZY_MIN_LEN) continue;
    if (probe.length > SEARCH_FUZZY_MAX_LEN) continue;

    for (var w = 0; w < candidateWords.length; w++) {
      var word = candidateWords[w];
      if (word === '') continue;
      if (word.length > SEARCH_FUZZY_MAX_LEN) continue;

      // Length gate against the WORD, not the whole name.
      var diff = Math.abs(probe.length - word.length);
      var maxDiff = Math.max(2, Math.floor(Math.max(probe.length, word.length) * 0.5));
      if (diff > maxDiff) continue;

      // First-character gate: a typo almost never changes the first letter.
      if (probe.charAt(0) !== word.charAt(0) &&
          word.indexOf(probe.substring(0, 2)) === -1) {
        continue;
      }

      if (budget) budget.used++;

      var similarity = diceCoefficient_(probe, word);

      if (similarity >= SEARCH_FUZZY_MIN_DICE) {
        // Weight a match on the item NAME (word index 0) higher.
        var bonus = w === 0 ? 60 : 0;
        // A multi-word query where only one word fuzzily matches is weaker
        // evidence than a single-word query matching outright.
        var coveragePenalty = queryWords.length > 1 ? 120 : 0;
        score = Math.max(score,
          Math.floor(250 + similarity * 440) + bonus - coveragePenalty);
        continue;
      }

      // ── Edit-distance fallback ───────────────────────────────────────
      // Dice structurally misses a deleted middle letter in a short word
      // ("wgo" vs "wago" = 0.4). An edit-distance check catches it.
      //
      // The allowance scales with word length: one edit for short words, two
      // for longer ones. That keeps "wgo"→"wago" (1 deletion) matching while
      // preventing unrelated short words from colliding.
      var allowance = word.length <= 4 ? 1 : 2;
      var distance = boundedLevenshtein_(probe, word, allowance);

      if (distance <= allowance) {
        var editScore = distance === 0 ? 800 : (distance === 1 ? 520 : 430);
        if (w === 0) editScore += 40;
        if (queryWords.length > 1) editScore -= 120;
        score = Math.max(score, editScore);
      }
    }
  }

  return score;
}

/**
 * Collects the individual words of an item that fuzzy matching may compare
 * against, most significant first.
 *
 * Order matters: index 0 is the item name, which earns a scoring bonus.
 *
 * IMPORTANT — splitting happens BEFORE compaction.
 * compactSearchText_ removes spaces, so "Relay ABB CR-M230" becomes the single
 * blob "relayabbcrm" and splitting that yields nonsense words. The raw text must
 * be split on whitespace/punctuation first, then each word compacted
 * individually. Getting this backwards silently broke every multi-word name.
 *
 * @param {Object} item
 * @return {Array<string>} compacted words, deduplicated
 */
function collectSearchWords_(item) {
  var sources = [
    item.spesification,
    item.kodeMaterial,
    item.lokasi
  ];

  var words = [];
  var seen = {};

  for (var s = 0; s < sources.length; s++) {
    var raw = sources[s];
    if (raw === null || raw === undefined) continue;

    var text = String(raw).trim();
    if (text === '') continue;

    // Split the RAW text on whitespace and punctuation, keeping alphanumeric
    // runs. "Relay ABB CR-M230" -> ["Relay","ABB","CR","M230"].
    var rawParts = text.match(/[A-Za-z0-9]+/g) || [];

    for (var p = 0; p < rawParts.length; p++) {
      // Now compact each word on its own (handles accents).
      var part = compactSearchText_(rawParts[p]);
      if (part === '') continue;
      if (part.length < 2) continue;
      if (seen[part]) continue;
      seen[part] = true;
      words.push(part);
    }
  }

  return words;
}

/**
 * Searches a list of items.
 *
 * @param {Array<Object>} items
 * @param {string} query
 * @param {number=} limit
 * @return {Array<Object>} matches, best first
 */
function searchItems_(items, query, limit) {
  var max = toNumber_(limit);
  if (max === null || max <= 0) max = SEARCH_DEFAULT_LIMIT;
  if (max > SEARCH_MAX_LIMIT) max = SEARCH_MAX_LIMIT;

  var q = prepareQuery_(query);
  if (q.normalised === '' && q.compact === '') {
    return items.slice(0, max);
  }

  // ── Exact Id short-circuit ───────────────────────────────────────────
  // An exact Id is the primary key and must resolve to EXACTLY ONE item.
  //
  // Without this, the fuzzy layer happily adds lookalikes: searching "00042"
  // also matches id "00004" by edit distance, so the operator sees two rows for
  // a query that has one unambiguous answer. Exact key beats fuzzy, always.
  if (q.id !== '') {
    for (var e = 0; e < items.length; e++) {
      if (normalizeId_(items[e].id) === q.id) {
        return [items[e]];
      }
    }
  }

  var budget = { used: 0 };
  var scored = [];

  for (var i = 0; i < items.length; i++) {
    var score = scoreItem_(items[i], q, budget);
    if (score > 0) {
      scored.push({ item: items[i], score: score, order: i });
    }
  }

  scored.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return a.order - b.order; // stable: keep sheet order on ties
  });

  var out = [];
  for (var s = 0; s < scored.length && out.length < max; s++) {
    out.push(scored[s].item);
  }
  return out;
}

/**
 * Public data endpoint used by the dialog: returns matching items as plain
 * objects (no sheet references).
 *
 * @param {string} query
 * @param {number=} limit
 * @return {Object} result envelope
 */
function opnameSearchItems(query, limit) {
  return guarded_('opnameSearchItems', function () {
    var items = readAllItems_();
    var matches = searchItems_(items, query, limit);
    return okResult_({
      query: collapseWhitespace_(query),
      total: items.length,
      count: matches.length,
      items: matches.map(serializeItem_)
    });
  });
}

/**
 * Converts an item object into the minimal shape the dialog needs.
 *
 * @param {Object} item
 * @return {Object}
 */
function serializeItem_(item) {
  return {
    rowIndex: item.rowIndex,
    no: item.no,
    id: normalizeId_(item.id),
    lokasi: item.lokasi,
    kodeMaterial: item.kodeMaterial,
    spesification: item.spesification,
    status: item.status,
    statusLabel: statusLabel_(item.status),
    qty: item.qty,
    uom: item.uom,
    description: item.description,
    latestUpdate: item.latestUpdate,
    by: item.by,
    foto: item.foto,
    key: normalizeId_(item.id)
  };
}

// ============================================================================
// FIND-BOX DRIVEN SEARCH
// ============================================================================

/**
 * Reads the "FIND :" box on the active sheet, searches, and jumps to the single
 * best match. Designed to be wired to the 🔍 shape already sitting on
 * E3:E4 of both tabs (Insert > Drawing > Assign script -> opnameFind).
 *
 * Behaviour:
 *   - exactly one strong match  -> select and scroll to that row
 *   - several matches           -> open the picker dialog
 *   - none                      -> offer to register the text as a new item
 *
 * @return {Object} result envelope
 */
function opnameFind() {
  return guarded_('opnameFind', function () {
    var book = getBook_();
    var sheet = book.getActiveSheet();
    var sheetName = sheet.getName();

    // The FIND box lives on both tabs; searching always targets Main.
    var query = readFindBox_(sheet);

    if (query === '') {
      return failResult_('EMPTY_QUERY',
        'Kotak "FIND :" masih kosong. Ketik nama barang, kode material, atau nomor item.');
    }

    var items = readAllItems_();
    if (items.length === 0) {
      return failResult_('NO_ITEMS',
        'Belum ada item di ' + SHEET_MAIN + '. Daftarkan item dulu lewat menu ➕ Tambah Item Baru.');
    }

    var matches = searchItems_(items, query, SEARCH_MAX_LIMIT);

    if (matches.length === 0) {
      var proceed = confirmUser_(
        'Tidak ditemukan',
        'Tidak ada item yang cocok dengan "' + query + '".\n\nDaftarkan sebagai item baru?'
      );
      if (proceed) {
        // Open the registration form pre-filled with the searched text. Calling
        // addItemCore_ directly would fail: Lokasi and Qty are required and the
        // operator has not supplied them yet.
        return opnameOpenDialog({ mode: 'NEW', prefill: query });
      }
      return failResult_('NOT_FOUND', 'Tidak ada item yang cocok dengan "' + query + '".');
    }

    if (matches.length === 1) {
      focusItemRow_(matches[0]);
      return okResult_({
        mode: 'focused',
        query: query,
        item: serializeItem_(matches[0])
      });
    }

    // Multiple matches: hand them to the picker dialog.
    openPickerDialog_(query, matches);
    return okResult_({ mode: 'picker', query: query, count: matches.length });
  });
}

/**
 * Selects and scrolls to an item's row in Main-Interface.
 *
 * @param {Object} item
 */
function focusItemRow_(item) {
  try {
    var sheet = getMainSheet_();
    var book = getBook_();
    book.setActiveSheet(sheet);

    var target = sheet.getRange(item.rowIndex, COL_MAIN.SPESIFICATION);
    sheet.setActiveRange(target);

    // Activate the whole row so the operator sees the context, but keep the
    // name cell as the active cell for keyboard navigation.
    sheet.getRange(item.rowIndex, 1, 1, TOTAL_COLS).activate();
    sheet.setActiveRange(target);
  } catch (err) {
    console.log('focusItemRow_ note: ' + err.message);
  }
}

/**
 * Wraps SpreadsheetApp.getUi().alert with YES/NO and returns the boolean.
 * Falls back to false (safe default) when no UI is available.
 *
 * @param {string} title
 * @param {string} message
 * @return {boolean}
 */
function confirmUser_(title, message) {
  try {
    var ui = SpreadsheetApp.getUi();
    var response = ui.alert(title, message, ui.ButtonSet.YES_NO);
    return response === ui.Button.YES;
  } catch (err) {
    console.log('[' + title + '] ' + message);
    return false;
  }
}
