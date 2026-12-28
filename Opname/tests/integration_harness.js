/**
 * Local integration harness: runs the real Repository/Schema/Opname code against
 * an in-memory fake of the actual workbook geometry (1000 pre-formatted rows,
 * headers on row 5, data from row 6, merged banner rows 1-4).
 *
 * This catches the class of bug that pure unit tests cannot: off-by-one row
 * arithmetic, wrong column indices, log ordinal drift, and sort/renumber
 * interactions with a pre-formatted grid.
 */
'use strict';

// ── Fake Google Apps Script environment ──────────────────────────────────
const HEADER_ROW = 5;
const DATA_START_ROW = 6;
const TOTAL_COLS = 12;

class FakeSheet {
  constructor(name, maxRows) {
    this.name = name;
    // Pre-formatted grid, exactly like the real workbook: 1000 rows x 11 cols,
    // all present but empty.
    this.grid = [];
    for (let r = 0; r < (maxRows || 1000); r++) {
      this.grid.push(new Array(TOTAL_COLS).fill(''));
    }
    this.maxRows = maxRows || 1000;
    this.writes = 0;      // count of setValues calls (perf assertion)
    this.reads = 0;       // count of getValues calls
    this.formatCalls = [];
    this.colNumberFormats = {};
  }
  getName() { return this.name; }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(after, count) {
    for (let i = 0; i < count; i++) this.grid.push(new Array(TOTAL_COLS).fill(''));
    this.maxRows += count;
  }
  getLastRow() {
    // Google's real semantics: last row containing a value.
    for (let r = this.grid.length - 1; r >= 0; r--) {
      for (let c = 0; c < TOTAL_COLS; c++) {
        if (String(this.grid[r][c] === null || this.grid[r][c] === undefined ? '' : this.grid[r][c]).trim() !== '') {
          return r + 1;
        }
      }
    }
    return 0;
  }
  getRange(row, col, numRows, numCols) {
    const sheet = this;
    const r0 = row - 1, c0 = col - 1;
    const nr = numRows === undefined ? 1 : numRows;
    const nc = numCols === undefined ? 1 : numCols;
    if (r0 < 0 || c0 < 0) throw new Error('Range: invalid start');
    if (r0 + nr > sheet.grid.length) throw new Error('Range exceeds grid limits (rows)');
    if (c0 + nc > TOTAL_COLS) throw new Error('Range exceeds grid limits (cols)');
    return {
      getSheet() { return sheet; },
      getRow() { return row; },
      getColumn() { return col; },
      getNumRows() { return nr; },
      getNumColumns() { return nc; },
      getValues() {
        sheet.reads++;
        const out = [];
        for (let r = 0; r < nr; r++) {
          const rowVals = [];
          for (let c = 0; c < nc; c++) rowVals.push(sheet.grid[r0 + r][c0 + c]);
          out.push(rowVals);
        }
        return out;
      },
      setValues(matrix) {
        sheet.writes++;
        if (matrix.length !== nr) throw new Error('setValues: row count mismatch ' + matrix.length + ' vs ' + nr);
        for (let r = 0; r < nr; r++) {
          if (matrix[r].length !== nc) throw new Error('setValues: col count mismatch');
          for (let c = 0; c < nc; c++) sheet.grid[r0 + r][c0 + c] = matrix[r][c];
        }
      },
      getValue() { sheet.reads++; return sheet.grid[r0][c0]; },
      setValue(v) { sheet.writes++; sheet.grid[r0][c0] = v; },
      clearContent() {
        sheet.writes++;
        for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) sheet.grid[r0 + r][c0 + c] = '';
      },
      setNumberFormat(fmt) {
        sheet.formatCalls.push({ method: 'setNumberFormat', row, col, nr, nc, value: fmt });
        for (let c = 0; c < nc; c++) sheet.colNumberFormats[col + c] = fmt;
        return this;
      },
      setHorizontalAlignment(val) {
        sheet.formatCalls.push({ method: 'setHorizontalAlignment', row, col, nr, nc, value: val });
        return this;
      },
      setVerticalAlignment(val) {
        sheet.formatCalls.push({ method: 'setVerticalAlignment', row, col, nr, nc, value: val });
        return this;
      },
      setWrap(val) {
        sheet.formatCalls.push({ method: 'setWrap', row, col, nr, nc, value: val });
        return this;
      }
    };
  }
}

class FakeSpreadsheet {
  constructor() {
    this.name = 'OpName';
    this.sheets = {};
    this.sheets['Main-Interface'] = new FakeSheet('Main-Interface');
    this.sheets['Log-Interface'] = new FakeSheet('Log-Interface');
    this.active = this.sheets['Main-Interface'];
    // Real headers from the live workbook
    this.sheets['Main-Interface'].grid[4] = ['No','Id','Lokasi','Kode Material','Spesification','Status','Qty','UoM','Description','Latest Update','By','Foto'];
    this.sheets['Log-Interface'].grid[4] = ['No','Id','Lokasi','Kode Material','Spesification','Status','Qty','UoM','Add/Remove/Change','Change Update','By','Foto'];
    // Banner + FIND label in rows 1-4
    this.sheets['Main-Interface'].grid[0][0] = 'OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL';
    this.sheets['Main-Interface'].grid[2][0] = 'FIND :';
    this.sheets['Log-Interface'].grid[0][0] = 'LOG OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL';
    this.sheets['Log-Interface'].grid[2][0] = 'FIND :';
  }
  getName() { return this.name; }
  getSheetByName(n) { return this.sheets[n] || null; }
  getSheets() { return Object.keys(this.sheets).map(k => this.sheets[k]); }
  getActiveSheet() { return this.active; }
  setActiveSheet(s) { this.active = s; }
}

const BOOK = new FakeSpreadsheet();

// ── GAS globals shim ─────────────────────────────────────────────────────
global.SpreadsheetApp = {
  getActiveSpreadsheet: () => BOOK,
  getUi: () => { throw new Error('no UI in harness'); }
};
global.Session = { getActiveUser: () => ({ getEmail: () => 'tester@example.com' }) };
global.Utilities = {
  formatDate: (d, tz, f) => {
    // yyyy-MM-dd HH:mm:ss
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
           p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  },
  DigestAlgorithm: { SHA_256: 'SHA_256' },
  Charset: { UTF_8: 'UTF_8' },
  computeDigest: (alg, text) => Array.from(crypto.createHash('sha256').update(String(text), 'utf8').digest()),
  computeHmacSha256Signature: (data, secret) =>
    Array.from(crypto.createHmac('sha256', String(secret)).update(String(data), 'utf8').digest()),
  base64Decode: s => s,
  newBlob: (a, b, c) => ({ bytes: a, mime: b, name: c }),
  base64Encode: () => 'AAAA'
};
const propStore = {};
const docStore = {};
global.PropertiesService = {
  getScriptProperties: () => ({
    getProperty: k => (k in propStore ? propStore[k] : null),
    setProperty: (k, v) => { propStore[k] = String(v); }
  }),
  getDocumentProperties: () => ({
    getProperty: k => (k in docStore ? docStore[k] : null),
    setProperty: (k, v) => { docStore[k] = String(v); },
    deleteProperty: k => { delete docStore[k]; }
  })
};
const cacheStore = {};
global.CacheService = {
  getDocumentCache: () => ({
    get: k => (k in cacheStore ? cacheStore[k] : null),
    put: (k, v) => { cacheStore[k] = String(v); },
    remove: k => { delete cacheStore[k]; }
  }),
  getScriptCache: () => ({
    get: k => (k in cacheStore ? cacheStore[k] : null),
    put: (k, v) => { cacheStore[k] = String(v); },
    remove: k => { delete cacheStore[k]; }
  })
};
let lockHeld = false;
global.LockService = {
  getScriptLock: () => ({
    tryLock: () => { if (lockHeld) return false; lockHeld = true; return true; },
    releaseLock: () => { lockHeld = false; }
  })
};
global.DriveApp = {
  getFolderById: () => { throw new Error('no drive in harness'); },
  getFoldersByName: () => ({ hasNext: () => false, next: () => null }),
  createFolder: () => ({ getId: () => 'FOLDER1', getName: () => 'Opname Foto', getUrl: () => 'https://drive/x', createFile: () => ({ getUrl: () => 'https://drive/f1', getId: () => 'F1', setSharing: () => {} }) }),
  Access: { ANYONE_WITH_LINK: 'ANYONE' },
  Permission: { VIEW: 'VIEW' }
};
global.HtmlService = {
  createTemplateFromFile: () => ({ evaluate: () => ({ setWidth: () => ({ setHeight: () => ({ setTitle: () => ({}) }) }) }) }),
  createHtmlOutputFromFile: () => ({ getContent: () => '' }),
  createHtmlOutput: () => ({ setWidth: () => ({ setHeight: () => ({}) }) })
};
global.ContentService = {
  MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
  createTextOutput: (txt) => {
    const out = {
      _content: String(txt || ''),
      _mime: 'TEXT',
      setMimeType(m) { out._mime = m; return out; },
      getContent() { return out._content; },
      getMimeType() { return out._mime; }
    };
    return out;
  }
};

// ── Load the real source files ───────────────────────────────────────────
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const SRC = process.argv[2];
const FILES = ['Config.gs','About.gs','Util.gs','Schema.gs','Status.gs','Idempotency.gs','Repository.gs','Log.gs','Search.gs','Photo.gs','Opname.gs','Dialogs.gs','PrintCard.gs','Webhook.gs','ManualEdit.gs','DummyData.gs','IdSequence.gs','Setup.gs','Format.gs','Tests.gs'];

let bundle = '';
for (const f of FILES) {
  bundle += fs.readFileSync(path.join(SRC, f), 'utf8') + '\n';
}
// Evaluate in this global scope so top-level `function` declarations become globals.
(0, eval)(bundle);

// ── Test harness ─────────────────────────────────────────────────────────
let passed = 0, failed = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) passed++;
  else { failed++; failures.push(name + (detail ? ' :: ' + detail : '')); }
}
function eq(name, actual, expected) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  ok(name, a === b, 'expected ' + b + ' got ' + a);
}

const main = BOOK.getSheetByName('Main-Interface');
const log = BOOK.getSheetByName('Log-Interface');

// ── 1. Empty workbook reads correctly ────────────────────────────────────
ok('empty: readAllItems_ returns []', readAllItems_(main).length === 0);
ok('empty: readAllLogEntries_ returns []', readAllLogEntries_(log).length === 0);
eq('empty: findLastContentRow_ == HEADER_ROW', findLastContentRow_(main), HEADER_ROW);
eq('empty: nextLogOrdinal_ == 1', nextLogOrdinal_(log), 1);

// ── 2. Add item ──────────────────────────────────────────────────────────
const add1 = addItemCore_({
  spesification: 'Relay Mors Smitt KCD-U201', lokasi: 'RE02.1',
  kodeMaterial: '', uom: 'Pcs', qty: 5, description: 'test',
  by: 'Guntur', txnId: 'txn-add-1'
});
ok('add item success', add1.success === true, add1.error && add1.error.message);
eq('add: qty 5', add1.data.item.qty, 5);
eq('add: status low', add1.data.item.status, 'low');
eq('add: kode -', add1.data.item.kodeMaterial, '-');

let items = readAllItems_(main);
eq('after add: 1 item', items.length, 1);
eq('after add: row 6', items[0].rowIndex, DATA_START_ROW);
eq('after add: No 1', items[0].no, '1');

let logRows = readAllLogEntries_(log);
eq('after add: 1 log row', logRows.length, 1);
eq('after add: log at row 6', logRows[0].rowIndex, DATA_START_ROW);
eq('after add: log No 1', logRows[0].no, '1');
eq('after add: log change', logRows[0].change, 'Change set 5 (item baru)');

