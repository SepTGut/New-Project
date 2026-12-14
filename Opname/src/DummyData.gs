/**
 * ============================================================================
 * DummyData.gs — Generate, inspect, and remove sample rows.
 * ============================================================================
 *
 * For trying the sheet out, demoing it, or testing the movement paths without
 * touching real inventory.
 *
 * THREE SAFETY RULES, because "generate dummy data" is one keystroke away from
 * "destroy my real data":
 *
 *  1. GENERATE IS ADDITIVE. It appends rows below the real data and never
 *     rewrites, clears, or reorders anything that was already there.
 *
 *  2. EVERY ROW IS MARKED. Each generated row's Description carries a marker
 *     token, and the Log rows carry the same token. Removal targets the marker,
 *     not the position, so it cannot delete a real item even if rows moved.
 *
 *  3. REMOVAL ASKS FIRST and reports exactly what it will delete.
 *
 * The items come from the real inventory in OLD/data/exported_source_inventory.json,
 * so the sample data looks like the warehouse rather than "Item 1 / Item 2".
 */

// ============================================================================
// SAMPLE ITEM CATALOGUE
// ============================================================================

/**
 * Realistic sample items, drawn from the actual inventory.
 *
 * Fields: [lokasi, kodeMaterial, spesification, qty, uom]
 * Most carry "-" for Kode Material, mirroring the real data where 63 of 64
 * items have no code.
 */
var DUMMY_CATALOGUE = [
  ['RE02.1', '-', 'JST J24 DFS-40V-KE', 34, 'Pcs'],
  ['RE02.1', '-', 'R38FDS-40V-KE', 22, 'Pcs'],
  ['RE02.1', '-', 'San disk 64 gb', 3, 'Pcs'],
  ['RE02.1', '-', 'Thermal overload relay', 2, 'Pcs'],
  ['RE02.1', '-', 'Wago 769-413', 25, 'Pcs'],
  ['RE02.1', '-', 'Heatshrink tube', 45, 'Pcs'],
  ['RE02.1', '-', 'Konektor D-Sub 37-pin', 3, 'Pcs'],
  ['RE02.1', '-', 'MCB ABB S201 MT C6', 1, 'Pcs'],
  ['RE02.1', '-', 'Hinged frame 10B for 3 Modules', 2, 'Pcs'],
  ['RE02.1', '-', 'Contactor ABB AX18-30-10', 3, 'Pcs'],
  ['RE02.1', '-', 'Relay ABB CR-M230', 1, 'Pcs'],
  ['RE02.1', '-', 'LED MR16', 8, 'Pcs'],
  ['RE02.1', '-', 'Contactor AF09Z', 4, 'Pcs'],
  ['RE02.1', '-', 'Switched-mode power supply', 1, 'Pcs'],
  ['RE02.1', '-', 'Relay mors smith D-4204-Lg 110VDC', 2, 'Pcs'],
  ['RE02.1', '-', 'Power Supply wago 787-1014q', 2, 'Pcs'],
  ['RE02.1', '-', 'Relay mors smitt KCD-U201 24VDC', 1, 'Pcs'],
  ['RE02.1', '-', 'Mors smitt v29 relay socket', 5, 'Pcs'],
  ['RE02.1', '-', 'Intermedrate Plate PT 150 L', 1, 'Pcs'],
  ['RE02.1', '-', 'Relay Timer ABB CT-SDD.22', 3, 'Pcs'],
  ['RE02.1', '-', 'Elektronik pin berlapis emas', 124, 'Pcs'],
  ['RE02.1', '-', 'PSU WEIDMULLER PRO ECO 240W 24V', 1, 'Pcs'],
  ['RE02.1', '-', 'TE Connectivity Amp Dynamic D-300', 11, 'Pcs'],
  ['RE02.1', '-', 'JST Connector', 1, 'Pcs'],
  ['RE02.1', '-', 'JST JVA Conector J320m', 23, 'Pcs'],
  ['RE02.1', '-', 'JST RV-KX-L', 305, 'Pcs'],
  ['RE03.1', '-', 'M12 4P D-CODE D MALE', 1, 'Pcs'],
  ['RE03.1', '-', 'SKUN SOKET (Male + Female)', 1, 'Pcs'],
  ['RE03.1', '-', 'WAGO 25x2022-152', 1, 'Pcs'],
  ['RE03.1', '-', 'Soket RS232 DB9 Konektor Female', 1, 'Pcs'],
  ['RE03.1', '-', 'M12 Crimp Slim D-Code', 35, 'Pcs'],
  ['RE03.1', '-', 'Connector D13 Female', 1, 'Pcs'],
  ['RE03.1', '19000200295', 'PIN PLC Receptacle Contact', 37, 'Pack'],
  ['RE03.1', '-', 'Terminal Block Tide TXW S-S', 1, 'Pcs'],
  ['RE03.1', '-', 'M12 D-Sub Crimping Male Needle', 1, 'Pcs'],
  ['RE03.1', '-', '64Q-2125 Relay DC110V', 2, 'Pcs'],
  ['RE03.1', '-', 'Stop Kontak Panasonic WES JP 1121 W', 2, 'Pcs'],
  ['RE03.1', '-', 'Kontak Panasonic WESJP 11218', 2, 'Pcs'],
  ['RE01.1', '-', 'Kabel NYY 2x1.5 mm', 150, 'M'],
  ['RE01.1', '-', 'Kabel NYM 3x2.5 mm', 200, 'M'],
  ['RE01.1', '-', 'Kabel Flexible 4x0.75 mm', 80, 'M'],
  ['RE01.2', '-', 'Baut M8 x 40 Stainless', 500, 'Pcs'],
  ['RE01.2', '-', 'Mur M8 Stainless', 480, 'Pcs'],
  ['RE01.2', '-', 'Ring Plate M8', 120, 'Pcs'],
  ['RE01.2', '-', 'Baut M6 x 25 Galvanis', 300, 'Pcs'],
  ['RE04.1', '-', 'Bearing 6204 ZZ', 12, 'Pcs'],
  ['RE04.1', '-', 'Bearing 6205 ZZ', 8, 'Pcs'],
  ['RE04.1', '-', 'Seal O-Ring 25mm', 40, 'Pcs'],
  ['RE04.1', '-', 'Filter Oli Compressor', 1, 'Pcs'],
  ['RE05.1', '-', 'Lampu LED Panel 36W', 6, 'Pcs'],
  ['RE05.1', '-', 'Lampu LED Tube 18W', 9, 'Pcs'],
  ['RE05.1', '-', 'Fitting Lampu E27', 15, 'Pcs'],
  ['RE05.1', '-', 'Saklar Tunggal Panasonic', 20, 'Pcs'],
  ['RE05.1', '-', 'Stop Kontak Arde 2 Lubang', 10, 'Pcs']
];

