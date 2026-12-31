/**
 * ============================================================================
 * TESTS.gs — Callable self-tests.
 * ============================================================================
 *
 * Two tiers:
 *   PURE tests   — no spreadsheet access. Run anywhere, including the editor.
 *   LIVE tests   — touch the real sheet and clean up after themselves.
 *
 * Run everything:      opnameRunTests()
 * Run only the pure:   opnameRunPureTests()
 *
 * Live tests write into a scratch area at the BOTTOM of the sheet and delete it
 * afterwards, so they never disturb real data. They are still skipped
 * automatically if the sheet is not reachable.
 */

// ============================================================================
// HARNESS
// ============================================================================

/**
 * Tiny assertion collector.
 *
 * @constructor
 */
function TestRun_() {
  this.passed = 0;
  this.failed = 0;
  this.failures = [];
  this.log = [];
}

/**
 * Records a boolean assertion.
 *
 * @param {string} name
 * @param {boolean} condition
 * @param {string=} detail
 */
TestRun_.prototype.assert = function (name, condition, detail) {
  if (condition) {
    this.passed++;
    this.log.push('  ✅ ' + name);
  } else {
    this.failed++;
    this.failures.push(name + (detail ? ' — ' + detail : ''));
    this.log.push('  ❌ ' + name + (detail ? ' — ' + detail : ''));
  }
};

/**
 * Records an equality assertion.
 *
 * @param {string} name
 * @param {*} actual
 * @param {*} expected
 */
TestRun_.prototype.assertEqual = function (name, actual, expected) {
  var a = JSON.stringify(actual);
  var b = JSON.stringify(expected);
  this.assert(name, a === b, 'diharapkan ' + b + ', didapat ' + a);
};

/**
 * Runs a named test body, catching exceptions as failures.
 *
 * @param {string} name
 * @param {Function} body receives the TestRun_
 */
TestRun_.prototype.run = function (name, body) {
  this.log.push('▶ ' + name);
  try {
    body(this);
  } catch (err) {
    this.failed++;
    this.failures.push(name + ' (exception) — ' + err.message);
    this.log.push('  ❌ exception: ' + err.message);
  }
};

/**
 * @return {string} the collected log
 */
TestRun_.prototype.report = function () {
  var header = '═══════════════════════════════════\n' +
    'PASS: ' + this.passed + '   FAIL: ' + this.failed + '\n' +
    '═══════════════════════════════════';
  var body = this.log.join('\n');
  var tail = this.failed === 0
    ? '\n\n🎉 Semua tes lulus.'
    : '\n\nGAGAL:\n' + this.failures.map(function (f) { return '  • ' + f; }).join('\n');
  return header + '\n' + body + tail;
};

// ============================================================================
// ENTRY POINTS
// ============================================================================

/**
 * Menu action: runs every test and reports.
 *
 * @return {Object} result envelope
 */
function opnameRunTests() {
  return guarded_('opnameRunTests', function () {
    var run = new TestRun_();

    runPureTests_(run);

    var liveAvailable = true;
    try {
      getMainSheet_();
    } catch (err) {
      liveAvailable = false;
      run.log.push('▶ LIVE tests');
      run.log.push('  ⏭ dilewati — sheet tidak dapat diakses dari konteks ini');
    }

    if (liveAvailable) {
      runLiveTests_(run);
      runLiveManualTypingTests_(run);
    }

    var text = run.report();
    alertUser_(run.failed === 0 ? 'Tes Lulus ✅' : 'Tes Gagal ❌', text);

    return okResult_({
      passed: run.passed,
      failed: run.failed,
      failures: run.failures,
      report: text
    });
  });
}

/**
 * Runs only the pure tests (safe anywhere, no side effects).
 *
 * @return {Object} result envelope
 */
function opnameRunPureTests() {
  return guarded_('opnameRunPureTests', function () {
    var run = new TestRun_();
    runPureTests_(run);
    var text = run.report();
    alertUser_(run.failed === 0 ? 'Tes Lulus ✅' : 'Tes Gagal ❌', text);
    return okResult_({ passed: run.passed, failed: run.failed, report: text });
  });
}

// ============================================================================
// PURE TESTS
// ============================================================================

/**
 * Tests that never touch the spreadsheet.
 *
 * @param {TestRun_} run
 */