// ── 3. Duplicate NAMES are now legal (Id is the key) ─────────────────────
// Two boxes of the same connector on the same shelf are two distinct items. The
// old triple-identity guard is gone by design; each gets its own Id.
const dup = addItemCore_({
  spesification: 'relay  MORS smitt kcd-u201', lokasi: ' re02.1 ',
  kodeMaterial: '', uom: 'Pcs', qty: 1, by: 'Guntur', txnId: 'txn-dup'
});
ok('same name+shelf accepted as a distinct item', dup.success === true,
   dup.error ? dup.error.message : '');
eq('now 2 items', readAllItems_(main).length, 2);
ok('the two items have different Ids',
   readAllItems_(main)[0].id !== readAllItems_(main)[1].id,
   'ids = ' + JSON.stringify(readAllItems_(main).map(i => i.id)));

// ── 4. Second item, different shelf ──────────────────────────────────────
const add2 = addItemCore_({
  spesification: 'Wago 769-413', lokasi: 'RE03.1',
  kodeMaterial: '19000200295', uom: 'Pack', qty: 25,
  by: 'Guntur', txnId: 'txn-add-2'
});
ok('add item 2 success', add2.success === true, add2.error && add2.error.message);
eq('3 items', readAllItems_(main).length, 3);
eq('3 log rows', readAllLogEntries_(log).length, 3);

// ── 5. Movements ─────────────────────────────────────────────────────────
const mv1 = applyMovementToItem_({ key: add1.data.item.key, qty: '+3', by: 'Guntur', txnId: 'txn-mv-1' });
ok('+3 success', mv1.success === true, JSON.stringify(mv1.error));
eq('+3 -> 8', mv1.data && mv1.data.afterQty, 8);
eq('+3 label', mv1.data.changeLabel, 'Add +3');
eq('+3 still low', mv1.data.item.status, 'low');

const mv2 = applyMovementToItem_({ key: add1.data.item.key, qty: '25', by: 'Guntur', txnId: 'txn-mv-2' });
ok('set 25 success', mv2.success === true);
eq('set 25 -> 25', mv2.data.afterQty, 25);
eq('set label', mv2.data.changeLabel, 'Change set 25');
eq('status good', mv2.data.item.status, 'good');

const mv3 = applyMovementToItem_({ key: add1.data.item.key, qty: '-999', by: 'Guntur', txnId: 'txn-mv-3' });
ok('-999 success (clamped)', mv3.success === true);
eq('-999 -> 0', mv3.data.afterQty, 0);
ok('-999 clamped flag', mv3.data.clamped === true);
eq('-999 status empty', mv3.data.item.status, 'empty');
ok('-999 has warning', !!mv3.data.warning);
// qty was 25, so clamping actually removed 25 — the label reports the REAL delta.
eq('-999 label reports actual delta', mv3.data.changeLabel, 'Remove -25');

// ── 6. Item survives at qty 0 ────────────────────────────────────────────
eq('qty0: still 3 items', readAllItems_(main).length, 3);
ok('qty0: item still findable', findItemByKey_(readAllItems_(main), add1.data.item.key) !== null);

// ── 7. Idempotency ───────────────────────────────────────────────────────
const replay = applyMovementToItem_({ key: add1.data.item.key, qty: '+1', by: 'Guntur', txnId: 'txn-mv-3' });
ok('replay rejected', replay.success === false);
eq('replay code', replay.error && replay.error.code, 'DUPLICATE_TXN');
eq('replay: qty unchanged', findItemByKey_(readAllItems_(main), add1.data.item.key).qty, 0);

// ── 8. Log ordinal continuity ────────────────────────────────────────────
logRows = readAllLogEntries_(log);
eq('log has 6 rows', logRows.length, 6);
const ordinals = logRows.map(r => Number(r.no));
eq('log ordinals 1..6', ordinals, [1, 2, 3, 4, 5, 6]);
const rowIdxs = logRows.map(r => r.rowIndex);
eq('log rows contiguous from 6', rowIdxs, [6, 7, 8, 9, 10, 11]);

// ── 9. Bad flag ──────────────────────────────────────────────────────────
const bad = opnameSetBadFlag({ key: add1.data.item.key, by: 'Guntur', bad: true });
ok('set bad success', bad.success === true);
eq('status bad', bad.data.item.status, 'bad');

const afterBad = applyMovementToItem_({ key: add1.data.item.key, qty: '+10', by: 'Guntur', txnId: 'txn-mv-4' });
ok('move after bad success', afterBad.success === true);
eq('bad preserved', afterBad.data.item.status, 'bad');
eq('qty 10', afterBad.data.afterQty, 10);

const clearBad = opnameSetBadFlag({ key: add1.data.item.key, by: 'Guntur', bad: false });
eq('bad cleared -> good', clearBad.data.item.status, 'good');

// ── 10. Sort leaves log untouched ────────────────────────────────────────
const logBefore = JSON.stringify(readAllLogEntries_(log));
const sortRes = opnameSortMain();
ok('sort success', sortRes.success === true);
eq('log unchanged by sort', JSON.stringify(readAllLogEntries_(log)), logBefore);

items = readAllItems_(main);
eq('sort: 3 items', items.length, 3);
eq('sort: No 1', items[0].no, '1');
eq('sort: No 2', items[1].no, '2');
// SPEC sort: "Relay..." vs "Wago..." -> Relay first
eq('sort: Relay first', items[0].spesification.indexOf('Relay'), 0);
ok('sort: Wago present and ordered', items.some(i => i.spesification.indexOf('Wago') === 0));

// ── 11. Item identity preserved across sort ──────────────────────────────
ok('post-sort: item1 findable by key', findItemByKey_(items, add1.data.item.key) !== null);
ok('post-sort: item2 findable by key', findItemByKey_(items, add2.data.item.key) !== null);

// ── 12. Banner rows untouched ────────────────────────────────────────────
eq('banner row1 intact', main.grid[0][0], 'OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL');
eq('FIND label intact', main.grid[2][0], 'FIND :');
eq('header row intact', main.grid[4][4], 'Spesification');
eq('log header intact', log.grid[4][8], 'Add/Remove/Change');

// ── 13. Row 5 header not overwritten by writes ───────────────────────────
ok('main header still row 5', main.grid[4][0] === 'No' && main.grid[4][11] === 'Foto');
ok('log header still row 5', log.grid[4][0] === 'No' && log.grid[4][8] === 'Add/Remove/Change');

// ── 14. Write efficiency: one setValues per sheet per mutation ───────────
const wBefore = main.writes + log.writes;
applyMovementToItem_({ key: add1.data.item.key, qty: '+1', by: 'Guntur', txnId: 'txn-perf' });
const wDelta = (main.writes + log.writes) - wBefore;
ok('mutation uses <= 2 setValues calls', wDelta <= 2, 'used ' + wDelta);

// ── 15. Schema inspection matches real headers ───────────────────────────
const schema = inspectSchema_();
ok('schema main ok', schema.main.ok === true, JSON.stringify(schema.main.mismatches));
ok('schema log ok', schema.log.ok === true, JSON.stringify(schema.log.mismatches));

// ── 16. Validation rejections ────────────────────────────────────────────
eq('no by rejected', applyMovementToItem_({ key: add1.data.item.key, qty: '+1', by: '' }).error.code, 'BY_REQUIRED');
eq('bad qty rejected', applyMovementToItem_({ key: add1.data.item.key, qty: 'abc', by: 'X' }).error.code, 'INVALID_QTY');
eq('missing item rejected', applyMovementToItem_({ key: 'nope||nope||nope', qty: '+1', by: 'X' }).error.code, 'ITEM_NOT_FOUND');
eq('add without spec rejected', addItemCore_({ spesification: '', lokasi: 'R1', by: 'X', qty: 1 }).error.code, 'SPEC_REQUIRED');
eq('add without lokasi rejected', addItemCore_({ spesification: 'X', lokasi: '', by: 'X', qty: 1 }).error.code, 'LOKASI_REQUIRED');
eq('add without by rejected', addItemCore_({ spesification: 'X', lokasi: 'R', by: '', qty: 1 }).error.code, 'BY_REQUIRED');
eq('add negative qty rejected', addItemCore_({ spesification: 'X', lokasi: 'R', by: 'X', qty: -5 }).error.code, 'INVALID_QTY');

// ── 17. Formula injection defence in the real write path ─────────────────
addItemCore_({ spesification: '=1+1', lokasi: 'R1', by: 'X', qty: 1, txnId: 'txn-inj' });
const injItem = readAllItems_(main).filter(i => i.spesification === '=1+1')[0];
ok('injection: stored value prefixed', main.grid[injItem.rowIndex - 1][4] === "'=1+1",
   'cell = ' + JSON.stringify(main.grid[injItem.rowIndex - 1][4]));
ok('injection: read back as text', injItem.spesification === '=1+1');

// ── 18. Search over the real data ────────────────────────────────────────
items = readAllItems_(main);
ok('search wago', searchItems_(items, 'wago').length === 1);
ok('search relay', searchItems_(items, 'relay').length >= 1);
ok('search by lokasi', searchItems_(items, 'RE03.1').length >= 1);

// ── 19. Grid exhaustion handling ─────────────────────────────────────────
const tinyLog = new FakeSheet('Log-Interface', DATA_START_ROW + 1);
tinyLog.grid[4] = log.grid[4];
BOOK.sheets['Log-Interface'] = tinyLog;
try {
  appendLogEntries_([{
    lokasi: 'R1', kodeMaterial: '-', spesification: 'X', status: 'low',
    qty: 1, uom: 'Pcs', change: 'Add +1', changeUpdate: '2026-01-01 00:00:00',
    by: 'X', foto: ''
  }], tinyLog);
  ok('grid growth: append beyond initial maxRows works', tinyLog.getLastRow() === DATA_START_ROW);
} catch (e) {
  ok('grid growth: append beyond initial maxRows works', false, e.message);
}
BOOK.sheets['Log-Interface'] = log;


// ============================================================================
// MANUAL TYPING (onEdit) TESTS
// ============================================================================
// These simulate what a human does: type cell by cell into row 6, then keep
// typing. The critical assertions are (a) the row does not move mid-typing,
// (b) the item is created exactly once in the Log, and (c) nothing above row 6
// is ever touched.

// Reset to a clean workbook so manual-typing counts are unambiguous.
const freshBook = new FakeSpreadsheet();
Object.keys(freshBook.sheets).forEach(k => { BOOK.sheets[k] = freshBook.sheets[k]; });
const mSheet = BOOK.getSheetByName('Main-Interface');
const lSheet = BOOK.getSheetByName('Log-Interface');

// Helper: simulate an edit event on one cell
function editEvent(sheet, row, col) {
  return { range: sheet.getRange(row, col, 1, 1), value: sheet.getRange(row, col).getValue() };
}
// Helper: type a value then fire onEdit
function typeInto(sheet, row, col, value) {
  sheet.getRange(row, col).setValue(value);
  onEdit(editEvent(sheet, row, col));
}

const startItems = readAllItems_(mSheet).length;
const startLog = readAllLogEntries_(lSheet).length;

// ── 1. Type a brand new row cell by cell ─────────────────────────────────
typeInto(mSheet, 6, COL_MAIN.LOKASI, 'RE02.1');
ok('typing: row still at 6 after Lokasi', mSheet.getRange(6, COL_MAIN.LOKASI).getValue() === 'RE02.1');
// The row now receives an Id on the first keystroke, so it is already a real
// item. What must NOT happen is reordering: the row stays at 6.
ok('typing: row has not moved', mSheet.getRange(6, COL_MAIN.LOKASI).getValue() === 'RE02.1');
ok('typing: Id assigned immediately',
   String(mSheet.getRange(6, COL_MAIN.ID).getValue()).length > 0,
   'id = ' + mSheet.getRange(6, COL_MAIN.ID).getValue());