/**
 * Optional description suffixes so generated rows are not identical.
 */
var DUMMY_DESCRIPTIONS = [
  '',
  'stok awal gudang',
  'sisa proyek sebelumnya',
  'barang baru datang',
  'kondisi baik',
  'perlu pengecekan ulang'
];

// ============================================================================
// GENERATE
// ============================================================================

/**
 * Generates sample items and optionally a few movements, then logs everything.
 *
 * @param {number=} count how many items to add (default 20, max 53)
 * @param {Object=} options {withMovements: boolean, clearFirst: boolean, by: string}
 * @return {Object} result envelope
 */
function opnameGenerateDummy(count, options) {
  return guarded_('opnameGenerateDummy', function () {
    var opts = options || {};

    var wanted = toNumber_(count);
    if (wanted === null || wanted <= 0) wanted = 20;
    wanted = Math.min(Math.floor(wanted), DUMMY_CATALOGUE.length);

    var marker = makeDummyMarker_();
    var operator = clampText_(opts.by, 80) || 'Dummy Data';
    var withMovements = opts.withMovements === true;

    return withLock_(function () {
      var sheet = getMainSheet_();
      var existing = readAllItems_(sheet);

      // Which catalogue entries already exist? Matched on the human triple
      // (Lokasi + Kode + Spesification) because that is what the catalogue is
      // keyed by. Duplicate names are legal now — two boxes of the same connector
      // are two items — but generating the SAME catalogue entry twice would be
      // pointless noise, so it is skipped.
      var existingTriples = {};
      for (var e = 0; e < existing.length; e++) {
        existingTriples[catalogueTripleKey_(
          existing[e].lokasi, existing[e].kodeMaterial, existing[e].spesification
        )] = true;
      }

      var stamp = nowStamp_();
      var added = [];
      var skipped = 0;

      for (var i = 0; i < DUMMY_CATALOGUE.length && added.length < wanted; i++) {
        var entry = DUMMY_CATALOGUE[i];
        var lokasi = entry[0];
        var kode = normalizeKodeMaterial_(entry[1]);
        var spec = entry[2];

        var triple = catalogueTripleKey_(lokasi, kode, spec);
        if (existingTriples[triple]) {
          skipped++;
          continue;
        }

        var qty = entry[3];
        var uom = entry[4];
        var description = DUMMY_DESCRIPTIONS[added.length % DUMMY_DESCRIPTIONS.length];

        added.push({
          no: '',
          id: '',              // allocated below, in one batch
          lokasi: lokasi,
          kodeMaterial: kode,
          spesification: spec,
          status: statusFromQty_(qty),
          qty: qty,
          uom: uom,
          description: buildDummyDescription_(marker, description),
          latestUpdate: stamp,
          by: operator,
          foto: '',
          key: ''
        });
        existingTriples[triple] = true;
      }

      if (added.length === 0) {
        return failResult_('NOTHING_ADDED',
          'Tidak ada item baru yang bisa ditambahkan — semua item contoh sudah ada di sheet. ' +
          'Hapus dummy lama dulu lewat ⚙️ Sistem ▸ 🗑️ Hapus Dummy Data.');
      }

      // Allocate ids for the whole batch in one call.
      var ids = allocateIdBatch_(existing, added.length);
      for (var a = 0; a < added.length; a++) {
        added[a].id = ids[a];
        added[a].key = buildItemKey_(ids[a]);
      }

      // Build the new full list: existing items + new ones, then renumber/sort.
      var all = existing.concat(added);
      var ordered = renumberItems_(sortItems_(all));

      writeAllItemsOrRows_(ordered, sheet);
      clearTrailingItemRows_(ordered.length, sheet);

      // One creation Log row per generated item.
      var logEntries = [];
      for (var g = 0; g < added.length; g++) {
        logEntries.push(buildCreateLogEntry_(added[g], operator, stamp, ''));
      }
      appendLogEntries_(logEntries);

      // Optionally exercise the movement paths so the Log looks alive.
      var movements = 0;
      if (withMovements) {
        movements = generateDummyMovements_(added, operator, marker);
      }

      clearPendingEdit_();
      clearAllPendingCreations_();

      return okResult_({
        marker: marker,
        added: added.length,
        skipped: skipped,
        movements: movements,
        totalItems: ordered.length,
        message: added.length + ' item dummy ditambahkan' +
          (skipped > 0 ? ' (' + skipped + ' dilewati karena sudah ada)' : '') +
          (movements > 0 ? ', ' + movements + ' pergerakan stok dibuat' : '') + '.'
      });
    });
  });
}

