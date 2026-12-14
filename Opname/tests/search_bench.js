/**
 * ============================================================================
 * search_bench.js — Does indexing actually make search faster here?
 * ============================================================================
 *
 * Run:
 *   node tests/search_bench.js <path-to-src>
 *
 * THE QUESTION
 * The user asked: because items have a unique Id and the sheet is sorted, can we
 * index it and make search faster and more robust?
 *
 * The honest answer needs measurement, not intuition. This file compares:
 *
 *   A. LINEAR SCAN          — what Search.gs does today: prepare the query once,
 *                             then score every item.
 *   B. ID-ORDERED SCAN      — same, but binary-search the sorted Id column first
 *                             to resolve exact Id queries in O(log n).
 *   C. PREFIX INDEX         — a Map from compact prefix -> item indices, so a
 *                             query only touches candidates sharing that prefix.
 *   D. INVERTED TOKEN INDEX — a Map from token -> item indices (what KPM's
 *                             SearchBar effectively builds and caches).
 *
 * Each is timed over realistic item counts, with the SAME scoring function, so
 * the comparison isolates the lookup strategy rather than the match quality.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const SRC = process.argv[2] || path.join(__dirname, '..', 'src');

// ── Minimal GAS shim ─────────────────────────────────────────────────────
const scriptStore = {};
const docStore = {};
global.PropertiesService = {
  getScriptProperties: () => ({
    getProperty: k => (k in scriptStore ? scriptStore[k] : null),
    setProperty: (k, v) => { scriptStore[k] = String(v); }
  }),
  getDocumentProperties: () => ({
    getProperty: k => (k in docStore ? docStore[k] : null),
    setProperty: (k, v) => { docStore[k] = String(v); },
    deleteProperty: k => { delete docStore[k]; }
  })
};
global.CacheService = {
  getDocumentCache: () => {
    const m = {};
    return {
      get: k => (k in m ? m[k] : null),
      put: (k, v) => { m[k] = v; },
      remove: k => { delete m[k]; }
    };
  }
};
global.Utilities = { formatDate: () => '2026-01-01 00:00:00' };
global.SpreadsheetApp = {
  getUi: () => { throw new Error('no ui'); },
  getActiveSpreadsheet: () => null
};
global.Session = { getActiveUser: () => ({ getEmail: () => '' }) };
global.LockService = {
  getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} })
};

// ── Load the real source ─────────────────────────────────────────────────
let bundle = '';
for (const f of ['Config.gs', 'Util.gs', 'Status.gs', 'Schema.gs', 'Search.gs']) {
  bundle += fs.readFileSync(path.join(SRC, f), 'utf8') + '\n';
}
(0, eval)(bundle);

// ── Realistic corpus ─────────────────────────────────────────────────────
const NAMES = [
  'JST J24 DFS-40V-KE', 'R38FDS-40V-KE', 'San disk 64 gb',
  'Thermal overload relay', 'Wago 769-413', 'Heatshrink tube',
  'Konektor D-Sub 37-pin', 'MCB ABB S201 MT C6', 'Hinged frame 10B for 3 Modules',
  'Contactor ABB AX18-30-10', 'Relay ABB CR-M230', 'LED MR16',
  'Contactor AF09Z', 'Switched-mode power supply', 'Relay mors smith D-4204-Lg 110VDC',
  'Power Supply wago 787-1014q', 'Relay mors smitt KCD-U201 24VDC',
  'Mors smitt v29 relay socket', 'Intermedrate Plate PT 150 L',
  'Relay Timer ABB CT-SDD.22', 'Elektronik pin berlapis emas',
  'PSU WEIDMULLER PRO ECO 240W 24V', 'TE Connectivity Amp Dynamic D-300',
  'JST Connector', 'JST JVA Conector J320m', 'JST RV-KX-L',
  'M12 4P D-CODE D MALE', 'SKUN SOKET (Male + Female)', 'WAGO 25x2022-152',
  'Soket RS232 DB9 Konektor Female', 'M12 Crimp Slim D-Code', 'Connector D13 Female',
  'PIN PLC Receptacle Contact', 'Terminal Block Tide TXW S-S',
  'M12 D-Sub Crimping Male Needle', '64Q-2125 Relay DC110V',
  'Stop Kontak Panasonic WES JP 1121 W', 'Kontak Panasonic WESJP 11218',
  'Kabel NYY 2x1.5 mm', 'Kabel NYM 3x2.5 mm', 'Kabel Flexible 4x0.75 mm',
  'Baut M8 x 40 Stainless', 'Mur M8 Stainless', 'Ring Plate M8',
  'Baut M6 x 25 Galvanis', 'Bearing 6204 ZZ', 'Bearing 6205 ZZ',
  'Seal O-Ring 25mm', 'Filter Oli Compressor', 'Lampu LED Panel 36W',
  'Lampu LED Tube 18W', 'Fitting Lampu E27', 'Saklar Tunggal Panasonic',
  'Stop Kontak Arde 2 Lubang'
];

const LOKASI = ['RE01.1', 'RE01.2', 'RE02.1', 'RE03.1', 'RE04.1', 'RE05.1'];

function makeItems(n) {
  const items = [];
  for (let i = 0; i < n; i++) {
    items.push({
      rowIndex: 6 + i,
      no: String(i + 1),
      id: padId_(i % 100000),
      lokasi: LOKASI[i % LOKASI.length],
      kodeMaterial: i % 7 === 0 ? '19000' + String(i).padStart(6, '0') : '-',
      spesification: NAMES[i % NAMES.length] + (i >= NAMES.length ? ' #' + i : ''),
      status: 'good',
      qty: (i % 40) + 1,
      uom: 'Pcs',
      description: '',
      latestUpdate: '2026-12-05 10:00:00',
      by: 'Guntur',
      foto: ''
    });
  }
  return items;
}

// ============================================================================
// STRATEGY A — linear scan (current implementation)
// ============================================================================
function searchLinear(items, query, limit) {
  return searchItems_(items, query, limit);
}

// ============================================================================
// STRATEGY B — binary search on the sorted Id column, then linear fallback
// ============================================================================
function searchByIdFirst(items, query, limit) {
  const id = normalizeId_(query);
  if (id !== '') {
    // Items are sorted by Id in INSERTION mode; find by binary search.
    let lo = 0, hi = items.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const midId = normalizeId_(items[mid].id);
      if (midId === id) return [items[mid]];
      if (midId < id) lo = mid + 1;
      else hi = mid - 1;
    }
  }
  return searchItems_(items, query, limit);
}

// ============================================================================
// STRATEGY C — prefix index over compact text
// ============================================================================
function buildPrefixIndex(items, prefixLen) {
  const n = prefixLen || 3;
  const index = new Map();
  for (let i = 0; i < items.length; i++) {
    const compact = compactSearchText_(items[i].spesification);
    const key = compact.substring(0, n);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(i);
  }
  return index;
}

function searchPrefixIndex(items, index, query, limit, prefixLen) {
  const n = prefixLen || 3;
  const compact = compactSearchText_(query);

  // Exact Id first — the index does not help there, but it is O(1) anyway.
  const id = normalizeId_(query);
  if (id !== '') {
    for (let i = 0; i < items.length; i++) {
      if (normalizeId_(items[i].id) === id) return [items[i]];
    }
  }

  if (compact.length < n) {
    return searchItems_(items, query, limit);
  }

  const key = compact.substring(0, n);
  const bucket = index.get(key) || [];

  // Score only the candidates in the bucket.
  const q = prepareQuery_(query);
  const budget = { used: 0 };
  const scored = [];
  for (let b = 0; b < bucket.length; b++) {
    const item = items[bucket[b]];
    const score = scoreItem_(item, q, budget);
    if (score > 0) scored.push({ item, score, order: bucket[b] });
  }
  scored.sort((a, b) => (b.score - a.score) || (a.order - b.order));

  // A prefix bucket can miss matches that do not start with that prefix, so
  // fall back to a full scan when the bucket is thin. This is the robustness
  // cost of indexing: you must decide when the index is not enough.
  if (scored.length < Math.min(limit, 3)) {
    return searchItems_(items, query, limit);
  }

  return scored.slice(0, limit).map(r => r.item);
}

// ============================================================================
// STRATEGY D — inverted token index
// ============================================================================
function buildTokenIndex(items) {
  const index = new Map();
  for (let i = 0; i < items.length; i++) {
    const hay = [
      compactSearchText_(items[i].spesification),
      compactSearchText_(items[i].kodeMaterial),
      compactSearchText_(items[i].lokasi)
    ].join('|');
    const words = hay.match(/[a-z]+|\d+/g) || [];
    const seen = new Set();
    for (const w of words) {
      if (w.length < 2 || seen.has(w)) continue;
      seen.add(w);
      if (!index.has(w)) index.set(w, []);
      index.get(w).push(i);
    }
  }
  return index;
}

function searchTokenIndex(items, index, query, limit) {
  const id = normalizeId_(query);
  if (id !== '') {
    for (let i = 0; i < items.length; i++) {
      if (normalizeId_(items[i].id) === id) return [items[i]];
    }
  }

  const words = (compactSearchText_(query).match(/[a-z]+|\d+/g) || [])
    .filter(w => w.length >= 2);
  if (words.length === 0) return searchItems_(items, query, limit);

  // Intersect posting lists (rarest word first would be optimal; kept simple).
  let candidates = null;
  for (const w of words) {
    const postings = index.get(w);
    if (!postings) {
      // A word with no postings means no token-index candidate; fall back so
      // fuzzy matches are not lost.
      return searchItems_(items, query, limit);
    }
    if (candidates === null) {
      candidates = new Set(postings);
    } else {
      const next = new Set();
      for (const p of postings) if (candidates.has(p)) next.add(p);
      candidates = next;
    }
    if (candidates.size === 0) return searchItems_(items, query, limit);
  }

  const q = prepareQuery_(query);
  const budget = { used: 0 };
  const scored = [];
  for (const idx of candidates) {
    const score = scoreItem_(items[idx], q, budget);
    if (score > 0) scored.push({ item: items[idx], score, order: idx });
  }
  scored.sort((a, b) => (b.score - a.score) || (a.order - b.order));
  return scored.slice(0, limit).map(r => r.item);
}

// ============================================================================
// BENCH
// ============================================================================
const QUERIES = [
  'wago',
  'bearing 6204',
  'bearing6204',
  'bearng 6204',
  'kabel nyy',
  '00042',
  'relay abb',
  'abb relay',
  'mcb',
  'stop kontak'
];

function timeIt(fn, iterations) {
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < iterations; i++) fn();
  const t1 = process.hrtime.bigint();
  return Number(t1 - t0) / 1e6 / iterations;
}

function bench(n) {
  const items = makeItems(n);

  const sortedById = items.slice().sort((a, b) => compareIds_(a.id, b.id));
  const prefixIndex = buildPrefixIndex(items, 3);
  const tokenIndex = buildTokenIndex(items);

  const tBuildPrefix = timeIt(() => buildPrefixIndex(items, 3), 5);
  const tBuildToken = timeIt(() => buildTokenIndex(items), 5);

  console.log('');
  console.log('━'.repeat(96));
  console.log('ITEMS: ' + n + '   (prefix index build: ' + tBuildPrefix.toFixed(2) +
              'ms, token index build: ' + tBuildToken.toFixed(2) + 'ms)');
  console.log('━'.repeat(96));
  console.log(
    pad('QUERY', 16) + pad('A linear', 12) + pad('B id-first', 12) +
    pad('C prefix', 12) + pad('D token', 12) + 'WINNER'
  );
  console.log('-'.repeat(96));

  const totals = { A: 0, B: 0, C: 0, D: 0 };

  for (const q of QUERIES) {
    const iters = n > 2000 ? 200 : 500;

    const tA = timeIt(() => searchLinear(items, q, 40), iters);
    const tB = timeIt(() => searchByIdFirst(sortedById, q, 40), iters);
    const tC = timeIt(() => searchPrefixIndex(items, prefixIndex, q, 40, 3), iters);
    const tD = timeIt(() => searchTokenIndex(items, tokenIndex, q, 40), iters);

    totals.A += tA; totals.B += tB; totals.C += tC; totals.D += tD;

    const times = { A: tA, B: tB, C: tC, D: tD };
    const winner = Object.keys(times).reduce((a, b) => times[a] <= times[b] ? a : b);

    console.log(
      pad('"' + q + '"', 16) +
      pad(tA.toFixed(3) + 'ms', 12) +
      pad(tB.toFixed(3) + 'ms', 12) +
      pad(tC.toFixed(3) + 'ms', 12) +
      pad(tD.toFixed(3) + 'ms', 12) +
      winner
    );
  }

  console.log('-'.repeat(96));
  console.log(
    pad('TOTAL', 16) +
    pad(totals.A.toFixed(2) + 'ms', 12) +
    pad(totals.B.toFixed(2) + 'ms', 12) +
    pad(totals.C.toFixed(2) + 'ms', 12) +
    pad(totals.D.toFixed(2) + 'ms', 12)
  );

  // ── Correctness: does each strategy return the same RESULTS? ──────────
  // Compares both the top hit and the full result set, because an index that is
  // fast but returns a different answer is worse than a slow correct scan.
  console.log('');
  console.log('CORRECTNESS vs linear scan (top hit / result count):');
  let topMismatches = 0;
  let setMismatches = 0;
  for (const q of QUERIES) {
    const base = searchLinear(items, q, 40);
    const baseIds = base.map(i => i.id);
    const baseTop = baseIds[0] || '';

    const variants = {
      B: searchByIdFirst(sortedById, q, 40).map(i => i.id),
      C: searchPrefixIndex(items, prefixIndex, q, 40, 3).map(i => i.id),
      D: searchTokenIndex(items, tokenIndex, q, 40).map(i => i.id)
    };

    const marks = [];
    for (const key of ['B', 'C', 'D']) {
      const ids = variants[key];
      const topSame = (ids[0] || '') === baseTop;
      const setSame = ids.join(',') === baseIds.join(',');
      if (!topSame) topMismatches++;
      if (!setSame) setMismatches++;
      marks.push(key + ':' + (topSame ? 'top-ok' : 'TOP-DIFF') +
                 '/' + (setSame ? 'set-ok' : 'set-diff'));
    }

    console.log('  ' + pad('"' + q + '"', 16) + marks.join('   '));
  }
  console.log('  → top-hit mismatches: ' + topMismatches +
              ', result-set mismatches: ' + setMismatches);
}

function pad(s, n) {
  s = String(s);
  while (s.length < n) s += ' ';
  return s;
}

console.log('');
console.log('SEARCH STRATEGY BENCHMARK');
console.log('Same scoring function in every strategy, so only the lookup differs.');

[50, 500, 5000].forEach(bench);

console.log('');
console.log('━'.repeat(96));
console.log('NOTES');
console.log('  A linear    — current implementation (prepare query once, score all)');
console.log('  B id-first  — binary search on the sorted Id column, else linear');
console.log('  C prefix    — Map(compact prefix → item indices), falls back when thin');
console.log('  D token     — Map(token → postings), intersects posting lists');
console.log('');
console.log('  Strategy B only helps EXACT ID queries. Name searches are unaffected');
console.log('  because the sheet is sorted by name, not by name-prefix.');
console.log('  Strategies C and D need a cache keyed on sheet contents; every edit');
console.log('  invalidates it, and rebuilding costs more than a scan at small n.');