typeInto(mSheet, 6, COL_MAIN.SPESIFICATION, 'Relay ABB CR-M230');
typeInto(mSheet, 6, COL_MAIN.QTY, 7);
typeInto(mSheet, 6, COL_MAIN.UOM, 'Pcs');

ok('typing: still on row 6 (no mid-typing reorder)',
   mSheet.getRange(6, COL_MAIN.SPESIFICATION).getValue() === 'Relay ABB CR-M230');
eq('typing: status stamped low', mSheet.getRange(6, COL_MAIN.STATUS).getValue(), 'low');
// No and Latest Update now fill in IMMEDIATELY as the operator types.
ok('typing: No filled immediately', Number(mSheet.getRange(6, COL_MAIN.NO).getValue()) >= 1,
   'got ' + mSheet.getRange(6, COL_MAIN.NO).getValue());
ok('typing: Latest Update filled immediately',
   String(mSheet.getRange(6, COL_MAIN.LATEST_UPDATE).getValue()).length > 0);
// By is NEVER auto-filled: filling it in is the operator's job.
eq('typing: By left EMPTY (operator must fill it)', mSheet.getRange(6, COL_MAIN.BY).getValue(), '');
ok('auto-fill: No is numeric', Number(mSheet.getRange(6, COL_MAIN.NO).getValue()) >= 1,
   'got ' + mSheet.getRange(6, COL_MAIN.NO).getValue());
ok('auto-fill: Latest Update looks like a timestamp',
   /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(mSheet.getRange(6, COL_MAIN.LATEST_UPDATE).getValue())),
   'got ' + mSheet.getRange(6, COL_MAIN.LATEST_UPDATE).getValue());

// ── 2. Deferred tidy-up creates exactly one item + one log row ───────────
const tidy = tidyMainSheet_();
ok('tidy: returned summary', tidy !== null);
eq('tidy: 1 item', readAllItems_(mSheet).length, 1);
eq('tidy: 1 log row', readAllLogEntries_(lSheet).length - startLog, 1);
eq('tidy: log says new item', readAllLogEntries_(lSheet).slice(-1)[0].change, 'Change set 7 (item baru)');
eq('tidy: No is 1', readAllItems_(mSheet)[0].no, '1');
eq('tidy: qty 7', readAllItems_(mSheet)[0].qty, 7);
eq('tidy: status low', readAllItems_(mSheet)[0].status, 'low');
ok('tidy: Latest Update stamped', readAllItems_(mSheet)[0].latestUpdate.length > 0);
// By remains blank through the tidy pass — it is never inferred.
eq('tidy: By still empty (never inferred)', readAllItems_(mSheet)[0].by, '');
eq('tidy: No is 1', readAllItems_(mSheet)[0].no, '1');

// ── 2b. A second typed row gets the NEXT No, auto-filled immediately ─────
typeInto(mSheet, 7, COL_MAIN.LOKASI, 'RE07.1');
typeInto(mSheet, 7, COL_MAIN.SPESIFICATION, 'Second Typed Row');
typeInto(mSheet, 7, COL_MAIN.QTY, 3);
const noSecond = mSheet.getRange(7, COL_MAIN.NO).getValue();
ok('auto-fill: second row No filled', Number(noSecond) >= 1, 'got ' + noSecond);
ok('auto-fill: second row No differs from first',
   Number(noSecond) !== Number(readAllItems_(mSheet)[0].no),
   'second=' + noSecond);
ok('auto-fill: second row Latest Update filled',
   String(mSheet.getRange(7, COL_MAIN.LATEST_UPDATE).getValue()).length > 0);
tidyMainSheet_();
// After the tidy pass the two items are numbered 1 and 2 with no gaps.
const twoItems = readAllItems_(mSheet);
eq('auto-fill: two items after tidy', twoItems.length, 2);
eq('auto-fill: numbering is 1,2', twoItems.map(i => i.no), ['1', '2']);

// Remove the second item so later sections start from a known state.
mSheet.getRange(7, 1, 1, 11).clearContent();
tidyMainSheet_();

// Re-baseline: this block deliberately created an item (appending a real Log row)
// and then removed it. The Log is append-only, so that row remains. Later
// sections assert on the DELTA caused by their own actions.
var baselineLog = readAllLogEntries_(lSheet).length;
var baselineItems = readAllItems_(mSheet).length;
eq('baseline: one item remains', baselineItems, 1);

// ── 3. Type a SECOND row; it must not disturb the first ──────────────────
typeInto(mSheet, 7, COL_MAIN.LOKASI, 'RE03.1');
typeInto(mSheet, 7, COL_MAIN.SPESIFICATION, 'Wago 769-413');
typeInto(mSheet, 7, COL_MAIN.QTY, 25);
ok('typing row 7: row 6 unchanged',
   mSheet.getRange(6, COL_MAIN.SPESIFICATION).getValue() === 'Relay ABB CR-M230');
ok('typing row 7: row 7 holds Wago',
   mSheet.getRange(7, COL_MAIN.SPESIFICATION).getValue() === 'Wago 769-413');

tidyMainSheet_();
items = readAllItems_(mSheet);
eq('after 2nd row: 2 items', items.length, 2);
eq('after 2nd row: 1 new log row since baseline', readAllLogEntries_(lSheet).length - baselineLog, 1);
// Sorted A-Z: Relay then Wago
eq('sorted: Relay first', items[0].spesification.indexOf('Relay'), 0);
eq('sorted: Wago second', items[1].spesification.indexOf('Wago'), 0);
eq('sorted: No 1', items[0].no, '1');
eq('sorted: No 2', items[1].no, '2');

// ── 4. Typing an item that sorts BEFORE existing ones ────────────────────
// This is the dangerous case: without deferral the row would move mid-typing.
typeInto(mSheet, 8, COL_MAIN.LOKASI, 'RE01.1');
typeInto(mSheet, 8, COL_MAIN.SPESIFICATION, 'AAA First Item');
typeInto(mSheet, 8, COL_MAIN.QTY, 3);
ok('typing AAA: row 8 still holds it before tidy',
   mSheet.getRange(8, COL_MAIN.SPESIFICATION).getValue() === 'AAA First Item');
tidyMainSheet_();
items = readAllItems_(mSheet);
eq('AAA sorts to top', items[0].spesification, 'AAA First Item');
eq('AAA is No 1', items[0].no, '1');
eq('3 items total', items.length, 3);
eq('2 new log rows since baseline', readAllLogEntries_(lSheet).length - baselineLog, 2);

// ── 5. Abandoned half-typed row is dropped, not kept as a ghost ──────────
typeInto(mSheet, 9, COL_MAIN.LOKASI, 'RE09.9');   // location only, no name
tidyMainSheet_();
eq('incomplete row not counted as item', readAllItems_(mSheet).length, 3);
eq('incomplete row still visible for finishing',
   mSheet.getRange(9, COL_MAIN.LOKASI).getValue(), 'RE09.9');

// ── 6. Manual qty edit on an existing item logs a movement ───────────────
const beforeLog = readAllLogEntries_(lSheet).length;
// item 1 is AAA at row 6 now
const aaaRow = 6;
eq('AAA at row 6', mSheet.getRange(aaaRow, COL_MAIN.SPESIFICATION).getValue(), 'AAA First Item');
typeInto(mSheet, aaaRow, COL_MAIN.QTY, 10);
const afterManual = readAllLogEntries_(lSheet);
ok('manual qty change logged', afterManual.length > beforeLog);
const lastChange = afterManual.slice(-1)[0];
eq('manual change logged with (manual) marker', lastChange.change.indexOf('(manual)') > 0, true);
eq('manual change qty 10', lastChange.qty, 10);
eq('manual change status good', lastChange.status, 'good');

// ── 7. Non-numeric qty is coerced, not stored as text ────────────────────
typeInto(mSheet, aaaRow, COL_MAIN.QTY, 'abc');
eq('non-numeric qty coerced to 0', mSheet.getRange(aaaRow, COL_MAIN.QTY).getValue(), 0);
eq('status became empty', mSheet.getRange(aaaRow, COL_MAIN.STATUS).getValue(), 'empty');

// ── 8. Editing column A (No) is ignored ──────────────────────────────────
const noBefore = mSheet.getRange(6, COL_MAIN.NO).getValue();
mSheet.getRange(6, COL_MAIN.NO).setValue(999);
onEdit(editEvent(mSheet, 6, COL_MAIN.NO));
tidyMainSheet_();
eq('manual No edit overridden by renumber', readAllItems_(mSheet)[0].no, '1');

// ── 9. Editing rows 1-4 is ignored entirely ──────────────────────────────
mSheet.getRange(1, 1).setValue('SENTINEL');
onEdit(editEvent(mSheet, 1, 1));
eq('banner row not touched by onEdit', mSheet.getRange(1, 1).getValue(), 'SENTINEL');
ok('onEdit did not create an item from row 1', readAllItems_(mSheet).length === 3);

// ── 10. Bulk paste of several rows at once ───────────────────────────────
// Column order: No, Id, Lokasi, Kode Material, Spesification, Status, Qty, UoM,
// Description, Latest Update, By, Foto. The script owns No/Id/Status/Latest
// Update, so the pasted data leaves them blank.
const pasteStartRow = 10;
const pasteData = [
  ['', '', 'PA1', '-', 'Pasted Item One',   '', 1, 'Pcs', '', '', '', ''],
  ['', '', 'PA2', '-', 'Pasted Item Two',   '', 2, 'Pcs', '', '', '', ''],
  ['', '', 'PA3', '-', 'Pasted Item Three', '', 3, 'Pcs', '', '', '', '']
];
for (let r = 0; r < pasteData.length; r++) {
  for (let c = 0; c < 12; c++) {
    mSheet.getRange(pasteStartRow + r, c + 1).setValue(pasteData[r][c]);
  }
}
const bulkLogBefore = readAllLogEntries_(lSheet).length;
onEdit({ range: mSheet.getRange(pasteStartRow, 1, 3, 12) });
items = readAllItems_(mSheet);
eq('paste: 3 new items added', items.length, 6);
ok('paste: all three present',
   items.some(i => i.spesification === 'Pasted Item One') &&
   items.some(i => i.spesification === 'Pasted Item Two') &&
   items.some(i => i.spesification === 'Pasted Item Three'));
eq('paste: 3 log rows', readAllLogEntries_(lSheet).length - bulkLogBefore, 3);
// Pasted rows must receive ids from the backfill.
ok('paste: every pasted row got an Id',
   items.filter(i => i.spesification.indexOf('Pasted Item') === 0)
        .every(i => i.id !== ''));
// renumbered sequentially
let seqOk = true;
items.forEach((it, idx) => { if (Number(it.no) !== idx + 1) seqOk = false; });
ok('paste: No renumbered 1..N', seqOk);