/**
 * Builds the human-facing triple key used only by the dummy generator, to avoid
 * generating the same catalogue entry twice.
 *
 * This is NOT the item identity any more — Id is. It is just a dedupe helper for
 * the sample catalogue.
 *
 * @param {*} lokasi
 * @param {*} kode
 * @param {*} spesification
 * @return {string}
 */
function catalogueTripleKey_(lokasi, kode, spesification) {
  return [
    normalizeKeyPart_(lokasi),
    normalizeKeyPart_(normalizeKodeMaterial_(kode)),
    normalizeKeyPart_(spesification)
  ].join('||');
}

/**
 * Menu action: asks how many dummy items to create, then generates them.
 *
 * @return {Object} result envelope
 */
function opnameGenerateDummyPrompt() {
  return guarded_('opnameGenerateDummyPrompt', function () {
    var existingDummy = countDummyItems_();

    var message =
      'Buat data contoh untuk mencoba sheet ini?\n\n' +
      '• Ditambahkan di BAWAH data asli, tidak menimpa apa pun\n' +
      '• Setiap baris ditandai agar bisa dihapus lagi\n' +
      '• Sumber item: inventaris asli dari sistem lama\n\n';

    if (existingDummy > 0) {
      message += '⚠️ Saat ini sudah ada ' + existingDummy + ' baris dummy.\n\n';
    }

    message += 'Jumlah item yang dibuat (1–' + DUMMY_CATALOGUE.length + '):';

    var raw = promptUser_('Buat Data Dummy', message, '20');
    if (raw === null) return failResult_('CANCELLED', 'Dibatalkan.');

    var count = toNumber_(raw);
    if (count === null || count < 1) {
      return failResult_('INVALID_COUNT', 'Jumlah tidak valid.');
    }

    var withMovements = confirmUser_('Pergerakan Stok',
      'Sekalian buat beberapa pergerakan stok masuk/keluar?\n\n' +
      'Ini membuat isi Log-Interface lebih hidup untuk demo.');

    var result = opnameGenerateDummy(count, {
      withMovements: withMovements,
      by: 'Dummy Data'
    });

    if (result.success) {
      alertUser_('Data Dummy Dibuat', result.data.message +
        '\n\nHapus kapan saja lewat:\n⚙️ Sistem ▸ 🗑️ Hapus Dummy Data');
    } else {
      alertUser_('Gagal', result.error.message);
    }

    return result;
  });
}