function runPureTests_(run) {
  // ── Quantity parsing ───────────────────────────────────────────────────
  run.run('parseQuantityInput', function (t) {
    var plus = parseQuantityInput('+3');
    t.assert('"+3" -> ADD 3', plus.ok && plus.mode === 'ADD' && plus.value === 3);

    var minus = parseQuantityInput('-2');
    t.assert('"-2" -> REMOVE 2', minus.ok && minus.mode === 'REMOVE' && minus.value === 2);

    var bare = parseQuantityInput('50');
    t.assert('"50" -> SET 50', bare.ok && bare.mode === 'SET' && bare.value === 50);

    var spaced = parseQuantityInput('+ 3');
    t.assert('"+ 3" (spasi) -> ADD 3', spaced.ok && spaced.mode === 'ADD' && spaced.value === 3);

    var setWord = parseQuantityInput('set 50');
    t.assert('"set 50" -> SET 50', setWord.ok && setWord.mode === 'SET' && setWord.value === 50);

    var decimal = parseQuantityInput('2,5');
    t.assert('"2,5" -> SET 2.5', decimal.ok && decimal.value === 2.5);

    t.assert('"abc" ditolak', parseQuantityInput('abc').ok === false);
    t.assert('"" ditolak', parseQuantityInput('').ok === false);
    t.assert('"+0" ditolak', parseQuantityInput('+0').ok === false);
    t.assert('"-0" ditolak', parseQuantityInput('-0').ok === false);
    t.assert('"3+2" ditolak', parseQuantityInput('3+2').ok === false);
    t.assert('"1e5" ditolak', parseQuantityInput('1e5').ok === false);
  });

  // ── Movement application + clamping ────────────────────────────────────
  run.run('applyMovement_', function (t) {
    var add = applyMovement_(10, { mode: 'ADD', value: 3 });
    t.assertEqual('10 +3 = 13', add.newQty, 13);
    t.assertEqual('delta 3', add.delta, 3);
    t.assert('tidak clamp', add.clamped === false);

    var remove = applyMovement_(10, { mode: 'REMOVE', value: 2 });
    t.assertEqual('10 -2 = 8', remove.newQty, 8);
    t.assertEqual('delta -2', remove.delta, -2);

    var clamp = applyMovement_(2, { mode: 'REMOVE', value: 5 });
    t.assertEqual('2 -5 clamp ke 0', clamp.newQty, 0);
    t.assert('clamp dilaporkan', clamp.clamped === true);
    t.assertEqual('delta -2 (bukan -5)', clamp.delta, -2);

    var setAbs = applyMovement_(10, { mode: 'SET', value: 50 });
    t.assertEqual('set 50', setAbs.newQty, 50);
    t.assertEqual('delta +40', setAbs.delta, 40);

    var zeroToZero = applyMovement_(0, { mode: 'REMOVE', value: 5 });
    t.assertEqual('0 -5 = 0', zeroToZero.newQty, 0);
    t.assert('0 -5 clamp', zeroToZero.clamped === true);

    var fromEmpty = applyMovement_(null, { mode: 'ADD', value: 4 });
    t.assertEqual('null +4 = 4', fromEmpty.newQty, 4);
  });

  // ── Change label ───────────────────────────────────────────────────────
  run.run('formatChangeLabel_', function (t) {
    t.assertEqual('ADD', formatChangeLabel_('ADD', 3, 3), 'Add +3');
    t.assertEqual('REMOVE', formatChangeLabel_('REMOVE', 2, -2), 'Remove -2');
    t.assertEqual('SET', formatChangeLabel_('SET', 50, 40), 'Change set 50');
    t.assertEqual('REMOVE ter-clamp', formatChangeLabel_('REMOVE', 5, -2), 'Remove -2');
  });

  // ── Status ─────────────────────────────────────────────────────────────
  run.run('statusFromQty_ / resolveStatus_', function (t) {
    t.assertEqual('qty 0 -> empty', statusFromQty_(0), STATUS_EMPTY);
    t.assertEqual('qty 1 -> low', statusFromQty_(1), STATUS_LOW);
    t.assertEqual('qty 9 -> low', statusFromQty_(9), STATUS_LOW);
    t.assertEqual('qty 10 -> good', statusFromQty_(10), STATUS_GOOD);
    t.assertEqual('qty 999 -> good', statusFromQty_(999), STATUS_GOOD);
    t.assertEqual('qty negatif -> empty', statusFromQty_(-5), STATUS_EMPTY);
    t.assertEqual('qty null -> empty', statusFromQty_(null), STATUS_EMPTY);

    t.assertEqual('bad dipertahankan', resolveStatus_(100, STATUS_BAD), STATUS_BAD);
    t.assertEqual('bad dipertahankan saat 0', resolveStatus_(0, STATUS_BAD), STATUS_BAD);
    t.assertEqual('low dihitung ulang', resolveStatus_(50, STATUS_LOW), STATUS_GOOD);
  });

  // ── Sanitising ─────────────────────────────────────────────────────────
  run.run('sanitizeCell_', function (t) {
    t.assertEqual('formula =1+1', sanitizeCell_('=1+1'), "'=1+1");
    t.assertEqual('plus', sanitizeCell_('+x'), "'+x");
    t.assertEqual('minus', sanitizeCell_('-x'), "'-x");
    t.assertEqual('at', sanitizeCell_('@x'), "'@x");
    t.assertEqual('teks biasa utuh', sanitizeCell_('Relay ABB'), 'Relay ABB');
    t.assertEqual('angka utuh', sanitizeCell_(42), 42);
    t.assertEqual('null -> kosong', sanitizeCell_(null), '');
    t.assertEqual('tanda kutip di tengah aman', sanitizeCell_("Kabel don't touch"), "Kabel don't touch");

    // Regression: the "-" placeholder must NOT be quoted. It is the identity
    // value for 63 of 64 real items; quoting it produced "'-" on the sheet,
    // which made every such item unfindable after a re-read.
    t.assertEqual('placeholder "-" tidak dikutip', sanitizeCell_(KODE_MATERIAL_BLANK), KODE_MATERIAL_BLANK);

    // Regression: signed numbers are data, not formulas.
    t.assertEqual('"-5" tidak dikutip', sanitizeCell_('-5'), '-5');
    t.assertEqual('"2.5" tidak dikutip', sanitizeCell_('2.5'), '2.5');
  });

  run.run('desanitizeCell_', function (t) {
    t.assertEqual('kutip formula dihapus', desanitizeCell_("'=1+1"), '=1+1');
    t.assertEqual('kutip minus dihapus', desanitizeCell_("'-x"), '-x');
    t.assertEqual('teks biasa utuh', desanitizeCell_('Relay ABB'), 'Relay ABB');
    t.assertEqual('placeholder utuh', desanitizeCell_('-'), '-');
    t.assertEqual('kutip legit dipertahankan', desanitizeCell_("'hello"), "'hello");
    t.assertEqual('kosong', desanitizeCell_(''), '');
  });

  // ── Item id (the primary key) ──────────────────────────────────────────
  run.run('normalizeId_', function (t) {
    t.assertEqual('angka -> 5 digit', normalizeId_(42), '00042');
    t.assertEqual('teks -> 5 digit', normalizeId_('42'), '00042');
    t.assertEqual('sudah 5 digit', normalizeId_('00042'), '00042');
    t.assertEqual('spasi dipangkas', normalizeId_('  00042  '), '00042');
    t.assertEqual('nol', normalizeId_(0), '00000');
    t.assertEqual('99999', normalizeId_(99999), '99999');
    t.assertEqual('batas atas teks', normalizeId_('99999'), '99999');

    t.assertEqual('kosong -> kosong', normalizeId_(''), '');
    t.assertEqual('null -> kosong', normalizeId_(null), '');
    t.assertEqual('undefined -> kosong', normalizeId_(undefined), '');
    t.assertEqual('huruf ditolak', normalizeId_('abc'), '');
    t.assertEqual('campuran ditolak', normalizeId_('12a'), '');
    t.assertEqual('negatif ditolak', normalizeId_('-5'), '');
    t.assertEqual('desimal ditolak', normalizeId_('1.5'), '');
    t.assertEqual('di atas batas ditolak', normalizeId_(100000), '');
    t.assertEqual('di atas batas teks ditolak', normalizeId_('100000'), '');
    t.assertEqual('apostrof formula dibuang', normalizeId_("'00042"), '00042');
    t.assertEqual('kutip ganda ditolak', normalizeId_('"42"'), '');
  });

  run.run('padId_ / isValidId_ / formatIdForDisplay_', function (t) {
    t.assertEqual('pad 0', padId_(0), '00000');
    t.assertEqual('pad 7', padId_(7), '00007');
    t.assertEqual('pad 123', padId_(123), '00123');
    t.assertEqual('pad 99999', padId_(99999), '99999');

    t.assert('42 valid', isValidId_(42) === true);
    t.assert('"00042" valid', isValidId_('00042') === true);
    t.assert('"abc" tidak valid', isValidId_('abc') === false);
    t.assert('kosong tidak valid', isValidId_('') === false);

    t.assertEqual('display 42', formatIdForDisplay_(42), '00042');
    t.assertEqual('display kosong', formatIdForDisplay_(''), '-');
  });

  run.run('buildItemKey_ (kunci = Id)', function (t) {
    // The key IS the normalised id now. Name/shelf are no longer part of identity.
    t.assertEqual('key dari angka', buildItemKey_(42), '00042');
    t.assertEqual('key dari teks', buildItemKey_('00042'), '00042');
    t.assertEqual('key kosong', buildItemKey_(''), '');

    // Two items with identical names but different ids are DIFFERENT items.
    t.assert('id berbeda -> key berbeda',
      buildItemKey_(1) !== buildItemKey_(2));
    // The same id always yields the same key, whatever form it arrives in.
    t.assertEqual('bentuk berbeda, key sama',
      buildItemKey_('7'), buildItemKey_(7));
  });

  run.run('compareIds_', function (t) {
    t.assert('1 sebelum 2', compareIds_('00001', '00002') < 0);
    t.assert('10 sebelum 9 (numerik)', compareIds_('00010', '00009') > 0);
    t.assertEqual('sama', compareIds_('00042', '42'), 0);
    t.assert('tanpa id di akhir', compareIds_('', '00001') > 0);
    t.assert('tanpa id di akhir (kebalikan)', compareIds_('00001', '') < 0);
    t.assertEqual('dua-duanya kosong', compareIds_('', ''), 0);
  });

  run.run('sortItems_ memakai Id sebagai tie-break', function (t) {
    var items = [
      { id: '00003', spesification: 'Same', lokasi: 'R1' },
      { id: '00001', spesification: 'Same', lokasi: 'R1' },
      { id: '00002', spesification: 'Same', lokasi: 'R1' }
    ];

    var sorted = sortItems_(items, SORT_MODE_SPEC);
    t.assertEqual('tie-break Id naik',
      [sorted[0].id, sorted[1].id, sorted[2].id], ['00001', '00002', '00003']);

    var byInsertion = sortItems_(items, SORT_MODE_INSERTION);
    t.assertEqual('INSERTION = urutan Id',
      [byInsertion[0].id, byInsertion[1].id, byInsertion[2].id], ['00001', '00002', '00003']);

    t.assertEqual('input tidak dimutasi', items[0].id, '00003');
  });

  run.run('findDuplicateIds_', function (t) {
    t.assertEqual('tidak ada duplikat',
      findDuplicateIds_([
        { id: '00001', rowIndex: 6 },
        { id: '00002', rowIndex: 7 }
      ]), []);

    var dups = findDuplicateIds_([
      { id: '00001', rowIndex: 6 },
      { id: '00001', rowIndex: 9 },
      { id: '00002', rowIndex: 7 }
    ]);
    t.assertEqual('satu duplikat', dups.length, 1);
    t.assertEqual('id duplikat benar', dups[0].id, '00001');
    t.assertEqual('baris duplikat', dups[0].rows, [6, 9]);

    // Rows without an id are not duplicates of each other.
    t.assertEqual('tanpa id bukan duplikat',
      findDuplicateIds_([
        { id: '', rowIndex: 6 },
        { id: '', rowIndex: 7 }
      ]), []);
  });

  run.run('allocateId_ / backfillMissingIds_', function (t) {
    var originalCounter = getDocProp_(PROP_ID_COUNTER, '');
    var originalScriptCounter = getScriptProp_(PROP_ID_COUNTER, '');

    try {
      // Reset the counter so the test is deterministic.
      writeIdCounter_(-1);

      var first = allocateId_([]);
      t.assertEqual('id pertama 00000', first, '00000');

      var second = allocateId_([]);
      t.assertEqual('id kedua 00001', second, '00001');

      // The counter must never go backwards even if the sheet is emptied.
      var third = allocateId_([]);
      t.assertEqual('id ketiga 00002', third, '00002');

      // Seeding from existing rows: a sheet that already has ids must not
      // collide with them.
      writeIdCounter_(-1);
      var seeded = allocateId_([{ id: '00050' }, { id: '00010' }]);
      t.assertEqual('counter mengikuti id tertinggi', seeded, '00051');

      // Batch allocation is consecutive.
      writeIdCounter_(-1);
      var batch = allocateIdBatch_([], 3);
      t.assertEqual('batch 3 id', batch, ['00000', '00001', '00002']);

      // Backfill assigns only to rows that lack an id.
      writeIdCounter_(-1);
      var items = [
        { id: '00007', key: '' },
        { id: '', key: '' },
        { id: '', key: '' }
      ];
      var report = backfillMissingIds_(items);
      t.assertEqual('dua id diisi', report.assigned, 2);
      t.assertEqual('id lama tidak diubah', items[0].id, '00007');
      t.assert('baris kosong dapat id', items[1].id !== '');
      t.assert('baris kosong kedua dapat id', items[2].id !== '');
      t.assert('id backfill unik', items[1].id !== items[2].id);
      t.assert('id backfill di atas yang lama', Number(items[1].id) > 7);
    } finally {
      setScriptProp_(PROP_ID_COUNTER, originalScriptCounter);
      setDocProp_(PROP_ID_COUNTER, originalCounter);
    }
  });

  // ── Text helpers ───────────────────────────────────────────────────────
  run.run('collapseWhitespace_', function (t) {
    t.assertEqual('spasi ganda', collapseWhitespace_('a   b'), 'a b');
    t.assertEqual('nbsp', collapseWhitespace_('a\u00A0b'), 'a b');
    t.assertEqual('tab/newline', collapseWhitespace_('a\t\nb'), 'a b');
    t.assertEqual('trim', collapseWhitespace_('  a  '), 'a');
    t.assertEqual('null', collapseWhitespace_(null), '');
  });

  run.run('normalizeKodeMaterial_ / normalizeUom_', function (t) {
    t.assertEqual('kode kosong -> -', normalizeKodeMaterial_(''), KODE_MATERIAL_BLANK);
    t.assertEqual('kode spasi -> -', normalizeKodeMaterial_('   '), KODE_MATERIAL_BLANK);
    t.assertEqual('kode dipertahankan', normalizeKodeMaterial_('19000200295'), '19000200295');
    t.assertEqual('uom kosong -> default', normalizeUom_(''), DEFAULT_UOM);
    t.assertEqual('uom dipertahankan', normalizeUom_('Pack'), 'Pack');
  });

  // ── Sorting ────────────────────────────────────────────────────────────
  run.run('sortItems_ / compareText_', function (t) {
    t.assert('"Item 2" sebelum "Item 10"',
      compareText_('Item 2', 'Item 10') < 0);
    t.assert('A sebelum B', compareText_('Alpha', 'Beta') < 0);
    t.assert('case-insensitive', compareText_('alpha', 'Alpha') === 0);
    t.assert('kosong lebih dulu', compareText_('', 'Alpha') < 0);

    var items = [
      { spesification: 'Zebra', lokasi: 'R1', kodeMaterial: '-' },
      { spesification: 'alpha', lokasi: 'R2', kodeMaterial: '-' },
      { spesification: 'Beta', lokasi: 'R1', kodeMaterial: '-' }
    ];

    var sorted = sortItems_(items, SORT_MODE_SPEC);
    t.assertEqual('SPEC: alpha dulu', sorted[0].spesification, 'alpha');
    t.assertEqual('SPEC: Beta kedua', sorted[1].spesification, 'Beta');
    t.assertEqual('SPEC: Zebra terakhir', sorted[2].spesification, 'Zebra');

    var original = sortItems_(items, SORT_MODE_INSERTION);
    t.assertEqual('INSERTION mempertahankan urutan', original[0].spesification, 'Zebra');

    t.assertEqual('input tidak dimutasi', items[0].spesification, 'Zebra');
  });

  run.run('renumberItems_', function (t) {
    var items = [{ spesification: 'a' }, { spesification: 'b' }, { spesification: 'c' }];
    renumberItems_(items);
    t.assertEqual('No 1', items[0].no, '1');
    t.assertEqual('No 2', items[1].no, '2');
    t.assertEqual('No 3', items[2].no, '3');
  });

  // ── Search scoring ─────────────────────────────────────────────────────
  run.run('searchItems_', function (t) {
    var items = [
      { no: '1', id: '00001', spesification: 'Wago 769-413', lokasi: 'RE02.1', kodeMaterial: '-', description: '' },
      { no: '2', id: '00002', spesification: 'Relay ABB CR-M230', lokasi: 'RE02.1', kodeMaterial: '-', description: '' },
      { no: '3', id: '00003', spesification: 'JST J24 DFS-40V-KE', lokasi: 'RE03.1', kodeMaterial: '19000200295', description: '' }
    ];

    t.assertEqual('cari "wago"', searchItems_(items, 'wago').length, 1);
    t.assertEqual('cari "WAGO" case-insensitive', searchItems_(items, 'WAGO').length, 1);
    t.assertEqual('cari "relay"', searchItems_(items, 'relay')[0].no, '2');
    t.assertEqual('cari kode material', searchItems_(items, '19000200295')[0].no, '3');
    t.assertEqual('cari lokasi', searchItems_(items, 'RE03.1')[0].no, '3');
    t.assertEqual('cari nomor item', searchItems_(items, '2')[0].no, '2');
    t.assertEqual('tidak ada hasil', searchItems_(items, 'zzzzz').length, 0);
    t.assertEqual('multi token', searchItems_(items, 'relay abb').length, 1);
    t.assertEqual('query kosong -> semua', searchItems_(items, '').length, 3);
  });

  run.run('search: exact Id is exclusive', function (t) {
    var items = [
      { no: '1', id: '00004', spesification: 'Wago 769-413', lokasi: 'R1', kodeMaterial: '-', description: '' },
      { no: '2', id: '00042', spesification: 'Relay ABB', lokasi: 'R2', kodeMaterial: '-', description: '' }
    ];

    // "00042" must return exactly one row, even though "00004" is one edit away.
    var byId = searchItems_(items, '00042');
    t.assertEqual('id: exactly one result', byId.length, 1);
    t.assertEqual('id: correct row', byId[0].id, '00042');

    // Unpadded form resolves to the same item.
    t.assertEqual('id: unpadded resolves', searchItems_(items, '42')[0].id, '00042');
    t.assertEqual('id: leading zeros optional', searchItems_(items, '0000042')[0].id, '00042');
  });

  run.run('search: compact (punctuation-blind)', function (t) {
    var items = [
      { no: '1', id: '00001', spesification: 'Bearing 6204 ZZ', lokasi: 'R1', kodeMaterial: '-', description: '' },
      { no: '2', id: '00002', spesification: 'JST J24 DFS-40V-KE', lokasi: 'R2', kodeMaterial: '-', description: '' }
    ];

    // No spaces or hyphens in the query.
    t.assertEqual('compact: "bearing6204"',
      searchItems_(items, 'bearing6204')[0].spesification, 'Bearing 6204 ZZ');
    t.assertEqual('compact: "jstj24"',
      searchItems_(items, 'jstj24')[0].spesification, 'JST J24 DFS-40V-KE');
    t.assertEqual('compact: hyphenated query',
      searchItems_(items, 'JST-J24-DFS') [0].spesification, 'JST J24 DFS-40V-KE');
  });

  run.run('search: fuzzy (typo tolerance)', function (t) {
    var items = [
      { no: '1', id: '00001', spesification: 'Wago 769-413', lokasi: 'R1', kodeMaterial: '-', description: '' },
      { no: '2', id: '00002', spesification: 'Relay ABB CR-M230', lokasi: 'R2', kodeMaterial: '-', description: '' },
      { no: '3', id: '00003', spesification: 'Bearing 6204 ZZ', lokasi: 'R3', kodeMaterial: '-', description: '' }
    ];

    // Deleted middle letter — Dice alone cannot do this; edit distance can.
    t.assertEqual('fuzzy: "wgo" -> Wago',
      searchItems_(items, 'wgo')[0].spesification, 'Wago 769-413');
    // Substituted letter.
    t.assertEqual('fuzzy: "relai" -> Relay',
      searchItems_(items, 'relai')[0].spesification, 'Relay ABB CR-M230');
    // Typo inside a multi-word query.
    t.assertEqual('fuzzy: "rely abb" -> Relay',
      searchItems_(items, 'rely abb')[0].spesification, 'Relay ABB CR-M230');
    t.assertEqual('fuzzy: "brng 6204" -> Bearing',
      searchItems_(items, 'brng 6204')[0].spesification, 'Bearing 6204 ZZ');
    // A doubled letter.
    t.assertEqual('fuzzy: "bearingg" -> Bearing',
      searchItems_(items, 'bearingg')[0].spesification, 'Bearing 6204 ZZ');

    // Fuzzy must not turn unrelated text into a match.
    t.assertEqual('fuzzy: "xyz123" no match', searchItems_(items, 'xyz123').length, 0);
    t.assertEqual('fuzzy: "zzzzz" no match', searchItems_(items, 'zzzzz').length, 0);
  });

  run.run('search: exact beats fuzzy', function (t) {
    var items = [
      { no: '1', id: '00001', spesification: 'Wago 769-413', lokasi: 'R1', kodeMaterial: '-', description: '' },
      { no: '2', id: '00002', spesification: 'Wagi 500', lokasi: 'R2', kodeMaterial: '-', description: '' }
    ];

    // "wago" matches item 1 exactly and item 2 fuzzily; exact must rank first.
    var results = searchItems_(items, 'wago');
    t.assert('exact match ranks above fuzzy',
      results.length >= 1 && results[0].spesification === 'Wago 769-413',
      'first = ' + (results[0] ? results[0].spesification : 'none'));
  });

  run.run('compactSearchText_ / stripZeroPad_ / buildCompactTokens_', function (t) {
    t.assertEqual('compact: strips punctuation', compactSearchText_('JST J24 DFS-40V-KE'), 'jstj24dfs40vke');
    t.assertEqual('compact: lowercase', compactSearchText_('WAGO 769-413'), 'wago769413');
    t.assertEqual('compact: empty', compactSearchText_(''), '');
    t.assertEqual('compact: null', compactSearchText_(null), '');

    t.assertEqual('zeropad: 001 -> 1', stripZeroPad_('001'), '1');
    t.assertEqual('zeropad: mtr000123 -> mtr123', stripZeroPad_('mtr000123'), 'mtr123');
    t.assertEqual('zeropad: 100 stays', stripZeroPad_('100'), '100');

    t.assertEqual('compact tokens split at letter/digit', buildCompactTokens_('bearing6204'), ['bearing', '6204']);
    t.assertEqual('compact tokens single word', buildCompactTokens_('bearing'), []);
  });

  run.run('diceCoefficient_ / boundedLevenshtein_', function (t) {
    t.assertEqual('dice: identical', diceCoefficient_('wago', 'wago'), 1);
    t.assertEqual('dice: empty', diceCoefficient_('', 'wago'), 0);
    t.assert('dice: prefix is high', diceCoefficient_('wag', 'wago') >= 0.6);
    t.assert('dice: unrelated is low', diceCoefficient_('wago', 'xyzzy') < 0.3);

    t.assertEqual('lev: identical', boundedLevenshtein_('wago', 'wago', 2), 0);
    t.assertEqual('lev: one deletion', boundedLevenshtein_('wgo', 'wago', 2), 1);
    t.assertEqual('lev: one substitution', boundedLevenshtein_('relai', 'relay', 2), 1);
    t.assertEqual('lev: over budget returns sentinel', boundedLevenshtein_('abc', 'xyzzy', 1), 2);
    t.assertEqual('lev: empty vs word', boundedLevenshtein_('', 'abc', 5), 3);
  });

  // ── JSON safety ────────────────────────────────────────────────────────
  run.run('safeJsonForScript_', function (t) {
    var dangerous = safeJsonForScript_({ text: '</script><script>alert(1)</script>' });
    t.assert('"</" di-escape', dangerous.indexOf('</script>') === -1);
    t.assert('masih JSON valid', (function () {
      try { JSON.parse(dangerous); return true; } catch (e) { return false; }
    })());
    t.assertEqual('null', safeJsonForScript_(null), 'null');
    t.assertEqual('undefined -> null', safeJsonForScript_(undefined), 'null');
  });

  // ── Result envelope ────────────────────────────────────────────────────
  run.run('makeResult_ / guarded_', function (t) {
    var ok = okResult_({ a: 1 });
    t.assert('okResult success', ok.success === true && ok.error === null);

    var bad = failResult_('CODE', 'pesan');
    t.assert('failResult gagal', bad.success === false);
    t.assertEqual('kode error', bad.error.code, 'CODE');

    var guardedOk = guarded_('test', function () { return okResult_(1); });
    t.assert('guarded_ meneruskan sukses', guardedOk.success === true);

    var guardedErr = guarded_('test', function () { throw new Error('boom'); });
    t.assert('guarded_ menangkap error', guardedErr.success === false);
    t.assert('pesan error terbawa', guardedErr.error.message.indexOf('boom') !== -1);
  });

  // ── Txn id ─────────────────────────────────────────────────────────────
  run.run('resolveTxnId_', function (t) {
    t.assertEqual('id valid dipertahankan', resolveTxnId_('abc12345'), 'abc12345');
    t.assert('id kosong -> dibuat', resolveTxnId_('').indexOf('auto-') === 0);
    t.assert('id terlalu pendek -> dibuat', resolveTxnId_('abc').indexOf('auto-') === 0);
    t.assert('id berbahaya -> dibuat', resolveTxnId_('a b c<script>').indexOf('auto-') === 0);
  });

  // ── Column letters ─────────────────────────────────────────────────────
  run.run('columnLetter_', function (t) {
    t.assertEqual('kolom 1', columnLetter_(1), 'A');
    t.assertEqual('kolom 11', columnLetter_(11), 'K');
    t.assertEqual('kolom 26', columnLetter_(26), 'Z');
    t.assertEqual('kolom 27', columnLetter_(27), 'AA');
  });

  // ── Manual typing helpers ──────────────────────────────────────────────
  run.run('isRowBlank_ / isRowComplete_', function (t) {
    var blankRow = new Array(TOTAL_COLS).fill('');
    t.assert('baris kosong -> blank', isRowBlank_(blankRow) === true);
    t.assert('baris kosong -> tidak lengkap', isRowComplete_(blankRow) === false);

    // A row carrying only script metadata (No/Status/Update) is still blank.
    var metaOnly = new Array(TOTAL_COLS).fill('');
    metaOnly[COL_MAIN.NO - 1] = 5;
    metaOnly[COL_MAIN.STATUS - 1] = 'empty';
    metaOnly[COL_MAIN.LATEST_UPDATE - 1] = '2026-01-01 00:00:00';
    t.assert('hanya metadata -> blank', isRowBlank_(metaOnly) === true);

    // Lokasi only: not blank, but not complete.
    var lokasiOnly = new Array(TOTAL_COLS).fill('');
    lokasiOnly[COL_MAIN.LOKASI - 1] = 'RE02.1';
    t.assert('hanya lokasi -> tidak blank', isRowBlank_(lokasiOnly) === false);
    t.assert('hanya lokasi -> tidak lengkap', isRowComplete_(lokasiOnly) === false);

    // Full row.
    var full = new Array(TOTAL_COLS).fill('');
    full[COL_MAIN.LOKASI - 1] = 'RE02.1';
    full[COL_MAIN.SPESIFICATION - 1] = 'Relay ABB';
    full[COL_MAIN.QTY - 1] = 5;
    t.assert('baris lengkap -> tidak blank', isRowBlank_(full) === false);
    t.assert('baris lengkap -> lengkap', isRowComplete_(full) === true);

    // Name without location is incomplete: you cannot find it on the floor.
    var noLokasi = new Array(TOTAL_COLS).fill('');
    noLokasi[COL_MAIN.SPESIFICATION - 1] = 'Relay ABB';
    t.assert('tanpa lokasi -> tidak lengkap', isRowComplete_(noLokasi) === false);
  });

  run.run('manual edit toggles', function (t) {
    var original = isManualEditEnabled_();
    var originalLog = shouldLogManualQty_();

    try {
      opnameSetManualEdit(false);
      t.assert('manual edit bisa dimatikan', isManualEditEnabled_() === false);

      opnameSetManualEdit(true);
      t.assert('manual edit bisa dinyalakan', isManualEditEnabled_() === true);

      opnameSetLogManualQty(false);
      t.assert('log qty manual bisa dimatikan', shouldLogManualQty_() === false);

      opnameSetLogManualQty(true);
      t.assert('log qty manual bisa dinyalakan', shouldLogManualQty_() === true);
    } finally {
      opnameSetManualEdit(original);
      opnameSetLogManualQty(originalLog);
    }
  });

  run.run('pending edit marker', function (t) {
    var original = getDocProp_(PROP_PENDING_ROW, '');

    try {
      t.assert('awalnya tidak ada pending', readPendingEdit_() === null);

      markPendingEdit_(DATA_START_ROW + 2);
      var pending = readPendingEdit_();
      t.assert('pending tercatat', pending !== null);
      t.assertEqual('baris pending benar', pending && pending.row, DATA_START_ROW + 2);

      t.assert('baru ditandai belum settle', isPendingSettled_(pending) === false);

      // A marker old enough to be settled.
      t.assert('marker lama dianggap settle',
        isPendingSettled_({ row: DATA_START_ROW, at: Date.now() - (MANUAL_SETTLE_MS + 1000) }) === true);

      clearPendingEdit_();
      t.assert('pending bisa dihapus', readPendingEdit_() === null);

      // Rows above the data area are rejected.
      markPendingEdit_(1);
      t.assert('baris di atas data ditolak', readPendingEdit_() === null);
    } finally {
      setDocProp_(PROP_PENDING_ROW, original);
    }
  });

  run.run('pending creations (row-keyed)', function (t) {
    var original = getDocProp_(PROP_PENDING_KEYS, '');

    try {
      clearAllPendingCreations_();
      t.assertEqual('awalnya kosong', readPendingCreations_(), []);

      markPendingCreationRow_(DATA_START_ROW);
      markPendingCreationRow_(DATA_START_ROW + 1);
      t.assert('baris pertama pending', isPendingCreationRow_(DATA_START_ROW) === true);
      t.assert('baris kedua pending', isPendingCreationRow_(DATA_START_ROW + 1) === true);
      t.assert('baris lain tidak pending', isPendingCreationRow_(DATA_START_ROW + 2) === false);

      // Duplicate marking must not double-store.
      markPendingCreationRow_(DATA_START_ROW);
      t.assertEqual('penandaan ganda tidak menduplikasi', readPendingCreations_().length, 2);

      // Rows above the data area are refused.
      markPendingCreationRow_(1);
      markPendingCreationRow_(HEADER_ROW);
      t.assertEqual('baris di atas data ditolak', readPendingCreations_().length, 2);

      clearPendingCreationRows_([DATA_START_ROW]);
      t.assert('satu baris dibersihkan', isPendingCreationRow_(DATA_START_ROW) === false);
      t.assert('baris lain tetap', isPendingCreationRow_(DATA_START_ROW + 1) === true);

      clearAllPendingCreations_();
      t.assertEqual('semua dibersihkan', readPendingCreations_(), []);
    } finally {
      setDocProp_(PROP_PENDING_KEYS, original);
    }
  });

  run.run('isRowCommitted_', function (t) {
    var original = getDocProp_(PROP_PENDING_KEYS, '');

    try {
      clearAllPendingCreations_();

      var full = new Array(TOTAL_COLS).fill('');
      full[COL_MAIN.LOKASI - 1] = 'RE02.1';
      full[COL_MAIN.SPESIFICATION - 1] = 'Relay ABB';
      full[COL_MAIN.NO - 1] = 1;
      full[COL_MAIN.LATEST_UPDATE - 1] = '2026-12-04 13:00:00';

      // Complete + stamped + not pending -> committed.
      t.assert('lengkap + bertanda + tidak pending -> committed',
        isRowCommitted_(DATA_START_ROW, full) === true);

      // Complete + stamped + marked pending -> NOT committed (still being typed).
      markPendingCreationRow_(DATA_START_ROW);
      t.assert('lengkap + bertanda + pending -> belum committed',
        isRowCommitted_(DATA_START_ROW, full) === false);

      clearAllPendingCreations_();

      // Incomplete row is never committed, even when not pending.
      var incomplete = new Array(TOTAL_COLS).fill('');
      incomplete[COL_MAIN.LOKASI - 1] = 'RE02.1';
      t.assert('tidak lengkap -> belum committed',
        isRowCommitted_(DATA_START_ROW, incomplete) === false);

      // Complete but NEVER STAMPED: a row typed partially and completed later.
      // It must be treated as new so it gets No, Latest Update and a creation log.
      var unstamped = new Array(TOTAL_COLS).fill('');
      unstamped[COL_MAIN.LOKASI - 1] = 'RE02.1';
      unstamped[COL_MAIN.SPESIFICATION - 1] = 'ABB';
      t.assert('lengkap tapi belum bertanda -> belum committed (perlu dicap)',
        isRowCommitted_(DATA_START_ROW, unstamped) === false);

      // Complete + stamped but No missing -> still needs stamping.
      var noMissing = new Array(TOTAL_COLS).fill('');
      noMissing[COL_MAIN.LOKASI - 1] = 'RE02.1';
      noMissing[COL_MAIN.SPESIFICATION - 1] = 'ABB';
      noMissing[COL_MAIN.LATEST_UPDATE - 1] = '2026-12-04 13:00:00';
      t.assert('lengkap + bertanda tapi tanpa No -> belum committed',
        isRowCommitted_(DATA_START_ROW, noMissing) === false);

      t.assert('null -> belum committed', isRowCommitted_(DATA_START_ROW, null) === false);
    } finally {
      setDocProp_(PROP_PENDING_KEYS, original);
    }
  });

  run.run('dummy marker', function (t) {
    // The marker is what makes dummy rows removable without risking real data,
    // so its extraction must be strict.
    t.assertEqual('marker diekstrak', extractDummyMarker_('[DUMMY-A1B2] stok awal'), 'DUMMY-A1B2');
    t.assertEqual('marker tanpa catatan', extractDummyMarker_('[DUMMY-ABCD]'), 'DUMMY-ABCD');
    t.assertEqual('tanpa marker -> kosong', extractDummyMarker_('stok awal gudang'), '');
    t.assertEqual('teks mirip tapi bukan marker', extractDummyMarker_('DUMMY-ABCD tanpa kurung'), '');
    t.assertEqual('kurung tanpa DUMMY', extractDummyMarker_('[ABC123]'), '');
    t.assertEqual('null -> kosong', extractDummyMarker_(null), '');
    t.assertEqual('kosong -> kosong', extractDummyMarker_(''), '');

    t.assert('isDummyItem_ true untuk dummy',
      isDummyItem_({ description: '[DUMMY-X1Y2] apa saja' }) === true);
    t.assert('isDummyItem_ false untuk item asli',
      isDummyItem_({ description: 'barang asli' }) === false);
    t.assert('isDummyItem_ false untuk null', isDummyItem_(null) === false);

    var built = buildDummyDescription_('DUMMY-TEST', 'catatan');
    t.assertEqual('deskripsi berisi marker', built, '[DUMMY-TEST] catatan');
    t.assertEqual('deskripsi tanpa catatan', buildDummyDescription_('DUMMY-TEST', ''), '[DUMMY-TEST]');
    t.assertEqual('round-trip marker', extractDummyMarker_(built), 'DUMMY-TEST');
  });

  run.run('DUMMY_CATALOGUE integritas', function (t) {
    t.assert('katalog tidak kosong', DUMMY_CATALOGUE.length > 0);

    var seen = {};
    var duplicates = 0;
    var badShape = 0;
    var badQty = 0;

    for (var i = 0; i < DUMMY_CATALOGUE.length; i++) {
      var row = DUMMY_CATALOGUE[i];
      if (!Array.isArray(row) || row.length !== 5) { badShape++; continue; }

      // The catalogue is deduped on the human triple, not on Id (it has none).
      var key = catalogueTripleKey_(row[0], row[1], row[2]);
      if (seen[key]) duplicates++;
      seen[key] = true;

      if (toNumber_(row[3]) === null || toNumber_(row[3]) < 0) badQty++;
      if (collapseWhitespace_(row[0]) === '') badShape++;
      if (collapseWhitespace_(row[2]) === '') badShape++;
    }

    t.assertEqual('tidak ada identitas duplikat', duplicates, 0);
    t.assertEqual('semua baris berbentuk benar', badShape, 0);
    t.assertEqual('semua qty valid', badQty, 0);
    t.assert('katalog cukup besar', DUMMY_CATALOGUE.length >= 20,
      'hanya ' + DUMMY_CATALOGUE.length);
  });

  run.run('By tidak pernah diisi otomatis', function (t) {
    // Attribution is the operator's job. The script must never invent it.
    var row = new Array(TOTAL_COLS).fill('');
    row[COL_MAIN.LOKASI - 1] = 'RE02.1';
    row[COL_MAIN.SPESIFICATION - 1] = 'Relay ABB';
    row[COL_MAIN.QTY - 1] = 5;

    // There is no helper that could derive an operator name any more.
    t.assert('tidak ada helper currentOperator_',
      typeof this.currentOperator_ === 'undefined');

    // isRowCommitted_ must not depend on By.
    var stamped = row.slice();
    stamped[COL_MAIN.NO - 1] = 1;
    stamped[COL_MAIN.LATEST_UPDATE - 1] = '2026-12-04 13:00:00';
    t.assert('baris bertanda tanpa By tetap committed',
      isRowCommitted_(DATA_START_ROW, stamped) === true);
  });
}