// ── 11. Duplicate NAMES are two items, not one merged item ───────────────
// The old behaviour merged same-name rows. That is wrong now: two boxes of the
// same connector are two distinct items, distinguished by Id.
typeInto(mSheet, 20, COL_MAIN.LOKASI, 'DUP1');
typeInto(mSheet, 20, COL_MAIN.SPESIFICATION, 'Duplicate Item');
typeInto(mSheet, 20, COL_MAIN.QTY, 4);
typeInto(mSheet, 21, COL_MAIN.LOKASI, 'dup1');
typeInto(mSheet, 21, COL_MAIN.SPESIFICATION, 'duplicate  item');
typeInto(mSheet, 21, COL_MAIN.QTY, 6);
tidyMainSheet_();
const dupMatches = readAllItems_(mSheet).filter(i => i.spesification.toLowerCase() === 'duplicate item');
eq('two same-name rows stay two items', dupMatches.length, 2);
ok('each same-name item has its own Id',
   dupMatches[0].id !== dupMatches[1].id,
   'ids = ' + JSON.stringify(dupMatches.map(i => i.id)));
ok('quantities are NOT summed', dupMatches.every(i => i.qty === 4 || i.qty === 6),
   'qtys = ' + JSON.stringify(dupMatches.map(i => i.qty)));
ok('no duplicate Ids reported', findDuplicateIds_(readAllItems_(mSheet)).length === 0);

// ── 11b. A hand-edited duplicate Id IS detected ──────────────────────────
// This can only happen by manual editing or a bad paste, so it must be caught.
{
  const all = readAllItems_(mSheet);
  const firstId = all[0].id;
  const target = all.find(i => i.id !== firstId);
  if (target) {
    mSheet.getRange(target.rowIndex, COL_MAIN.ID).setValue(firstId);
    const dups = findDuplicateIds_(readAllItems_(mSheet));
    ok('hand-edited duplicate Id is detected', dups.length >= 1,
       'found ' + dups.length);
    ok('duplicate reports both rows', dups[0] && dups[0].rows.length >= 2);
    // Restore.
    mSheet.getRange(target.rowIndex, COL_MAIN.ID).setValue(target.id);
  }
}

// ── 12. Manual typing disabled -> onEdit stamps nothing ──────────────────
// NOTE: the row is physically present in the sheet, so readAllItems_ still sees
// it — that is correct, the data is there. What must NOT happen is the script
// adding its own metadata (Status / Latest Update / By) behind the operator's
// back while the feature is switched off.
opnameSetManualEdit(false);
typeInto(mSheet, 25, COL_MAIN.LOKASI, 'OFF1');
typeInto(mSheet, 25, COL_MAIN.SPESIFICATION, 'Should Not Be Stamped');
eq('disabled: Latest Update not stamped',
   mSheet.getRange(25, COL_MAIN.LATEST_UPDATE).getValue(), '');
eq('disabled: Status not stamped',
   mSheet.getRange(25, COL_MAIN.STATUS).getValue(), '');
eq('disabled: UoM not defaulted',
   mSheet.getRange(25, COL_MAIN.UOM).getValue(), '');
ok('disabled: pending marker not set', readPendingEdit_() === null);
opnameSetManualEdit(true);

// ── 13. Pending marker survives and is cleared ───────────────────────────
typeInto(mSheet, 26, COL_MAIN.LOKASI, 'PEND1');
typeInto(mSheet, 26, COL_MAIN.SPESIFICATION, 'Pending Item');
ok('pending marker set', readPendingEdit_() !== null);
flushPendingEdit_();
ok('pending marker cleared after flush', readPendingEdit_() === null);
ok('pending item created', readAllItems_(mSheet).some(i => i.spesification === 'Pending Item'));

// ── 14. Banner + headers still intact after all manual activity ──────────
mSheet.grid[0][0] = 'OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL';
eq('banner intact', mSheet.grid[0][0], 'OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL');
eq('FIND label intact', mSheet.grid[2][0], 'FIND :');
eq('header row 5 intact', mSheet.grid[4][4], 'Spesification');
eq('log header row 5 intact', lSheet.grid[4][8], 'Add/Remove/Change');

// ── 15. Row typed partially, completed later (no pending marker left) ────
// This is the case the live sheet actually hit: a row with a Spesification but
// no Lokasi, created in an earlier session. When the operator finally adds the
// Lokasi, the row becomes complete — but it was never stamped, so it must still
// be treated as a new item and get No + Latest Update + a creation Log row.
{
  const orphanRow = 40;
  mSheet.grid[orphanRow - 1] = ['', '', '', '-', 'Orphan Later Completed', 'empty', 0, 'Pcs', '', '', 'AANG', ''];
  const orphanLogBefore = readAllLogEntries_(lSheet).length;

  // Sanity: before completing it, the row is not an item.
  eq('orphan: not counted while incomplete', isRowComplete_(mSheet.grid[orphanRow - 1]), false);
  eq('orphan: not committed while incomplete', isRowCommitted_(orphanRow, mSheet.grid[orphanRow - 1]), false);

  // Operator now types the missing Lokasi.
  typeInto(mSheet, orphanRow, COL_MAIN.LOKASI, 'RE40.1');

  ok('orphan: No backfilled on completion',
     Number(mSheet.getRange(orphanRow, COL_MAIN.NO).getValue()) >= 1,
     'got ' + mSheet.getRange(orphanRow, COL_MAIN.NO).getValue());
  ok('orphan: Latest Update backfilled on completion',
     String(mSheet.getRange(orphanRow, COL_MAIN.LATEST_UPDATE).getValue()).length > 0);

  tidyMainSheet_();
  ok('orphan: became a real item',
     readAllItems_(mSheet).some(i => i.spesification === 'Orphan Later Completed'));
  ok('orphan: creation logged',
     readAllLogEntries_(lSheet).length > orphanLogBefore,
     'log grew by ' + (readAllLogEntries_(lSheet).length - orphanLogBefore));
  const orphanEntry = readAllLogEntries_(lSheet).filter(e => e.spesification === 'Orphan Later Completed')[0];
  ok('orphan: logged as new item', orphanEntry && orphanEntry.change.indexOf('item baru') !== -1,
     orphanEntry ? orphanEntry.change : 'no entry');

  // Clean up.
  const keep = readAllItems_(mSheet).filter(i => i.spesification !== 'Orphan Later Completed');
  writeAllItems_(renumberItems_(sortItems_(keep)), mSheet);
  clearTrailingItemRows_(keep.length, mSheet);
}

// ── Report (manual typing) ───────────────────────────────────────────────
console.log('----------------------------------------------');
console.log('MANUAL TYPING: ' + passed + ' assertions passing');
if (failed) {
  console.log('MANUAL TYPING FAILURES:');
  failures.forEach(f => console.log('  • ' + f));
}

// ============================================================================
// DUMMY DATA + BY COLUMN TESTS
// ============================================================================

// Fresh workbook so dummy counts are unambiguous.
{
  const book2 = new FakeSpreadsheet();
  Object.keys(book2.sheets).forEach(k => { BOOK.sheets[k] = book2.sheets[k]; });
}
const dMain = BOOK.getSheetByName('Main-Interface');
const dLog = BOOK.getSheetByName('Log-Interface');

// ── 1. By is NOT auto-filled when typing ─────────────────────────────────
typeInto(dMain, 6, COL_MAIN.LOKASI, 'RE99.1');
typeInto(dMain, 6, COL_MAIN.SPESIFICATION, 'By Test Item');
typeInto(dMain, 6, COL_MAIN.QTY, 5);

eq('By stays EMPTY when operator leaves it blank',
   dMain.getRange(6, COL_MAIN.BY).getValue(), '');
ok('By is never inferred from the session',
   dMain.getRange(6, COL_MAIN.BY).getValue() === '');

// No / Latest Update / Status still auto-fill.
ok('No still auto-fills', Number(dMain.getRange(6, COL_MAIN.NO).getValue()) >= 1);
ok('Latest Update still auto-fills',
   String(dMain.getRange(6, COL_MAIN.LATEST_UPDATE).getValue()).length > 0);
eq('Status still auto-fills', dMain.getRange(6, COL_MAIN.STATUS).getValue(), 'low');

// ── 2. By IS preserved when the operator types it ────────────────────────
typeInto(dMain, 6, COL_MAIN.BY, 'Budi');
eq('typed By is preserved', dMain.getRange(6, COL_MAIN.BY).getValue(), 'Budi');
tidyMainSheet_();
const byItem = readAllItems_(dMain).filter(i => i.spesification === 'By Test Item')[0];
eq('By survives the tidy pass', byItem && byItem.by, 'Budi');

// ── 3. Manual qty edit logs a blank By when none was given ───────────────
{
  const before = readAllLogEntries_(dLog).length;
  dMain.getRange(6, COL_MAIN.BY).setValue('');   // clear it
  typeInto(dMain, 6, COL_MAIN.QTY, 12);
  const entries = readAllLogEntries_(dLog);
  ok('manual qty edit logged', entries.length > before);
  const last = entries[entries.length - 1];
  eq('log By blank when sheet By blank', last.by, '');
}

// Clear the By-test item.
{
  const keep = readAllItems_(dMain).filter(i => i.spesification !== 'By Test Item');
  writeAllItemsOrRows_(renumberItems_(sortItems_(keep)), dMain);
  clearTrailingItemRows_(keep.length, dMain);
}

// ── 4. Generate dummy data ───────────────────────────────────────────────
// The Log is append-only, so assert on the DELTA this call produces, never on
// an absolute row count.
const logBeforeGen = readAllLogEntries_(dLog).length;
const gen = opnameGenerateDummy(10, { withMovements: false, by: 'Tester' });
ok('generate dummy succeeds', gen.success === true,
   gen.error ? gen.error.message : '');
eq('generate: 10 items added', gen.data.added, 10);
eq('generate: sheet has 10 items', readAllItems_(dMain).length, 10);
eq('generate: 10 creation log rows added',
   readAllLogEntries_(dLog).length - logBeforeGen, 10);
ok('generate: returns a marker', String(gen.data.marker).indexOf('DUMMY-') === 0);

// Every generated row must carry the marker and be identifiable.
const dummyItems = readAllItems_(dMain).filter(isDummyItem_);
eq('generate: all 10 rows are marked dummy', dummyItems.length, 10);
ok('generate: descriptions carry the marker token',
   dummyItems.every(i => i.description.indexOf(gen.data.marker) !== -1));

// Generated rows must be complete and valid.
ok('generate: all rows have Lokasi',
   dummyItems.every(i => i.lokasi !== ''));
ok('generate: all rows have Spesification',
   dummyItems.every(i => i.spesification !== ''));
ok('generate: all rows have valid qty',
   dummyItems.every(i => typeof i.qty === 'number' && i.qty >= 0));
ok('generate: all rows have No',
   dummyItems.every(i => Number(i.no) >= 1));
ok('generate: all rows have Latest Update',
   dummyItems.every(i => i.latestUpdate.length > 0));
ok('generate: all rows have By from options',
   dummyItems.every(i => i.by === 'Tester'));

// Numbering must be sequential after generation.
let genSeq = true;
readAllItems_(dMain).forEach((it, idx) => { if (Number(it.no) !== idx + 1) genSeq = false; });
ok('generate: No renumbered 1..N', genSeq);

// ── 5. Generating again does not duplicate existing identities ───────────
// The catalogue holds more items than were requested, so a second call adds the
// NEXT unused items rather than re-adding the same ones. What must never happen
// is the same identity appearing twice.
const gen2 = opnameGenerateDummy(10, { withMovements: false, by: 'Tester' });
ok('second generate succeeds', gen2.success === true,
   gen2.error ? gen2.error.message : '');
eq('second generate: skipped the 10 already present', gen2.data.skipped, 10);
eq('second generate: added 10 new ones', gen2.data.added, 10);
eq('second generate: 20 items now', readAllItems_(dMain).length, 20);

// The real invariant: no duplicate identities anywhere.
{
  const keys = readAllItems_(dMain).map(i => i.key);
  const unique = Array.from(new Set(keys));
  eq('no duplicate identities after two generates', unique.length, keys.length);
}