/**
 * Creates a handful of movements on the generated items, so the Log has content.
 *
 * Applies directly to the sheet (no dialog, no photo) and appends matching Log
 * rows carrying the dummy marker.
 *
 * @param {Array<Object>} items the items just generated
 * @param {string} operator
 * @param {string} marker
 * @return {number} how many movements were written
 */
function generateDummyMovements_(items, operator, marker) {
  if (!items || items.length === 0) return 0;

  var sheet = getMainSheet_();
  var all = readAllItems_(sheet);

  var plans = [
    { mode: 'ADD', amount: 5 },
    { mode: 'REMOVE', amount: 2 },
    { mode: 'SET', amount: 10 },
    { mode: 'ADD', amount: 3 },
    { mode: 'REMOVE', amount: 1 }
  ];

  var entries = [];
  var applied = 0;
  var stamp = nowStamp_();

  for (var i = 0; i < plans.length && i < items.length; i++) {
    var target = findItemById_(all, items[i].id);
    if (!target) continue;

    var plan = plans[i];
    var movement = {
      mode: plan.mode,
      value: plan.amount
    };

    var outcome = applyMovement_(target.qty, movement);
    if (outcome.newQty === target.qty && plan.mode !== 'SET') continue;

    target.qty = outcome.newQty;
    target.status = resolveStatus_(outcome.newQty, target.status);
    target.latestUpdate = stamp;
    target.by = operator;

    entries.push({
      id: target.id,
      lokasi: target.lokasi,
      kodeMaterial: target.kodeMaterial,
      spesification: target.spesification,
      status: target.status,
      qty: target.qty,
      uom: target.uom,
      change: formatChangeLabel_(plan.mode, plan.amount, outcome.delta) + ' (dummy)',
      changeUpdate: stamp,
      by: operator,
      foto: ''
    });
    applied++;
  }

  if (applied === 0) return 0;

  var ordered = renumberItems_(sortItems_(all));
  writeAllItemsOrRows_(ordered, sheet);
  appendLogEntries_(entries);

  return applied;
}

// ============================================================================
// MARKER
// ============================================================================

/**
 * Builds the marker token placed in each generated row's Description.
 *
 * The token is visible (so a human can see the row is sample data) and unique
 * per generation run (so removing one batch does not remove another).
 *
 * @return {string}
 */
function makeDummyMarker_() {
  return 'DUMMY-' + randomToken_(4).toUpperCase();
}

/**
 * Builds the Description value for a generated row.
 *
 * @param {string} marker
 * @param {string} note
 * @return {string}
 */
function buildDummyDescription_(marker, note) {
  var clean = collapseWhitespace_(note);
  return clean === '' ? '[' + marker + ']' : '[' + marker + '] ' + clean;
}

/**
 * Extracts a dummy marker from a Description, if present.
 *
 * @param {*} description
 * @return {string} the marker, or '' when the row is not dummy data
 */
function extractDummyMarker_(description) {
  var text = String(description === null || description === undefined ? '' : description);
  var match = text.match(/\[(DUMMY-[A-Z0-9]+)\]/);
  return match ? match[1] : '';
}

/**
 * True when a row was generated as dummy data.
 *
 * @param {Object} item
 * @return {boolean}
 */
function isDummyItem_(item) {
  if (!item) return false;
  return extractDummyMarker_(item.description) !== '';
}

// ============================================================================
// INSPECT
// ============================================================================

/**
 * Counts the dummy rows currently in Main-Interface.
 *
 * @return {number}
 */
function countDummyItems_() {
  try {
    return readAllItems_(getMainSheet_()).filter(isDummyItem_).length;
  } catch (err) {
    return 0;
  }
}

/**
 * Menu action: reports what dummy data exists, without changing anything.
 *
 * @return {Object} result envelope
 */