// ============================================================================
// LIVE TESTS
// ============================================================================
//
// SAFETY CONTRACT — read before changing anything here.
//
// These tests run against the REAL spreadsheet. Some operations they exercise
// (opnameSortMain, tidyMainSheet_, the dummy generator) legitimately rewrite the
// entire data block. That means a test run can touch rows the operator did not
// create — which is exactly what happened once: a live run rewrote a real row and
// stamped it with the test's own "Test Runner" name.
//
// The fix is not "be more careful with the marker". It is to take a COMPLETE
// SNAPSHOT of both sheets before any live test runs, and restore it verbatim
// afterwards, regardless of what the tests did or whether they threw.
//
// Consequence to accept knowingly: the Log rows a live run appends are also
// rolled back. That is the correct trade — a test must leave no trace in the
// audit trail it was testing.

/**
 * Captures both sheets' full data blocks.
 *
 * @return {Object} snapshot
 */
function snapshotSheets_() {
  return {
    mainRows: readDataBlock_(getMainSheet_()),
    logRows: readDataBlock_(getLogSheet_()),
    takenAt: nowStamp_()
  };
}

/**
 * Restores a snapshot taken by snapshotSheets_().
 *
 * Writes the exact cell values back, then clears anything beyond the restored
 * extent so a longer test run cannot leave trailing rows behind.
 *
 * @param {Object} snapshot
 * @return {{restoredMain: number, restoredLog: number}}
 */