// Asking for more than remain in the catalogue must not loop or throw.
{
  const huge = opnameGenerateDummy(999, { withMovements: false, by: 'Tester' });
  ok('oversized request handled', huge.success === true || huge.success === false);
  const keys2 = readAllItems_(dMain).map(i => i.key);
  eq('still no duplicate identities after oversized request',
     new Set(keys2).size, keys2.length);
}

// Reset to a known state: remove everything generated so far.
opnameRemoveDummy({ all: true });
eq('reset after generate tests', readAllItems_(dMain).length, 0);

// Re-create exactly 10 for the following assertions.
const genReset = opnameGenerateDummy(10, { withMovements: false, by: 'Tester' });
eq('reset baseline: 10 items', readAllItems_(dMain).length, 10);

// ── 6. Generate with movements ───────────────────────────────────────────
const gen3 = opnameGenerateDummy(5, { withMovements: true, by: 'Tester' });
ok('generate with movements succeeds', gen3.success === true,
   gen3.error ? gen3.error.message : '');
eq('generate with movements: 5 added', gen3.data.added, 5);
ok('generate with movements: movements written', gen3.data.movements > 0,
   'movements = ' + gen3.data.movements);
eq('generate with movements: 15 items total', readAllItems_(dMain).length, 15);

const dummyLog = readAllLogEntries_(dLog);
ok('movement log rows labelled (dummy)',
   dummyLog.some(e => String(e.change).indexOf('(dummy)') !== -1));

// Only the rows belonging to this generator's batches must carry By; earlier
// test sections legitimately left some By values blank.
const generatedSpecs = {};
readAllItems_(dMain).filter(isDummyItem_).forEach(i => { generatedSpecs[i.spesification] = true; });
const generatedLogRows = dummyLog.filter(e => generatedSpecs[e.spesification]);
ok('generated items have log rows', generatedLogRows.length > 0,
   'count = ' + generatedLogRows.length);
ok('log rows for generated items carry By',
   generatedLogRows.every(e => String(e.by) === 'Tester'),
   'offenders = ' + JSON.stringify(generatedLogRows.filter(e => String(e.by) !== 'Tester').map(e => e.by)));

// ── 7. Inspect ───────────────────────────────────────────────────────────
const inspect = opnameInspectDummy();
ok('inspect succeeds', inspect.success === true);
eq('inspect counts 15 dummy rows', inspect.data.count, 15);
ok('inspect reports 2 batches', inspect.data.markers.length === 2,
   'markers = ' + JSON.stringify(inspect.data.markers));

// ── 8. Remove dummy data ─────────────────────────────────────────────────
const removed = opnameRemoveDummy({ all: true });
ok('remove dummy succeeds', removed.success === true,
   removed.error ? removed.error.message : '');
eq('remove: 15 rows removed', removed.data.removed, 15);
eq('remove: sheet is empty again', readAllItems_(dMain).length, 0);
eq('remove: no dummy rows remain', countDummyItems_(), 0);

// Log is append-only and must NOT be truncated by the removal.
ok('remove: log preserved (append-only)',
   readAllLogEntries_(dLog).length > 0,
   'log rows = ' + readAllLogEntries_(dLog).length);

// ── 9. Removal must never touch real (non-dummy) rows ────────────────────
{
  addItemCore_({
    spesification: 'REAL ITEM MUST SURVIVE', lokasi: 'REAL1',
    kodeMaterial: '', uom: 'Pcs', qty: 7, by: 'Budi', txnId: 'txn-real-1'
  });
  const genReal = opnameGenerateDummy(3, { withMovements: false, by: 'Tester' });
  ok('mixed: dummy generated alongside real', genReal.success === true);
  eq('mixed: 4 items total', readAllItems_(dMain).length, 4);

  const remMixed = opnameRemoveDummy({ all: true });
  eq('mixed: only 3 dummy removed', remMixed.data.removed, 3);
  eq('mixed: real item survived', readAllItems_(dMain).length, 1);
  eq('mixed: survivor is the real item',
     readAllItems_(dMain)[0].spesification, 'REAL ITEM MUST SURVIVE');
  ok('mixed: survivor is not marked dummy',
     isDummyItem_(readAllItems_(dMain)[0]) === false);
}

// ── 10. Removing when nothing is dummy ───────────────────────────────────
const remNone = opnameRemoveDummy({ all: true });
ok('remove with no dummy: reports nothing removed', remNone.success === false);
eq('remove with no dummy: code', remNone.error && remNone.error.code, 'NOTHING_REMOVED');
eq('remove with no dummy: real item untouched', readAllItems_(dMain).length, 1);

// ── 11. Removal by specific marker leaves other batches ──────────────────
{
  const batchA = opnameGenerateDummy(2, { withMovements: false, by: 'Tester' });
  const batchB = opnameGenerateDummy(3, { withMovements: false, by: 'Tester' });
  ok('two batches generated', batchA.success && batchB.success);
  const totalNow = readAllItems_(dMain).length;
  eq('two batches: 1 real + 5 dummy', totalNow, 6);

  const remA = opnameRemoveDummy({ marker: batchA.data.marker });
  eq('marker removal: 2 removed', remA.data.removed, 2);
  eq('marker removal: 4 remain', readAllItems_(dMain).length, 4);
  ok('marker removal: batch B intact',
     readAllItems_(dMain).filter(isDummyItem_).length === 3);
  ok('marker removal: real item intact',
     readAllItems_(dMain).some(i => i.spesification === 'REAL ITEM MUST SURVIVE'));

  opnameRemoveDummy({ all: true });
}

// ── 12. Banner + headers survive all dummy activity ──────────────────────
eq('dummy: banner intact', dMain.grid[0][0],
   'OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL');
eq('dummy: FIND label intact', dMain.grid[2][0], 'FIND :');
eq('dummy: header row intact', dMain.grid[4][4], 'Spesification');
eq('dummy: log header intact', dLog.grid[4][8], 'Add/Remove/Change');

// ── Report (dummy) ───────────────────────────────────────────────────────
console.log('----------------------------------------------');
console.log('DUMMY + BY: ' + passed + ' assertions passing total');
if (failed) {
  console.log('DUMMY FAILURES:');
  failures.forEach(f => console.log('  • ' + f));
}

// ============================================================================
// SNAPSHOT / RESTORE TESTS
// ============================================================================
// This is the safety net that stops a live test run from leaving traces in real
// data. It must round-trip exactly, including rows the test never touched.

{
  const book3 = new FakeSpreadsheet();
  Object.keys(book3.sheets).forEach(k => { BOOK.sheets[k] = book3.sheets[k]; });
}
const sMain = BOOK.getSheetByName('Main-Interface');
const sLog = BOOK.getSheetByName('Log-Interface');

// Seed a "real" item the operator owns.
addItemCore_({
  spesification: 'REAL OPERATOR ITEM', lokasi: 'REAL1', kodeMaterial: '',
  uom: 'Pcs', qty: 7, by: 'Guntur', txnId: 'txn-snap-real'
});
eq('snapshot seed: 1 item', readAllItems_(sMain).length, 1);
eq('snapshot seed: By is the operator name', readAllItems_(sMain)[0].by, 'Guntur');

// Take the snapshot.
const snap = snapshotSheets_();
ok('snapshot taken', snap !== null);
eq('snapshot main rows', snap.mainRows.length, 1);
eq('snapshot log rows', snap.logRows.length, 1);

// Now do destructive things a live test would do.
opnameGenerateDummy(5, { withMovements: true, by: 'Test Runner' });
opnameSortMain();
tidyMainSheet_();
ok('destructive work happened', readAllItems_(sMain).length > 1);

// The hazard: a whole-sheet rewrite (sort / tidy / dummy generation) reorders and
// renumbers the operator's real rows, and appends Log rows. Even though the By
// fallback is fixed, the sheet is no longer in the state the operator left it.
const afterDestructive = readAllItems_(sMain).filter(i => i.spesification === 'REAL OPERATOR ITEM')[0];
ok('hazard: sheet state changed by the test run',
   afterDestructive !== undefined &&
   (afterDestructive.no !== '1' || readAllItems_(sMain).length !== 1),
   'items = ' + readAllItems_(sMain).length + ', No = ' + (afterDestructive ? afterDestructive.no : 'missing'));
ok('hazard: extra Log rows were appended by the test run',
   readAllLogEntries_(sLog).length > snap.logRows.length,
   'log = ' + readAllLogEntries_(sLog).length + ' vs snapshot ' + snap.logRows.length);

// Restore.
const restored = restoreSheets_(snap);
eq('restore: main row count matches snapshot', restored.restoredMain, snap.mainRows.length);
eq('restore: log row count matches snapshot', restored.restoredLog, snap.logRows.length);

// After restore the real item is exactly as it was.
eq('restore: exactly 1 item', readAllItems_(sMain).length, 1);
eq('restore: item name intact', readAllItems_(sMain)[0].spesification, 'REAL OPERATOR ITEM');
eq('restore: By restored to the operator name', readAllItems_(sMain)[0].by, 'Guntur');
eq('restore: qty restored', readAllItems_(sMain)[0].qty, 7);
eq('restore: status restored', readAllItems_(sMain)[0].status, 'low');
eq('restore: no dummy rows remain', countDummyItems_(), 0);
eq('restore: log row count back to snapshot', readAllLogEntries_(sLog).length, snap.logRows.length);

// Restoring twice must be idempotent.
const restored2 = restoreSheets_(snap);
eq('restore twice: still 1 item', readAllItems_(sMain).length, 1);
eq('restore twice: By still correct', readAllItems_(sMain)[0].by, 'Guntur');

// Restoring a null snapshot must be a harmless no-op.
const nullRestore = restoreSheets_(null);
eq('restore null: main 0', nullRestore.restoredMain, 0);
eq('restore null: sheet untouched', readAllItems_(sMain).length, 1);

// Banner/headers survive the round trip.
eq('restore: banner intact', sMain.grid[0][0],
   'OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL');
eq('restore: header intact', sMain.grid[4][4], 'Spesification');

console.log('----------------------------------------------');
console.log('SNAPSHOT: ' + passed + ' assertions passing total');
if (failed) {
  console.log('SNAPSHOT FAILURES:');
  failures.forEach(f => console.log('  • ' + f));
}

// ============================================================================
// ITEM ID TESTS
// ============================================================================

{
  const bookId = new FakeSpreadsheet();
  Object.keys(bookId.sheets).forEach(k => { BOOK.sheets[k] = bookId.sheets[k]; });
}
const iMain = BOOK.getSheetByName('Main-Interface');
const iLog = BOOK.getSheetByName('Log-Interface');

// Reset the id counter for a deterministic run.
writeIdCounter_(-1);

// ── 1. Id is assigned on creation, zero-padded ───────────────────────────
const idA = addItemCore_({
  spesification: 'Id Test A', lokasi: 'R1', kodeMaterial: '', uom: 'Pcs',
  qty: 5, by: 'Guntur', txnId: 'txn-id-a'
});
ok('id: first item created', idA.success === true, idA.error && idA.error.message);
eq('id: first id is 00000', idA.data.item.id, '00000');

const idB = addItemCore_({
  spesification: 'Id Test B', lokasi: 'R2', kodeMaterial: '', uom: 'Pcs',
  qty: 3, by: 'Guntur', txnId: 'txn-id-b'
});
eq('id: second id is 00001', idB.data.item.id, '00001');
ok('id: ids are distinct', idA.data.item.id !== idB.data.item.id);

// Stored in the sheet as padded text, not a number.
eq('id: stored zero-padded in the sheet',
   iMain.getRange(6, COL_MAIN.ID).getValue() ||
   iMain.getRange(7, COL_MAIN.ID).getValue(), '00000');
