/**
 * ============================================================================
 * DIALOGS.gs — Server-side dialog openers and the client RPC bridge.
 * ============================================================================
 *
 * The HTML side never touches the spreadsheet. It calls google.script.run with
 * one of the api* functions below, which return a serialisable envelope.
 *
 * All bridge functions are prefixed `api` to make it obvious which functions are
 * callable from the browser, and all of them go through guarded_ so an exception
 * becomes a clean error object instead of a silent client-side failure (the
 * old system's U3 finding: errors only reached console.error).
 */

// ============================================================================
// DIALOG OPENERS
// ============================================================================

/**
 * Resolves the Google Sheets modal title for an OpnameDialog mode.
 *
 * @param {string} mode
 * @return {string}
 */
function dialogModalTitle_(mode) {
  if (mode === 'ADD') return '➕ Opname — Stok Masuk';
  if (mode === 'REMOVE') return '➖ Opname — Stok Keluar';
  if (mode === 'SET') return '✏️ Opname — Set Qty (Koreksi)';
  if (mode === 'NEW') return '➕ Opname — Item Baru';
  return '⚡ Opname';
}

/**
 * Main entry point. Opens the combined search + movement dialog.
 * Wire this to a drawing button or the menu.
 *
 * @param {Object=} options {mode: 'SEARCH'|'ADD'|'REMOVE'|'SET'|'NEW', prefill: string}
 * @return {Object} result envelope
 */
function opnameOpenDialog(options) {
  return guarded_('opnameOpenDialog', function () {
    var opts = options || {};
    var mode = (opts.mode || 'SEARCH').toUpperCase();

    // If the operator was typing rows directly into the sheet, finish that work
    // before opening the dialog, so the item list they see is accurate.
    flushPendingEdit_();

    var template = HtmlService.createTemplateFromFile('OpnameDialog');
    template.bootstrapJson = safeJsonForScript_(buildDialogBootstrap_(opts));

    var output = template.evaluate()
      .setWidth(DIALOG_MAIN_WIDTH)
      .setHeight(DIALOG_MAIN_HEIGHT)
      .setTitle('Opname — Stok Masuk / Keluar');

    SpreadsheetApp.getUi().showModalDialog(output, dialogModalTitle_(mode));

    return okResult_({
      opened: true,
      mode: mode,
      width: DIALOG_MAIN_WIDTH,
      height: DIALOG_MAIN_HEIGHT
    });
  });
}

/**
 * Opens the search-only picker (used when opnameFind() matches several items).
 *
 * @param {string} query
 * @param {Array<Object>} matches
 */
function openPickerDialog_(query, matches) {
  try {
    var template = HtmlService.createTemplateFromFile('OpnameDialog');
    template.bootstrapJson = safeJsonForScript_(buildDialogBootstrap_({
      mode: 'SEARCH',
      prefill: query,
      presetResults: (matches || []).map(serializeItem_)
    }));

    var output = template.evaluate()
      .setWidth(DIALOG_MAIN_WIDTH)
      .setHeight(DIALOG_MAIN_HEIGHT)
      .setTitle('Opname — Pilih Item');

    SpreadsheetApp.getUi().showModalDialog(output, '🔎 Pilih Item');
  } catch (err) {
    console.log('openPickerDialog_ note: ' + err.message);
  }
}

/**
 * Assembles everything the dialog needs on first paint, so the UI never has to
 * make a second round-trip just to become usable.
 *
 * @param {Object} opts
 * @return {Object}
 */