function restoreSheets_(snapshot) {
  if (!snapshot) return { restoredMain: 0, restoredLog: 0 };

  return withLock_(function () {
    var main = getMainSheet_();
    var log = getLogSheet_();

    var mainRows = snapshot.mainRows || [];
    var logRows = snapshot.logRows || [];

    // ── Main ──────────────────────────────────────────────────────────
    if (mainRows.length > 0) {
      ensureGridHasRows_(main, DATA_START_ROW + mainRows.length - 1);
      main.getRange(DATA_START_ROW, 1, mainRows.length, TOTAL_COLS).setValues(mainRows);
    }
    clearTrailingItemRows_(mainRows.length, main);

    // ── Log ───────────────────────────────────────────────────────────
    if (logRows.length > 0) {
      ensureGridHasRows_(log, DATA_START_ROW + logRows.length - 1);
      log.getRange(DATA_START_ROW, 1, logRows.length, TOTAL_COLS).setValues(logRows);
    }
    var logLastContent = findLastContentRow_(log);
    var logFirstStale = DATA_START_ROW + logRows.length;
    if (logLastContent >= logFirstStale) {
      log.getRange(logFirstStale, 1, logLastContent - logFirstStale + 1, TOTAL_COLS).clearContent();
    }

    clearPendingEdit_();
    clearAllPendingCreations_();

    return { restoredMain: mainRows.length, restoredLog: logRows.length };
  });
}