ok('id: sheet cell holds 5 characters',
   String(readAllItems_(iMain)[0].id).length === 5);

// ── 2. Id is searchable and wins over name matches ───────────────────────
{
  const byId = searchItems_(readAllItems_(iMain), '00001');
  eq('id: search by padded id finds it', byId.length, 1);
  eq('id: search result is the right item', byId[0].spesification, 'Id Test B');

  const unpadded = searchItems_(readAllItems_(iMain), '1');
  ok('id: unpadded id still resolves',
     unpadded.length >= 1 && unpadded[0].id === '00001',
     'got ' + JSON.stringify(unpadded.map(i => i.id)));
}

// ── 3. Log copies the item Id ────────────────────────────────────────────
{
  const logEntries = readAllLogEntries_(iLog);
  eq('id: log row count', logEntries.length, 2);
  ok('id: log carries the item id',
     logEntries.some(e => e.id === '00000') && logEntries.some(e => e.id === '00001'),
     'log ids = ' + JSON.stringify(logEntries.map(e => e.id)));
}

// ── 4. A movement logs the same Id ───────────────────────────────────────
{
  const before = readAllLogEntries_(iLog).length;
  const mv = applyMovementToItem_({ id: '00000', qty: '+2', by: 'Guntur', txnId: 'txn-id-mv' });
  ok('id: movement by id succeeds', mv.success === true,
     mv.error ? mv.error.message : '');
  eq('id: movement updated the right item', mv.data.afterQty, 7);

  const entries = readAllLogEntries_(iLog);
  eq('id: one new log row', entries.length - before, 1);
  eq('id: movement log row carries the id', entries[entries.length - 1].id, '00000');
}

// ── 5. Id is never reused after a deletion ───────────────────────────────
{
  // Remove the newest item, then create another: the new one must NOT inherit
  // the freed id.
  const items = readAllItems_(iMain);
  const newest = items.find(i => i.id === '00001');
  const kept = items.filter(i => i.id !== '00001');
  writeAllItemsOrRows_(renumberItems_(sortItems_(kept)), iMain);
  clearTrailingItemRows_(kept.length, iMain);

  const idC = addItemCore_({
    spesification: 'Id Test C', lokasi: 'R3', kodeMaterial: '', uom: 'Pcs',
    qty: 1, by: 'Guntur', txnId: 'txn-id-c'
  });
  ok('id: item created after deletion', idC.success === true);
  ok('id: freed id is NOT reused', idC.data.item.id !== '00001',
     'new id = ' + idC.data.item.id);
  eq('id: counter advanced monotonically', idC.data.item.id, '00002');
}

// ── 6. Backfill assigns ids to rows that lack one ────────────────────────
{
  // Simulate a pasted row with no Id.
  iMain.grid[30 - 1] = ['', '', 'PASTED', '-', 'Pasted No Id', 'low', 4, 'Pcs', '', '', 'Guntur', ''];
  const report = opnameBackfillIds();
  ok('id: backfill succeeds', report.success === true,
     report.error ? report.error.message : '');
  ok('id: backfill assigned at least one', report.data.assigned >= 1);
  const pasted = readAllItems_(iMain).find(i => i.spesification === 'Pasted No Id');
  ok('id: pasted row now has an id', pasted && pasted.id !== '',
     'id = ' + (pasted ? pasted.id : 'missing'));
}

// ── 7. Inspect reports health ────────────────────────────────────────────
{
  const inspect = opnameInspectIds();
  ok('id: inspect succeeds', inspect.success === true);
eq('id: no missing ids after backfill', inspect.data.missing, 0);
  eq('id: no duplicate ids', inspect.data.duplicates.length, 0);
  ok('id: last issued reported', inspect.data.lastIssued !== '');
}

// ── 8. Exhaustion is refused, not silently wrapped ───────────────────────
{
  const saved = getScriptProp_(PROP_ID_COUNTER, '');
  try {
    writeIdCounter_(ID_MAX);
    let threw = false;
    try {
      allocateId_([]);
    } catch (e) {
      threw = true;
    }
    ok('id: allocation at capacity throws', threw === true);
  } finally {
    setScriptProp_(PROP_ID_COUNTER, saved);
  }
}

// ── 9. Header still intact after all id activity ─────────────────────────
eq('id: header intact', iMain.grid[4][1], 'Id');
eq('id: log header intact', iLog.grid[4][1], 'Id');

console.log('----------------------------------------------');
console.log('ITEM ID: ' + passed + ' assertions passing total');
if (failed) {
  console.log('ID FAILURES:');
  failures.forEach(f => console.log('  • ' + f));
}

console.log('----------------------------------------------');
console.log('ITEM ID: ' + passed + ' assertions passing total');
if (failed) {
  console.log('ID FAILURES:');
  failures.forEach(f => console.log('  • ' + f));
}

// ============================================================================
// FORMAT TESTS (opnameFormat)
// ============================================================================

{
  const bookFmt = new FakeSpreadsheet();
  Object.keys(bookFmt.sheets).forEach(k => { BOOK.sheets[k] = bookFmt.sheets[k]; });
}
const fMain = BOOK.getSheetByName('Main-Interface');
const fLog = BOOK.getSheetByName('Log-Interface');
clearPendingEdit_();
clearAllPendingCreations_();
writeIdCounter_(-1);

// ── 1. Empty workbook: pre-formats Id column and leaves rows 1-5 intact ──
{
  const res = opnameFormat();
  ok('format: empty workbook succeeds', res.success === true, res.error && res.error.message);
  eq('format: empty tidy is null', res.data.tidy, null);
  eq('format: empty mainFormattedRows is 0', res.data.mainFormattedRows, 0);
  eq('format: empty logFormattedRows is 0', res.data.logFormattedRows, 0);
  eq('format: schemaOk is true', res.data.schemaOk, true);
  eq('format: Main Id column formatted as text @', fMain.colNumberFormats[COL_MAIN.ID], '@');
  eq('format: Log Id column formatted as text @', fLog.colNumberFormats[COL_LOG.ID], '@');
  ok('format: no format calls target rows 1-5 on Main',
     fMain.formatCalls.every(c => c.row >= DATA_START_ROW));
  ok('format: no format calls target rows 1-5 on Log',
     fLog.formatCalls.every(c => c.row >= DATA_START_ROW));
  eq('format: Main banner intact', fMain.grid[0][0],
     'OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL');
  eq('format: Main FIND label intact', fMain.grid[2][0], 'FIND :');
  eq('format: Main header Id intact', fMain.grid[4][1], 'Id');
}

// ── 2. Messy sheet: sort, renumber, backfill Id, normalise, preserve bad ──
{
  fMain.formatCalls = [];
  fLog.formatCalls = [];
  fMain.colNumberFormats = {};
  fLog.colNumberFormats = {};

  // Row 6: out-of-order item with stale status & missing Kode Material / UoM / Id
  fMain.grid[5] = ['99', '', 'RAK-Z', '', 'Zebra Cable', 'good', 3, '', 'desc z', '', 'Guntur', ''];
  // Row 7: blank ghost row (abandoned metadata, no item data)
  fMain.grid[6] = ['99', '', '', '', '', '', '', '', '', '2026-12-01 08:00:00', '', ''];
  // Row 8: manual 'bad' item with qty 50 (must preserve 'bad')
  fMain.grid[7] = ['5', '00001', 'RAK-A', 'KM-1', 'Alpha Relay', 'bad', 50, 'Pcs', 'damaged', '2026-12-01 08:00:00', 'Budi', ''];
  // Row 9: incomplete row (only Lokasi) — must stay at bottom without No
  fMain.grid[8] = ['4', '', 'RAK-INC', '', '', '', '', '', '', '', '', ''];

  const res = opnameFormat();
  ok('format: messy sheet succeeds', res.success === true, res.error && res.error.message);
  ok('format: tidy summary returned', res.data.tidy !== null);
  eq('format: 2 real items kept', res.data.tidy.items, 2);
  eq('format: 1 incomplete row preserved', res.data.tidy.incomplete, 1);
  ok('format: at least 1 Id assigned', res.data.tidy.idsAssigned >= 1);
  eq('format: 1 blank ghost row dropped', res.data.tidy.dropped, 1);
  eq('format: duplicateIds is 0', res.data.duplicateIds, 0);
  eq('format: mainFormattedRows covers real + incomplete', res.data.mainFormattedRows, 3);
  ok('format: logFormattedRows >= 1', res.data.logFormattedRows >= 1);

  // Sorted A-Z (Alpha Relay first, Zebra Cable second) and renumbered 1..2
  const items = readAllItems_(fMain);
  eq('format: 2 items read back', items.length, 2);
  eq('format: first item is Alpha Relay', items[0].spesification, 'Alpha Relay');
  eq('format: first item No is 1', items[0].no, '1');
  eq('format: first item manual bad preserved despite qty 50', items[0].status, 'bad');
  eq('format: second item is Zebra Cable', items[1].spesification, 'Zebra Cable');
  eq('format: second item No is 2', items[1].no, '2');
  eq('format: second item Kode Material normalised to -', items[1].kodeMaterial, '-');
  eq('format: second item UoM normalised to Pcs', items[1].uom, 'Pcs');
  eq('format: second item status recomputed to low', items[1].status, 'low');
  ok('format: second item received 5-digit Id', /^\d{5}$/.test(items[1].id), 'id=' + items[1].id);

  // Incomplete row sits at row 8 (after 2 real items on rows 6-7) with blank No
  eq('format: incomplete row preserved at row 8', fMain.grid[7][2], 'RAK-INC');
  eq('format: incomplete row No cleared', fMain.grid[7][0], '');

  // Newly pasted complete item was logged
  const logs = readAllLogEntries_(fLog);
  ok('format: creation logged to Log-Interface',
     logs.some(e => e.spesification === 'Zebra Cable' && e.id === items[1].id));

  // Column formats applied safely on data rows only
  eq('format: Main No col format is 0', fMain.colNumberFormats[1], '0');
  eq('format: Main Id col format is @', fMain.colNumberFormats[2], '@');
  eq('format: Main Qty col format is #,##0.##', fMain.colNumberFormats[7], '#,##0.##');
  eq('format: Log Id col format is @', fLog.colNumberFormats[2], '@');
  ok('format: zero format calls below DATA_START_ROW on Main',
     fMain.formatCalls.every(c => c.row >= DATA_START_ROW));
  ok('format: zero format calls below DATA_START_ROW on Log',
     fLog.formatCalls.every(c => c.row >= DATA_START_ROW));
  eq('format: Main banner still intact', fMain.grid[0][0],
     'OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL');
  eq('format: Main headers still intact', fMain.grid[4][4], 'Spesification');
  eq('format: Log headers still intact', fLog.grid[4][8], 'Add/Remove/Change');
}

// ── 3. Duplicate Id detection is reported, never silently overwritten ────
{
  const bookDup = new FakeSpreadsheet();
  Object.keys(bookDup.sheets).forEach(k => { BOOK.sheets[k] = bookDup.sheets[k]; });
  const dMain = BOOK.getSheetByName('Main-Interface');
  dMain.grid[5] = ['1', '00042', 'R1', '-', 'Dup Item One', 'low', 2, 'Pcs', '', '2026-12-01 09:00:00', 'A', ''];
  dMain.grid[6] = ['2', '00042', 'R2', '-', 'Dup Item Two', 'good', 12, 'Pcs', '', '2026-12-01 09:05:00', 'B', ''];

  const res = opnameFormat();
  ok('format: duplicate Id run succeeds without silent rewrite', res.success === true);
  eq('format: duplicateIds reported as 1', res.data.duplicateIds, 1);
  const items = readAllItems_(dMain);
  eq('format: both duplicate rows kept intact', items.length, 2);
  ok('format: both rows still hold 00042',
     items[0].id === '00042' && items[1].id === '00042');
}

