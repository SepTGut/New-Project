/**
 * ============================================================================
 * LOG.gs — Audit-trail construction and the read-only log viewer.
 * ============================================================================
 *
 * The Log is an append-only history. It is never sorted and never rewritten.
 * Each row snapshots the item's identity AS TEXT (Lokasi, Kode Material,
 * Spesification) instead of pointing at a Main row number, so re-sorting Main
 * can never corrupt history.
 */

// ============================================================================
// ENTRY CONSTRUCTION
// ============================================================================

/**
 * Builds a Log entry from an item plus the movement outcome.
 *
 * The Id is copied from the item, which is what makes an item's whole history
 * traceable: filter Log by Id and you have that one physical item's ledger.
 *
 * @param {Object} item the item AFTER mutation (already carries new qty/status)
 * @param {Object} movement {mode, value} from parseQuantityInput
 * @param {number} actualDelta the real change after clamping
 * @param {string} changeLabel rendered Log column I text
 * @param {string} operator name typed by the operator
 * @param {string} stamp timestamp string
 * @param {string} foto link (may be empty)
 * @return {Object}
 */
function buildLogEntry_(item, movement, actualDelta, changeLabel, operator, stamp, foto) {
  return {
    id: normalizeId_(item.id),
    lokasi: item.lokasi,
    kodeMaterial: item.kodeMaterial,
    spesification: item.spesification,
    status: item.status,
    qty: item.qty,          // RESULTING qty, per the agreed convention
    uom: item.uom,
    change: changeLabel,    // "Add +3" / "Remove -2" / "Change set 50"
    changeUpdate: stamp,
    by: operator,
    foto: foto || ''
  };
}

/**
 * Builds a Log entry for a brand-new item registration.
 *
 * A registration is recorded as "Change set <qty>" because that is exactly what
 * happened from the ledger's point of view: the item went from not existing to
 * holding N units.
 *
 * @param {Object} item
 * @param {string} operator
 * @param {string} stamp
 * @param {string} foto
 * @return {Object}
 */
function buildCreateLogEntry_(item, operator, stamp, foto) {
  return {
    id: normalizeId_(item.id),
    lokasi: item.lokasi,
    kodeMaterial: item.kodeMaterial,
    spesification: item.spesification,
    status: item.status,
    qty: item.qty,
    uom: item.uom,
    change: VERB_CHANGE + ' set ' + formatNumber_(item.qty) + ' (item baru)',
    changeUpdate: stamp,
    by: operator,
    foto: foto || ''
  };
}

// ============================================================================
// LOG VIEWER
// ============================================================================

/**
 * Opens a read-only viewer for the most recent Log entries.
 *
 * Implemented as a modal dialog over the Log sheet rather than a new sheet,
 * because the project must keep exactly two tabs.
 *
 * @param {number=} limit how many recent entries to show (default 300)
 * @return {Object} result envelope
 */
function opnameShowLog(limit) {
  return guarded_('opnameShowLog', function () {
    var max = toNumber_(limit);
    if (max === null || max <= 0) max = 300;

    var entries = readAllLogEntries_();
    var recent = entries.slice(Math.max(0, entries.length - max)).reverse();

    var html = HtmlService.createTemplateFromFile('LogDialog');
    html.entriesJson = safeJsonForScript_(recent);
    html.totalJson = safeJsonForScript_(entries.length);
    html.shownJson = safeJsonForScript_(recent.length);

    var output = html.evaluate()
      .setWidth(DIALOG_LOG_WIDTH)
      .setHeight(DIALOG_LOG_HEIGHT)
      .setTitle('Log Opname');

    SpreadsheetApp.getUi().showModalDialog(output, '📜 Log Opname');

    return okResult_({ total: entries.length, shown: recent.length });
  });
}

/**
 * Returns the recent log entries as data (no UI). Useful for the dialog bridge
 * and for tests.
 *
 * @param {number=} limit
 * @return {Object} result envelope
 */
function opnameGetLogEntries(limit) {
  return guarded_('opnameGetLogEntries', function () {
    var max = toNumber_(limit);
    if (max === null || max <= 0) max = 300;
    var entries = readAllLogEntries_();
    var recent = entries.slice(Math.max(0, entries.length - max)).reverse();
    return okResult_({ total: entries.length, entries: recent });
  });
}

// ============================================================================
// JSON SAFETY
// ============================================================================

/**
 * Serialises a value for safe embedding inside a <script> block.
 *
 * Escapes "</" so a string containing "</script>" cannot terminate the block,
 * and escapes the Unicode line separators that break JavaScript parsers.
 *
 * @param {*} value
 * @return {string} JSON text safe to inline
 */
function safeJsonForScript_(value) {
  var json;
  try {
    json = JSON.stringify(value === undefined ? null : value);
  } catch (err) {
    json = 'null';
  }
  if (json === undefined) json = 'null';

  return json
    .replace(/<\//g, '<\\/')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