/**
 * Tests that touch the real sheet.
 *
 * Every live test runs inside a snapshot/restore envelope, so the spreadsheet is
 * left exactly as it was found even if a test throws or a whole-sheet rewrite
 * happens underneath it.
 *
 * @param {TestRun_} run
 */
function runLiveTests_(run) {
  var marker = '__TEST__' + randomToken_(4);
  var snapshot = null;
  var snapshotOk = false;

  run.run('LIVE: snapshot', function (t) {
    try {
      snapshot = snapshotSheets_();
      snapshotOk = true;
      t.assert('snapshot diambil', snapshot !== null);
      t.assert('snapshot main terbaca', Array.isArray(snapshot.mainRows));
      t.assert('snapshot log terbaca', Array.isArray(snapshot.logRows));
    } catch (err) {
      t.assert('snapshot diambil', false, err.message);
    }
  });

  if (!snapshotOk) {
    run.log.push('  ⏭ LIVE tests dilewati — snapshot gagal, sheet tidak aman untuk diuji');
    return;
  }

  try {
    runLiveItemLifecycle_(run, marker);
    runLiveManualTypingTests_(run);
  } finally {
    run.run('LIVE: restore', function (t) {
      try {
        var restored = restoreSheets_(snapshot);
        t.assert('sheet dipulihkan', restored !== null);
        t.assertEqual('jumlah baris main dipulihkan', restored.restoredMain, snapshot.mainRows.length);
        t.assertEqual('jumlah baris log dipulihkan', restored.restoredLog, snapshot.logRows.length);

        var nowMain = readDataBlock_(getMainSheet_()).length;
        var nowLog = readDataBlock_(getLogSheet_()).length;
        t.assertEqual('main sama seperti sebelum tes', nowMain, snapshot.mainRows.length);
        t.assertEqual('log sama seperti sebelum tes', nowLog, snapshot.logRows.length);
      } catch (err) {
        t.assert('sheet dipulihkan', false, err.message);
      }
    });
  }
}