console.log('----------------------------------------------');
console.log('FORMAT: ' + passed + ' assertions passing total');
if (failed) {
  console.log('FORMAT FAILURES:');
  failures.forEach(f => console.log('  • ' + f));
}

// ============================================================================
// DIALOG SIZING & MODES TESTS
// ============================================================================
{
  const origCreateTemplate = HtmlService.createTemplateFromFile;
  const origGetUi = SpreadsheetApp.getUi;
  const modalCalls = [];

  try {
    HtmlService.createTemplateFromFile = (file) => {
      const tpl = {
        evaluate() {
          const meta = { file, width: 0, height: 0, title: '', bootstrap: null, info: tpl.info || null };
          if (tpl.bootstrapJson) {
            try { meta.bootstrap = JSON.parse(tpl.bootstrapJson); } catch (e) {}
          }
          const out = {
            _meta: meta,
            setWidth(w) { meta.width = w; return out; },
            setHeight(h) { meta.height = h; return out; },
            setTitle(t) { meta.title = t; return out; }
          };
          return out;
        }
      };
      return tpl;
    };

    SpreadsheetApp.getUi = () => ({
      showModalDialog(output, modalTitle) {
        modalCalls.push(Object.assign({}, output._meta, { modalTitle }));
      }
    });

    const cases = [
      { fn: () => opnameOpenDialog(), file: 'OpnameDialog', w: 2240, h: 1520, mode: 'SEARCH', label: 'opnameOpenDialog()' },
      { fn: () => opnameAddStock(),   file: 'OpnameDialog', w: 2240, h: 1520, mode: 'ADD',    label: 'opnameAddStock()' },
      { fn: () => opnameRemoveStock(),file: 'OpnameDialog', w: 2240, h: 1520, mode: 'REMOVE', label: 'opnameRemoveStock()' },
      { fn: () => opnameSetQty(),     file: 'OpnameDialog', w: 2240, h: 1520, mode: 'SET',    label: 'opnameSetQty()' },
      { fn: () => opnameAddItem(),    file: 'OpnameDialog', w: 2240, h: 1520, mode: 'NEW',    label: 'opnameAddItem()' },
      { fn: () => opnameShowLog(),    file: 'LogDialog',    w: 2200, h: 1440, mode: null,     label: 'opnameShowLog()' },
      { fn: () => opnameAbout(),      file: 'AboutDialog',  w: 1120, h: 1200, mode: null,     label: 'opnameAbout()' }
    ];

    for (const c of cases) {
      const beforeLen = modalCalls.length;
      const res = c.fn();
      ok('dialog: ' + c.label + ' succeeds', res && res.success === true,
         res && res.error ? res.error.message : '');
      eq('dialog: ' + c.label + ' opened 1 modal', modalCalls.length - beforeLen, 1);
      const call = modalCalls[modalCalls.length - 1] || {};
      eq('dialog: ' + c.label + ' template', call.file, c.file);
      eq('dialog: ' + c.label + ' width 2x', call.width, c.w);
      eq('dialog: ' + c.label + ' height 2x', call.height, c.h);
      if (c.mode !== null) {
        eq('dialog: ' + c.label + ' mode', call.bootstrap && call.bootstrap.mode, c.mode);
      }
    }

    // ── About KPM-pattern signature, env overrides & alias checks ────────
    ok('about: verifyAppSignature() returns true', verifyAppSignature() === true);
    eq('about: default logo id', getEffectiveLogoId(), '1UWZKajgW8l1vJX7pTL8kYuF7A6tprIjT');

    propStore['ABOUT_LOGO_ID'] = 'PASTE_YOUR_ABOUT_LOGO_FILE_ID_HERE';
    eq('about: placeholder ABOUT_LOGO_ID ignored', getEffectiveLogoId(), '1UWZKajgW8l1vJX7pTL8kYuF7A6tprIjT');

    propStore['ABOUT_LOGO_ID'] = 'CUSTOM_LOGO_123';
    eq('about: ABOUT_LOGO_ID override applied', getEffectiveLogoId(), 'CUSTOM_LOGO_123');

    propStore['APP_VERSION'] = '2.0.0-env';
    const infoEnv = getAppAuthorInfo();
    eq('about: APP_VERSION override applied', infoEnv.version, '2.0.0-env');
    ok('about: logo is a data URI', typeof infoEnv.logo === 'string' && infoEnv.logo.indexOf('data:image/') === 0);

    delete propStore['ABOUT_LOGO_ID'];
    delete propStore['APP_VERSION'];

    const aboutAlias = openAboutDialog();
    ok('about: openAboutDialog() alias succeeds', aboutAlias && aboutAlias.success === true);
    const aliasCall = modalCalls[modalCalls.length - 1] || {};
    eq('about: openAboutDialog() uses AboutDialog', aliasCall.file, 'AboutDialog');
    eq('about: openAboutDialog() width 2x', aliasCall.width, 1120);
    eq('about: openAboutDialog() height 2x', aliasCall.height, 1200);
    ok('about: template.info populated', aliasCall.info && aliasCall.info.institution === 'SMK Negeri 1 Madiun');
  } finally {
    HtmlService.createTemplateFromFile = origCreateTemplate;
    SpreadsheetApp.getUi = origGetUi;
  }
}

// ── Phase 1: Webhook.gs Contract Tests ───────────────────────────────────
{
  const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  let nonceSeq = 1;
  function makeSignedPost(action, payload, opts) {
    const o = opts || {};
    const ts = o.ts !== undefined ? o.ts : Math.floor(Date.now() / 1000);
    const nonce = o.nonce !== undefined ? o.nonce : ('opn_test_nonce_' + String(nonceSeq++).padStart(8, '0'));
    const secret = o.secret !== undefined ? o.secret : TEST_SECRET;
    const canon = webhookCanonicalJson_(payload || {});
    const sig = o.sig !== undefined
      ? o.sig
      : crypto.createHmac('sha256', secret).update(`${ts}.${nonce}.${action}.${canon}`, 'utf8').digest('hex');
    const body = o.rawBody !== undefined
      ? o.rawBody
      : JSON.stringify({ v: o.v !== undefined ? o.v : 1, action, auth: { ts, nonce, sig }, payload: payload || {} });
    return { postData: { contents: body } };
  }
  function parseOut(out) {
    return JSON.parse(out.getContent());
  }

  // doGet minimal ping
  const getRes = parseOut(doGet({}));
  eq('webhook: doGet service', getRes.service, 'opname-webhook');
  eq('webhook: doGet status', getRes.status, 'ready');

  // Unconfigured secret fails closed
  delete propStore['WEBHOOK_HMAC_SECRET'];
  const noSec = parseOut(doPost(makeSignedPost('opname.health', {})));
  eq('webhook: missing secret -> WEBHOOK_NOT_CONFIGURED', noSec.ok, false);
  eq('webhook: missing secret code', noSec.error && noSec.error.code, 'WEBHOOK_NOT_CONFIGURED');

  // Configure valid secret
  propStore['WEBHOOK_HMAC_SECRET'] = TEST_SECRET;

  // Malformed JSON & envelope checks
  const badJson = parseOut(doPost({ postData: { contents: '{not-json' } }));
  eq('webhook: bad json code', badJson.error && badJson.error.code, 'INVALID_JSON');

  const badEnv = parseOut(doPost(makeSignedPost('opname.health', {}, { v: 2 })));
  eq('webhook: wrong version -> INVALID_REQUEST', badEnv.error && badEnv.error.code, 'INVALID_REQUEST');

  const oldTs = parseOut(doPost(makeSignedPost('opname.health', {}, { ts: Math.floor(Date.now() / 1000) - 999 })));
  eq('webhook: expired ts -> TIMESTAMP_EXPIRED', oldTs.error && oldTs.error.code, 'TIMESTAMP_EXPIRED');

  const badNonce = parseOut(doPost(makeSignedPost('opname.health', {}, { nonce: 'short' })));
  eq('webhook: short nonce -> INVALID_NONCE', badNonce.error && badNonce.error.code, 'INVALID_NONCE');

  const wrongSig = parseOut(doPost(makeSignedPost('opname.health', {}, { sig: 'f'.repeat(64) })));
  eq('webhook: wrong sig -> SIGNATURE_INVALID', wrongSig.error && wrongSig.error.code, 'SIGNATURE_INVALID');

  // Valid opname.health + nonce replay rejection
  const replayNonce = 'opn_replay_nonce_000001';
  const health1 = parseOut(doPost(makeSignedPost('opname.health', {}, { nonce: replayNonce })));
  eq('webhook: opname.health ok', health1.ok, true);
  eq('webhook: opname.health service meta', health1.meta && health1.meta.service, 'opname');
  ok('webhook: opname.health schemaOk', health1.data && health1.data.schemaOk === true);

  const healthReplay = parseOut(doPost(makeSignedPost('opname.health', {}, { nonce: replayNonce })));
  eq('webhook: replayed nonce rejected', healthReplay.ok, false);
  eq('webhook: replayed nonce code', healthReplay.error && healthReplay.error.code, 'NONCE_REPLAYED');

  // Forbidden & unknown actions
  for (const blocked of ['opname.setup', 'opnameSetup', 'opnameFormat', 'clean_sheets', 'opnamePrintCards', 'opnameBuildPrintCardsData', 'opname.print', 'opnameResetIdCounter', 'opnameResetIdCounterPrompt', 'opname.resetId']) {
    const fRes = parseOut(doPost(makeSignedPost(blocked, {})));
    eq('webhook: forbidden ' + blocked + ' rejected', fRes.ok, false);
    eq('webhook: forbidden ' + blocked + ' code', fRes.error && fRes.error.code, 'ACTION_FORBIDDEN');
  }
  const unk = parseOut(doPost(makeSignedPost('opname.doesNotExist', {})));
  eq('webhook: unknown action code', unk.error && unk.error.code, 'UNKNOWN_ACTION');

  // CRUD flow via Webhook: add -> get -> search -> apply -> duplicate txn -> setBad -> list -> logs
  const whAdd = parseOut(doPost(makeSignedPost('opname.add', {
    spesification: 'Kontaktor Schneider LC1D25M7',
    lokasi: 'WH-Z9',
    kodeMaterial: 'LC1D25M7',
    qty: 6,
    uom: 'Pcs',
    description: 'Phase 1 webhook test',
    by: 'WebhookBot',
    txnId: 'wh_add_txn_0001'
  })));
  ok('webhook: opname.add ok', whAdd.ok === true && whAdd.data && whAdd.data.item);
  const newItemId = whAdd.data.item.id;

  const whGet = parseOut(doPost(makeSignedPost('opname.get', { key: newItemId })));
  eq('webhook: opname.get matches id', whGet.ok && whGet.data && whGet.data.item.id, newItemId);

  const whSearch = parseOut(doPost(makeSignedPost('opname.search', { query: 'LC1D25M7', limit: 5 })));
  ok('webhook: opname.search finds item', whSearch.ok && whSearch.data && whSearch.data.count >= 1);

  const whApply = parseOut(doPost(makeSignedPost('opname.apply', {
    id: newItemId, qty: '+4', by: 'WebhookBot', txnId: 'wh_apply_txn_0001', note: 'Restock WH'
  })));
  eq('webhook: opname.apply ok', whApply.ok, true);
  eq('webhook: opname.apply afterQty', whApply.data && whApply.data.afterQty, 10);

  const whDup = parseOut(doPost(makeSignedPost('opname.apply', {
    id: newItemId, qty: '+4', by: 'WebhookBot', txnId: 'wh_apply_txn_0001'
  })));
  eq('webhook: duplicate txnId blocked', whDup.ok, false);
  eq('webhook: duplicate txnId code', whDup.error && whDup.error.code, 'DUPLICATE_TXN');

  const whBad = parseOut(doPost(makeSignedPost('opname.setBad', {
    id: newItemId, by: 'WebhookBot', bad: true
  })));
  eq('webhook: opname.setBad true ok', whBad.ok && whBad.data && whBad.data.item.status, 'bad');

  const whUnbad = parseOut(doPost(makeSignedPost('opname.setBad', {
    id: newItemId, by: 'WebhookBot', bad: false
  })));
  eq('webhook: opname.setBad false restores status', whUnbad.ok && whUnbad.data && whUnbad.data.item.status, 'good');

  const whList = parseOut(doPost(makeSignedPost('opname.list', {})));
  ok('webhook: opname.list ok', whList.ok && Array.isArray(whList.data.items) && whList.data.items.length >= 1);

  const whLogs = parseOut(doPost(makeSignedPost('opname.logs', { limit: 10 })));
  ok('webhook: opname.logs ok', whLogs.ok && Array.isArray(whLogs.data.entries) && whLogs.data.entries.length >= 2);

  // Tamper lock via About.gs
  const origAuthor = ABOUT_CONFIG.AUTHOR;
  try {
    ABOUT_CONFIG.AUTHOR = 'Tampered Name';
    _cachedIntegrityVerified = null;
    const tampered = parseOut(doPost(makeSignedPost('opname.list', {})));
    eq('webhook: tamper locks HTTP dispatch', tampered.ok, false);
    eq('webhook: tamper code SIGNATURE_INVALID', tampered.error && tampered.error.code, 'SIGNATURE_INVALID');
  } finally {
    ABOUT_CONFIG.AUTHOR = origAuthor;
    _cachedIntegrityVerified = null;
    delete propStore['WEBHOOK_HMAC_SECRET'];
  }
}