function buildDialogBootstrap_(opts) {
  var options = opts || {};
  var items = [];

  try {
    items = readAllItems_();
  } catch (err) {
    items = [];
  }

  var schemaOk = true;
  var schemaNote = '';
  try {
    var report = inspectSchema_();
    schemaOk = report.ok;
    if (!report.ok) {
      schemaNote = 'Header sheet tidak sesuai. Jalankan ⚙️ Setup / Validasi.';
    }
  } catch (err) {
    schemaOk = false;
    schemaNote = err.message;
  }

  var prefill = collapseWhitespace_(options.prefill);
  var preset = options.presetResults;
  var requestedMode = (options.mode || 'SEARCH').toUpperCase();
  var initialResults;

  if (preset && preset.length) {
    initialResults = preset;
  } else if (prefill !== '') {
    initialResults = searchItems_(items, prefill, SEARCH_DEFAULT_LIMIT).map(serializeItem_);
  } else {
    initialResults = items.slice(0, SEARCH_DEFAULT_LIMIT).map(serializeItem_);
  }

  return {
    mode: requestedMode,
    startInNewItem: requestedMode === 'NEW',
    prefill: prefill,
    schemaOk: schemaOk,
    schemaNote: schemaNote,
    totalItems: items.length,
    results: initialResults,
    recentOperators: getRecentOperators_(),
    statuses: STATUS_VALUES,
    lowThreshold: LOW_THRESHOLD,
    sortMode: getSortMode_(),
    sheetNames: { main: SHEET_MAIN, log: SHEET_LOG },
    about: {
      appName: ABOUT_CONFIG.APP_NAME,
      version: ABOUT_CONFIG.VERSION,
      author: ABOUT_CONFIG.AUTHOR,
      institution: ABOUT_CONFIG.INSTITUTION
    }
  };
}

// ============================================================================
// CLIENT RPC BRIDGE
// ============================================================================

/**
 * Bridge: search items.
 *
 * @param {string} query
 * @param {number=} limit
 * @return {Object} envelope
 */
function apiSearch(query, limit) {
  return opnameSearchItems(query, limit);
}

/**
 * Bridge: apply a stock movement.
 *
 * @param {Object} payload
 * @return {Object} envelope
 */
function apiApplyMovement(payload) {
  return guarded_('apiApplyMovement', function () {
    return applyMovementToItem_(payload);
  });
}

/**
 * Bridge: register a new item.
 *
 * @param {Object} payload
 * @return {Object} envelope
 */
function apiAddItem(payload) {
  return guarded_('apiAddItem', function () {
    return addItemCore_(payload);
  });
}

/**
 * Bridge: set/clear the "bad" flag.
 *
 * @param {Object} payload
 * @return {Object} envelope
 */
function apiSetBadFlag(payload) {
  return opnameSetBadFlag(payload);
}

/**
 * Bridge: re-read a single item's current state.
 *
 * Used after a movement so the dialog refreshes the row with authoritative
 * values instead of guessing what the server did.
 *
 * @param {string} key
 * @return {Object} envelope
 */
function apiGetItem(key) {
  return guarded_('apiGetItem', function () {
    var target = collapseWhitespace_(key);
    if (target === '') return failResult_('KEY_REQUIRED', 'Key item kosong.');

    var items = readAllItems_();
    var item = findItemByKey_(items, target);
    if (!item) return failResult_('ITEM_NOT_FOUND', 'Item tidak ditemukan.');

    return okResult_({ item: serializeItem_(item) });
  });
}

/**
 * Bridge: re-read the whole item list (after a sort or bulk change).
 *
 * @return {Object} envelope
 */
function apiListItems() {
  return guarded_('apiListItems', function () {
    var items = readAllItems_();
    return okResult_({
      total: items.length,
      items: items.map(serializeItem_),
      sortMode: getSortMode_()
    });
  });
}

/**
 * Bridge: remember an operator name without performing a movement.
 * Called when the operator confirms the name field, so the dropdown improves
 * even if they then cancel the movement.
 *
 * @param {string} name
 * @return {Object} envelope
 */
function apiRememberOperator(name) {
  return guarded_('apiRememberOperator', function () {
    var clean = clampText_(name, 80);
    if (clean === '') return okResult_({ recentOperators: getRecentOperators_() });
    return okResult_({ recentOperators: rememberOperator_(clean) });
  });
}

/**
 * Bridge: run a sort from the dialog.
 *
 * @return {Object} envelope
 */
function apiSortMain() {
  return opnameSortMain();
}

/**
 * Bridge: recompute statuses from the dialog.
 *
 * @return {Object} envelope
 */
function apiRefreshStatus() {
  return opnameRefreshStatus();
}

// ============================================================================
// ABOUT
// ============================================================================
// opnameAbout() / openAboutDialog() now live in About.gs (KPM pattern).