/**
 * The item-lifecycle live test.
 *
 * @param {TestRun_} run
 * @param {string} marker
 */
function runLiveItemLifecycle_(run, marker) {
  run.run('LIVE: siklus hidup item', function (t) {
    var created = false;

    try {
      var mainSheet = getMainSheet_();
      var itemsBefore = readAllItems_(mainSheet).length;
      var logBefore = readAllLogEntries_().length;

      // ── Create ────────────────────────────────────────────────────────
      var create = addItemCore_({
        spesification: marker + ' Widget',
        lokasi: 'ZZ-TEST',
        kodeMaterial: '',
        uom: 'Pcs',
        qty: 5,
        description: 'item uji otomatis',
        by: 'Test Runner',
        txnId: 'test-create-' + marker
      });

      t.assert('item dibuat', create.success === true,
        create.error ? create.error.message : '');
      if (!create.success) return;
      created = true;

      var itemsAfter = readAllItems_(mainSheet).length;
      t.assertEqual('jumlah item +1', itemsAfter, itemsBefore + 1);

      var logAfterCreate = readAllLogEntries_().length;
      t.assertEqual('log +1 setelah create', logAfterCreate, logBefore + 1);

      var item = create.data.item;
      t.assertEqual('qty awal 5', item.qty, 5);
      t.assertEqual('status low (5 < 10)', item.status, STATUS_LOW);
      t.assertEqual('kode kosong -> -', item.kodeMaterial, KODE_MATERIAL_BLANK);

      // ── Duplicate rejected ────────────────────────────────────────────
      var dup = addItemCore_({
        spesification: marker + ' Widget',
        lokasi: 'ZZ-TEST',
        kodeMaterial: '',
        uom: 'Pcs',
        qty: 1,
        by: 'Test Runner',
        txnId: 'test-dup-' + marker
      });
      t.assert('duplikat ditolak', dup.success === false);
      t.assertEqual('kode DUPLICATE_ITEM', dup.error && dup.error.code, 'DUPLICATE_ITEM');

      // ── Add stock ─────────────────────────────────────────────────────
      var add = applyMovementToItem_({
        key: item.key, qty: '+3', by: 'Test Runner',
        txnId: 'test-add-' + marker
      });
      t.assert('+3 berhasil', add.success === true,
        add.error ? add.error.message : '');
      if (add.success) {
        t.assertEqual('qty 8', add.data.afterQty, 8);
        t.assertEqual('label Add +3', add.data.changeLabel, 'Add +3');
        t.assertEqual('status masih low', add.data.item.status, STATUS_LOW);
      }

      // ── Set absolute ──────────────────────────────────────────────────
      var set = applyMovementToItem_({
        key: item.key, qty: '25', by: 'Test Runner',
        txnId: 'test-set-' + marker
      });
      t.assert('set 25 berhasil', set.success === true);
      if (set.success) {
        t.assertEqual('qty 25', set.data.afterQty, 25);
        t.assertEqual('label Change set 25', set.data.changeLabel, 'Change set 25');
        t.assertEqual('status good', set.data.item.status, STATUS_GOOD);
      }

      // ── Remove with clamp ─────────────────────────────────────────────
      var over = applyMovementToItem_({
        key: item.key, qty: '-999', by: 'Test Runner',
        txnId: 'test-over-' + marker
      });
      t.assert('remove berlebih berhasil tapi clamp', over.success === true);
      if (over.success) {
        t.assertEqual('qty clamp ke 0', over.data.afterQty, 0);
        t.assert('clamped true', over.data.clamped === true);
        t.assertEqual('status empty', over.data.item.status, STATUS_EMPTY);
        t.assert('ada peringatan', !!over.data.warning);
      }

      // ── Row survives at qty 0 ─────────────────────────────────────────
      var stillThere = findItemByKey_(readAllItems_(mainSheet), item.key);
      t.assert('item tetap ada walau qty 0', stillThere !== null);

      // ── Idempotency ───────────────────────────────────────────────────
      var replay = applyMovementToItem_({
        key: item.key, qty: '+1', by: 'Test Runner',
        txnId: 'test-over-' + marker
      });
      t.assert('replay ditolak', replay.success === false);
      t.assertEqual('kode DUPLICATE_TXN', replay.error && replay.error.code, 'DUPLICATE_TXN');

      // ── Bad flag ──────────────────────────────────────────────────────
      var bad = opnameSetBadFlag({ key: item.key, by: 'Test Runner', bad: true });
      t.assert('tandai bad', bad.success === true);
      if (bad.success) t.assertEqual('status bad', bad.data.item.status, STATUS_BAD);

      var stillBad = applyMovementToItem_({
        key: item.key, qty: '+10', by: 'Test Runner',
        txnId: 'test-keepbad-' + marker
      });
      t.assert('bad bertahan setelah +10', stillBad.success === true);
      if (stillBad.success) {
        t.assertEqual('status tetap bad', stillBad.data.item.status, STATUS_BAD);
        t.assertEqual('qty 10', stillBad.data.afterQty, 10);
      }

      var clear = opnameSetBadFlag({ key: item.key, by: 'Test Runner', bad: false });
      t.assert('hapus bad', clear.success === true);
      if (clear.success) {
        t.assertEqual('status good lagi', clear.data.item.status, STATUS_GOOD);
      }

      // ── Log integrity ─────────────────────────────────────────────────
      var allLog = readAllLogEntries_();
      var mine = allLog.filter(function (e) {
        return String(e.spesification).indexOf(marker) === 0;
      });
      t.assert('log mencatat setiap mutasi', mine.length >= 5,
        'didapat ' + mine.length + ' baris');

      var ordinalOk = true;
      for (var i = 0; i < mine.length; i++) {
        if (toNumber_(mine[i].no) === null) ordinalOk = false;
      }
      t.assert('semua baris log punya No', ordinalOk);

      var hasAdd = mine.some(function (e) { return e.change.indexOf('Add') === 0; });
      var hasRemove = mine.some(function (e) { return e.change.indexOf('Remove') === 0; });
      var hasChange = mine.some(function (e) { return e.change.indexOf('Change') === 0; });
      t.assert('log punya Add', hasAdd);
      t.assert('log punya Remove', hasRemove);
      t.assert('log punya Change', hasChange);

      // ── Sort leaves the log untouched ────────────────────────────────
      var logSnapshot = JSON.stringify(readAllLogEntries_());
      var sort = opnameSortMain();
      t.assert('sort berhasil', sort.success === true);
      t.assertEqual('log tidak berubah setelah sort',
        JSON.stringify(readAllLogEntries_()), logSnapshot);

      // ── No renumbering on No after sort ──────────────────────────────
      var afterSort = readAllItems_(mainSheet);
      var sequential = true;
      for (var s = 0; s < afterSort.length; s++) {
        if (toNumber_(afterSort[s].no) !== s + 1) { sequential = false; break; }
      }
      t.assert('No berurutan 1..N setelah sort', sequential);

    } finally {
      if (created) {
        var removed = removeTestItems_(marker);
        t.assert('item uji dibersihkan', removed >= 1, 'dihapus ' + removed);
      }
    }
  });
}