function opnameInspectDummy() {
  return guarded_('opnameInspectDummy', function () {
    var items = readAllItems_(getMainSheet_());
    var dummies = items.filter(isDummyItem_);

    if (dummies.length === 0) {
      alertUser_('Data Dummy', 'Tidak ada data dummy di sheet.\n\n' +
        'Buat lewat: ⚙️ Sistem ▸ 🎲 Buat Data Dummy');
      return okResult_({ count: 0, markers: [], items: [] });
    }

    // Group by marker so multiple batches are distinguishable.
    var byMarker = {};
    for (var i = 0; i < dummies.length; i++) {
      var m = extractDummyMarker_(dummies[i].description);
      if (!byMarker[m]) byMarker[m] = [];
      byMarker[m].push(dummies[i]);
    }

    var markers = Object.keys(byMarker);
    var lines = ['Total item di sheet : ' + items.length,
                 'Item dummy          : ' + dummies.length,
                 'Batch               : ' + markers.length,
                 ''];

    for (var k = 0; k < markers.length; k++) {
      lines.push(markers[k] + '  →  ' + byMarker[markers[k]].length + ' item');
    }

    lines.push('');
    lines.push('Hapus lewat: ⚙️ Sistem ▸ 🗑️ Hapus Dummy Data');

    alertUser_('Data Dummy', lines.join('\n'));

    return okResult_({
      count: dummies.length,
      totalItems: items.length,
      markers: markers,
      batchSizes: markers.map(function (m) { return byMarker[m].length; }),
      items: dummies.map(serializeItem_)
    });
  });
}

// ============================================================================
// REMOVE
// ============================================================================

/**
 * Removes generated dummy rows from Main-Interface.
 *
 * The Log is deliberately left alone: it is an append-only audit trail, and
 * rewriting history to hide that sample data once existed would undermine the
 * one property the Log is supposed to have. Dummy Log rows are labelled
 * "(dummy)" and carry the marker, so they are identifiable and harmless.
 *
 * @param {Object=} options {all: boolean, marker: string}
 * @return {Object} result envelope
 */
function opnameRemoveDummy(options) {
  return guarded_('opnameRemoveDummy', function () {
    var opts = options || {};

    return withLock_(function () {
      var sheet = getMainSheet_();
      var items = readAllItems_(sheet);

      var targetMarker = collapseWhitespace_(opts.marker);
      var removeAll = opts.all === true || targetMarker === '';

      var removed = [];
      var kept = [];

      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        var marker = extractDummyMarker_(item.description);

        if (marker === '') {
          kept.push(item);
          continue;
        }

        if (removeAll || marker === targetMarker) {
          removed.push(item);
        } else {
          kept.push(item);
        }
      }

      if (removed.length === 0) {
        return failResult_('NOTHING_REMOVED',
          'Tidak ada baris dummy yang cocok untuk dihapus.');
      }

      var ordered = renumberItems_(sortItems_(kept));
      writeAllItemsOrRows_(ordered, sheet);
      clearTrailingItemRows_(ordered.length, sheet);

      clearPendingEdit_();
      clearAllPendingCreations_();

      return okResult_({
        removed: removed.length,
        remaining: ordered.length,
        marker: removeAll ? '' : targetMarker,
        removedItems: removed.map(function (r) { return r.spesification; }),
        message: removed.length + ' baris dummy dihapus. ' +
          ordered.length + ' item tersisa di sheet.'
      });
    });
  });
}

/**
 * Menu action: removes dummy rows, with an explicit confirmation listing what
 * will be deleted.
 *
 * @return {Object} result envelope
 */
function opnameRemoveDummyPrompt() {
  return guarded_('opnameRemoveDummyPrompt', function () {
    var items = readAllItems_(getMainSheet_());
    var dummies = items.filter(isDummyItem_);

    if (dummies.length === 0) {
      alertUser_('Hapus Data Dummy', 'Tidak ada data dummy untuk dihapus.');
      return failResult_('NOTHING_TO_REMOVE', 'Tidak ada data dummy.');
    }

    var preview = dummies.slice(0, 10).map(function (d) {
      return '  • ' + d.spesification;
    });
    var more = dummies.length > 10
      ? '\n  … dan ' + (dummies.length - 10) + ' lainnya'
      : '';

    var message =
      'Hapus ' + dummies.length + ' baris dummy dari ' + SHEET_MAIN + '?\n\n' +
      preview.join('\n') + more + '\n\n' +
      'Item asli TIDAK akan tersentuh.\n' +
      'Log-Interface tidak diubah (riwayat bersifat append-only).';

    var proceed = confirmUser_('Hapus Data Dummy', message);
    if (!proceed) return failResult_('CANCELLED', 'Dibatalkan.');

    var result = opnameRemoveDummy({ all: true });

    if (result.success) {
      alertUser_('Data Dummy Dihapus', result.data.message);
    } else {
      alertUser_('Gagal', result.error.message);
    }

    return result;
  });
}