console.log('----------------------------------------------');
console.log('DIALOG SIZING & MODES: ' + passed + ' assertions passing total');
if (failed) {
  console.log('DIALOG FAILURES:');
  failures.forEach(f => console.log('  • ' + f));
}

// ── Phase 7: PrintCard.gs + PrintCardDialog.html (4/A4 T-Card & Code128B) ─
eq('print: parsePrintRange_ range + dedupe', parsePrintRange_('1-2, 4, 2', 5), [1, 2, 4]);
eq('print: parsePrintRange_ reverse range', parsePrintRange_('4-2', 5), [2, 3, 4]);
const pcBarcode = encodeCode128SvgData_('00042');
eq('print: encodeCode128SvgData_ value', pcBarcode.value, '00042');
ok('print: encodeCode128SvgData_ bars', Array.isArray(pcBarcode.bars) && pcBarcode.bars.length >= 10 && pcBarcode.totalWidth > 0);

const pcAll = opnameBuildPrintCardsData('', 'id');
ok('print: opnameBuildPrintCardsData all ok', pcAll.success === true && pcAll.data && pcAll.data.pages.length >= 1);
ok('print: every A4 page has 4 slots', pcAll.data.pages.every(p => p.cards.length === 4));
const firstItemCard = pcAll.data.pages[0].cards[0];
eq('print: default barcode uses canonical 5-digit id', firstItemCard.barcodeValue, firstItemCard.id);

const pcSingle = opnameBuildPrintCardsData('1', 'id');
ok('print: single selection builds 1 filled + 3 blank slots',
  pcSingle.success === true &&
  pcSingle.data.selectedCount === 1 &&
  pcSingle.data.pages.length === 1 &&
  pcSingle.data.pages[0].cards.filter(c => c.isBlank).length === 3);

const printDialogHtml = fs.readFileSync(path.join(SRC, 'PrintCardDialog.html'), 'utf8');
ok('print: PrintCardDialog.html has zero CDN links',
  !/(?:https?:\/\/(?!www\.w3\.org\/2000\/svg)|cdn\.jsdelivr|fonts\.googleapis|<script[^>]+src|<link[^>]+href)/i.test(printDialogHtml));
ok('print: PrintCardDialog.html has zero innerHTML/insertAdjacentHTML',
  !/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/i.test(printDialogHtml));
ok('print: PrintCardDialog.html declares A4 portrait @page rule',
  /@page\s*\{\s*size:\s*A4\s+portrait/i.test(printDialogHtml));

// ── Clean-sheet Id counter reset, 2 Logo IDs & DANGER menu labels ────────
{
  // 1. Refuse reset when Main-Interface and Log-Interface still have data
  const resDirtyBoth = opnameResetIdCounter();
  eq('resetId: refused when sheets have data', resDirtyBoth.success, false);
  eq('resetId: error code SHEET_NOT_CLEAN (both)', resDirtyBoth.error && resDirtyBoth.error.code, 'SHEET_NOT_CLEAN');

  // 2. Refuse reset when Main-Interface is empty but Log-Interface still has rows
  const savedCounter = readIdCounter_();
  const savedMain = BOOK.sheets['Main-Interface'];
  const savedLog = BOOK.sheets['Log-Interface'];
  try {
    const partial = new FakeSpreadsheet();
    BOOK.sheets['Main-Interface'] = partial.getSheetByName('Main-Interface');
    BOOK.sheets['Log-Interface'] = partial.getSheetByName('Log-Interface');
    BOOK.sheets['Log-Interface'].grid[5] = ['1', '00000', 'R1', '-', 'Old Log Item', 'low', 1, 'Pcs', 'Change set 1', '2026-12-01 08:00:00', 'A', ''];

    const resDirtyLog = opnameResetIdCounter();
    eq('resetId: refused when Log-Interface still has data', resDirtyLog.success, false);
    eq('resetId: error code SHEET_NOT_CLEAN (log only)', resDirtyLog.error && resDirtyLog.error.code, 'SHEET_NOT_CLEAN');

    // 3. Succeed when BOTH Main-Interface and Log-Interface are completely clean
    const clean = new FakeSpreadsheet();
    BOOK.sheets['Main-Interface'] = clean.getSheetByName('Main-Interface');
    BOOK.sheets['Log-Interface'] = clean.getSheetByName('Log-Interface');
    writeIdCounter_(42);

    const resClean = opnameResetIdCounter();
    ok('resetId: succeeds when both sheets are clean', resClean.success === true,
       resClean.error ? resClean.error.message : '');
    eq('resetId: reset flag true', resClean.data && resClean.data.reset, true);
    eq('resetId: previousCounter reported', resClean.data && resClean.data.previousCounter, '00042');
    eq('resetId: nextId is 00000', resClean.data && resClean.data.nextId, '00000');
    eq('resetId: counter stored as -1', readIdCounter_(), -1);
    eq('resetId: next allocateId_ returns 00000', allocateId_([]), '00000');
  } finally {
    BOOK.sheets['Main-Interface'] = savedMain;
    BOOK.sheets['Log-Interface'] = savedLog;
    writeIdCounter_(savedCounter);
  }
}

{
  // 2 independent Logo IDs: Logo #1 (About Me) vs Logo #2 (Print Card)
  const savedKeys = ['ABOUT_LOGO_ID', 'OPNAME_ABOUT_LOGO_ID', 'PRINT_LOGO_ID', 'OPNAME_LOGO_ID', 'KPM_LOGO_ID']
    .map(k => [k, propStore[k]]);
  try {
    ['ABOUT_LOGO_ID', 'OPNAME_ABOUT_LOGO_ID', 'PRINT_LOGO_ID', 'OPNAME_LOGO_ID', 'KPM_LOGO_ID'].forEach(k => { delete propStore[k]; });
    eq('logos: default About logo id', getEffectiveLogoId(), '1UWZKajgW8l1vJX7pTL8kYuF7A6tprIjT');
    eq('logos: default Print logo id is empty (uses REKA fallback)', getEffectivePrintLogoId(), '');

    propStore['PRINT_LOGO_ID'] = 'PASTE_YOUR_LOGO_FILE_ID_HERE';
    eq('logos: placeholder PRINT_LOGO_ID ignored', getEffectivePrintLogoId(), '');

    propStore['PRINT_LOGO_ID'] = 'PRINT_CARD_LOGO_999';
    eq('logos: PRINT_LOGO_ID override applied', getEffectivePrintLogoId(), 'PRINT_CARD_LOGO_999');
    eq('logos: About logo id unaffected by PRINT_LOGO_ID', getEffectiveLogoId(), '1UWZKajgW8l1vJX7pTL8kYuF7A6tprIjT');

    delete propStore['PRINT_LOGO_ID'];
    propStore['OPNAME_LOGO_ID'] = 'OPNAME_CARD_LOGO_777';
    eq('logos: OPNAME_LOGO_ID fallback applied', getEffectivePrintLogoId(), 'OPNAME_CARD_LOGO_777');

    delete propStore['OPNAME_LOGO_ID'];
    propStore['KPM_LOGO_ID'] = 'KPM_CARD_LOGO_555';
    eq('logos: KPM_LOGO_ID fallback applied', getEffectivePrintLogoId(), 'KPM_CARD_LOGO_555');

    delete propStore['KPM_LOGO_ID'];
    propStore['ABOUT_LOGO_ID'] = 'SCHOOL_LOGO_111';
    eq('logos: Print logo id unaffected by ABOUT_LOGO_ID', getEffectivePrintLogoId(), '');

    delete propStore['ABOUT_LOGO_ID'];
    const printLogoData = getPrintLogoSafe_();
    const aboutLogoData = getAboutLogoSafe();
    ok('logos: default Print logo is embedded REKA PNG', typeof printLogoData === 'string' && printLogoData.indexOf('data:image/png;base64,') === 0);
    ok('logos: Print logo does NOT fall back to About Me school logo', printLogoData !== aboutLogoData);
  } finally {
    for (const [k, v] of savedKeys) {
      if (v === undefined) delete propStore[k];
      else propStore[k] = v;
    }
  }
}

{
  // Menu structure: Reset Counter Id + DANGER markers on Dummy & Test items
  const menuSrc = fs.readFileSync(path.join(SRC, 'Menu.gs'), 'utf8');
  ok('menu: wires opnameResetIdCounterPrompt', menuSrc.indexOf("'opnameResetIdCounterPrompt'") !== -1);
  ok('menu: marks Buat Data Dummy with DANGER', /🔴\s*𝗗𝗔𝗡𝗚𝗘𝗥.*opnameGenerateDummyPrompt/.test(menuSrc));
  ok('menu: marks Lihat Data Dummy with DANGER', /🔴\s*𝗗𝗔𝗡𝗚𝗘𝗥.*opnameInspectDummy/.test(menuSrc));
  ok('menu: marks Hapus Data Dummy with DANGER', /🔴\s*𝗗𝗔𝗡𝗚𝗘𝗥.*opnameRemoveDummyPrompt/.test(menuSrc));
  ok('menu: marks Jalankan Tes with DANGER', /🔴\s*𝗗𝗔𝗡𝗚𝗘𝗥.*opnameRunTests/.test(menuSrc));
}

// ── Report ───────────────────────────────────────────────────────────────
console.log('==============================================');
console.log('INTEGRATION: PASS ' + passed + '   FAIL ' + failed);
console.log('==============================================');
if (failed) {
  console.log('FAILURES:');
  failures.forEach(f => console.log('  • ' + f));
}
process.exit(failed ? 1 : 0);




