/**
 * Deletes every Main row whose Spesification starts with the marker.
 * Leaves the Log alone — history is never rewritten.
 *
 * @param {string} marker
 * @return {number} rows removed
 */
function removeTestItems_(marker) {
  try {
    return withLock_(function () {
      var mainSheet = getMainSheet_();
      var items = readAllItems_(mainSheet);
      var kept = items.filter(function (item) {
        return String(item.spesification).indexOf(marker) !== 0;
      });

      var removed = items.length - kept.length;
      if (removed === 0) return 0;

      var ordered = renumberItems_(sortItems_(kept));
      writeAllItems_(ordered, mainSheet);
      clearTrailingItemRows_(ordered.length, mainSheet);
      return removed;
    });
  } catch (err) {
    console.log('removeTestItems_ note: ' + err.message);
    return 0;
  }
}

// ============================================================================
// LIVE — MANUAL TYPING
// ============================================================================

/**
 * Simulates an operator typing a row directly into the sheet.
 *
 * Writes into the first free row below the real data, fires the same code path
 * onEdit uses, asserts the outcome, then removes what it created. This is the
 * only way to prove the onEdit path works in the real runtime.
 *
 * @param {TestRun_} run
 */
function runLiveManualTypingTests_(run) {
  run.run('LIVE: ketik manual di sheet', function (t) {
    var marker = '__TYPE__' + randomToken_(4);
    var sheet = getMainSheet_();
    var created = false;

    try {
      // Find a free row well below existing data.
      var startRow = Math.max(findLastContentRow_(sheet) + 2, DATA_START_ROW);
      ensureGridHasRows_(sheet, startRow + 5);

      var logBefore = readAllLogEntries_().length;

      // ── Type the row, cell by cell, exactly like a human ──────────────
      var cells = [
        { col: COL_MAIN.LOKASI, value: 'ZZ-TYPE' },
        { col: COL_MAIN.SPESIFICATION, value: marker + ' Typed Item' },
        { col: COL_MAIN.QTY, value: 4 },
        { col: COL_MAIN.UOM, value: 'Pcs' }
      ];

      for (var i = 0; i < cells.length; i++) {
        sheet.getRange(startRow, cells[i].col).setValue(cells[i].value);
        onEdit({ range: sheet.getRange(startRow, cells[i].col, 1, 1) });
      }
      created = true;

      // Status must already be correct without waiting for the tidy pass.
      t.assertEqual('status langsung terisi',
        collapseWhitespace_(sheet.getRange(startRow, COL_MAIN.STATUS).getValue()), STATUS_LOW);

      // No and Latest Update must be filled in IMMEDIATELY, as the operator types.
      var liveNo = sheet.getRange(startRow, COL_MAIN.NO).getValue();
      t.assert('No langsung terisi', toNumber_(liveNo) !== null && toNumber_(liveNo) >= 1,
        'didapat: ' + liveNo);

      var liveStamp = collapseWhitespace_(sheet.getRange(startRow, COL_MAIN.LATEST_UPDATE).getValue());
      t.assert('Latest Update langsung terisi', liveStamp.length > 0, 'kosong');
      t.assert('Latest Update berformat tanggal',
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(liveStamp), 'didapat: ' + liveStamp);

      t.assert('pending marker tercatat', readPendingEdit_() !== null);
      t.assert('baris terdaftar sebagai pending creation',
        isPendingCreationRow_(startRow) === true);

      // ── Tidy up ───────────────────────────────────────────────────────
      var summary = tidyMainSheet_();
      t.assert('tidy mengembalikan ringkasan', summary !== null);

      var items = readAllItems_(sheet);
      var typed = items.filter(function (item) {
        return item.spesification.indexOf(marker) === 0;
      });

      t.assertEqual('item hasil ketik tercatat', typed.length, 1);
      if (typed.length === 1) {
        t.assertEqual('qty benar', typed[0].qty, 4);
        t.assertEqual('lokasi benar', typed[0].lokasi, 'ZZ-TYPE');
        t.assertEqual('status low', typed[0].status, STATUS_LOW);
        t.assert('Latest Update terisi', typed[0].latestUpdate.length > 0);
        t.assert('By terisi', typed[0].by.length > 0);
        t.assert('No terisi', String(typed[0].no).length > 0);
      }

      // Exactly one Log row for one typed item.
      var logAfter = readAllLogEntries_();
      var mine = logAfter.filter(function (entry) {
        return String(entry.spesification).indexOf(marker) === 0;
      });
      t.assertEqual('tepat satu baris log', mine.length, 1);
      if (mine.length === 1) {
        t.assert('log menyebut item baru', mine[0].change.indexOf('item baru') !== -1);
        t.assertEqual('log mencatat qty 4', mine[0].qty, 4);
      }
      t.assert('log bertambah tepat satu', logAfter.length - logBefore === 1,
        'bertambah ' + (logAfter.length - logBefore));

      // ── Pending marker must be cleared ────────────────────────────────
      t.assert('pending marker dibersihkan', readPendingEdit_() === null);

      // ── Editing the qty afterwards logs a manual change ───────────────
      if (typed.length === 1) {
        var row = typed[0].rowIndex;
        sheet.getRange(row, COL_MAIN.QTY).setValue(20);
        onEdit({ range: sheet.getRange(row, COL_MAIN.QTY, 1, 1) });

        var afterQty = readAllLogEntries_();
        var qtyEntries = afterQty.filter(function (entry) {
          return String(entry.spesification).indexOf(marker) === 0 &&
            String(entry.change).indexOf('(manual)') !== -1;
        });
        t.assert('perubahan qty manual tercatat', qtyEntries.length >= 1);

        if (qtyEntries.length >= 1) {
          var last = qtyEntries[qtyEntries.length - 1];
          t.assertEqual('qty manual 20', last.qty, 20);
          t.assertEqual('status jadi good', last.status, STATUS_GOOD);
        }
      }

      // ── Banner and headers untouched ──────────────────────────────────
      t.assert('banner utuh',
        collapseWhitespace_(sheet.getRange('A1').getValue()).length > 0);
      t.assert('header baris 5 utuh',
        collapseWhitespace_(sheet.getRange(HEADER_ROW, COL_MAIN.SPESIFICATION).getValue()) === 'Spesification');

    } finally {
      if (created) {
        // Remove the typed row and any leftovers from this test.
        try {
          withLock_(function () {
            var all = readAllItems_(getMainSheet_());
            var keep = all.filter(function (item) {
              return item.spesification.indexOf(marker) !== 0;
            });
            if (keep.length !== all.length) {
              var ordered = renumberItems_(sortItems_(keep));
              writeAllItems_(ordered, getMainSheet_());
              clearTrailingItemRows_(ordered.length, getMainSheet_());
            }
          });
          // Clear any incomplete remnant row left at startRow.
          var remnant = readRowValues_(getMainSheet_(), startRow);
          if (remnant && !isRowBlank_(remnant)) {
            getMainSheet_().getRange(startRow, 1, 1, TOTAL_COLS).clearContent();
          }
          clearPendingEdit_();
          t.assert('baris uji dibersihkan', true);
        } catch (cleanupErr) {
          t.assert('baris uji dibersihkan', false, cleanupErr.message);
        }
      }
    }
  });
}
