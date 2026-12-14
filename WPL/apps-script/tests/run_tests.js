/**
 * Full pure + integration test suite for WPL v1.0.0 (sheet-native + wabot-ready).
 *
 * Loads EVERY .gs file listed in .clasp.json's filePushOrder inside one shared
 * GAS-like VM context so duplicate globals, missing symbols, integrity lock
 * failures, MasterSync edge cases, Service flows, ManualEdit, DummyData, and
 * HTML template scripts are all caught locally before `clasp push`.
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const CLASP = JSON.parse(fs.readFileSync(path.join(ROOT, '.clasp.json'), 'utf8'));

// ===========================================================================
// 1. Static collision & HTML validation checks
// ===========================================================================
let passed = 0;
let failed = 0;
const failures = [];

function ok(name, cond, detail) {
  if (cond) passed++;
  else {
    failed++;
    failures.push(name + (detail !== undefined ? ' -> ' + detail : ''));
  }
}
function eq(name, a, b) {
  const ja = JSON.stringify(a);
  const jb = JSON.stringify(b);
  ok(name, ja === jb, `${ja} != ${jb}`);
}

console.log('== 1. Static Checks: Duplicate Globals & HTML Templates ==');

const funcDefs = {};
const varDefs = {};
for (const fname of CLASP.filePushOrder) {
  const fpath = path.join(SRC, fname);
  ok(`file exists: ${fname}`, fs.existsSync(fpath));
  const txt = fs.readFileSync(fpath, 'utf8');
  const lines = txt.split(/\r?\n/);
  lines.forEach((line, idx) => {
    const fm = line.match(/^function\s+([A-Za-z0-9_$]+)\s*\(/);
    if (fm) {
      funcDefs[fm[1]] = funcDefs[fm[1]] || [];
      funcDefs[fm[1]].push(`${fname}:${idx + 1}`);
    }
    const vm2 = line.match(/^var\s+([A-Za-z0-9_$]+)\s*=/);
    if (vm2) {
      varDefs[vm2[1]] = varDefs[vm2[1]] || [];
      varDefs[vm2[1]].push(`${fname}:${idx + 1}`);
    }
  });
}

const dupFuncs = Object.entries(funcDefs).filter(([, locs]) => locs.length > 1);
const dupVars = Object.entries(varDefs).filter(([, locs]) => locs.length > 1);
eq('zero duplicate top-level functions', dupFuncs, []);
eq('zero duplicate top-level vars', dupVars, []);

// Check HTML files parse cleanly
const htmlFiles = fs.readdirSync(SRC).filter(f => f.endsWith('.html'));
for (const hf of htmlFiles) {
  const raw = fs.readFileSync(path.join(SRC, hf), 'utf8');
  const scriptMatches = [...raw.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
  scriptMatches.forEach((m, i) => {
    const cleaned = m[1]
      .replace(/<\?!=\s*bootstrapJson\s*\?>/g, '{}')
      .replace(/<\?!?=[\s\S]*?\?>/g, '""');
    let syntaxErr = null;
    try { new vm.Script(cleaned, { filename: `${hf}#script${i}` }); }
    catch (e) { syntaxErr = e.message; }
    eq(`HTML script syntax valid (${hf}#${i})`, syntaxErr, null);
  });

  const styleMatches = [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
  styleMatches.forEach((m, i) => {
    const opens = (m[1].match(/\{/g) || []).length;
    const closes = (m[1].match(/\}/g) || []).length;
    eq(`HTML style balanced braces (${hf}#${i})`, opens, closes);
  });
}

// ===========================================================================
// 2. Full GAS Sandbox Mock
// ===========================================================================
function makeSheet(name) {
  const cells = [];
  let frozenRows = 0;
  let filterObj = null;
  let hidden = false;
  const colWidths = {};
  const rowHeights = {};
  const validations = {};
  const merges = [];

  const s = {
    name,
    _cells: cells,
    getName: () => name,
    setName: n => { name = n; },
    getLastRow() {
      for (let r = cells.length; r > 0; r--) {
        const row = cells[r - 1] || [];
        if (row.some(v => v !== '' && v !== null && v !== undefined)) return r;
      }
      return 0;
    },
    getLastColumn() {
      let m = 0;
      for (const row of cells) m = Math.max(m, (row || []).length);
      return m;
    },
    getDataRange() {
      const lr = Math.max(s.getLastRow(), 1);
      const lc = Math.max(s.getLastColumn(), 1);
      return s.getRange(1, 1, lr, lc);
    },
    getRange(r, c, nr, nc) {
      if (typeof r === 'string') {
        const m = r.match(/^([A-Z]+)(\d+)$/i);
        const colLetters = m[1].toUpperCase();
        c = 0;
        for (let i = 0; i < colLetters.length; i++) c = c * 26 + (colLetters.charCodeAt(i) - 64);
        r = Number(m[2]);
        nr = 1; nc = 1;
      }
      nr = nr || 1; nc = nc || 1;
      const rng = {
        getSheet: () => s,
        getRow: () => r,
        getColumn: () => c,
        getNumRows: () => nr,
        getNumColumns: () => nc,
        getValues() {
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = [];
            for (let j = 0; j < nc; j++) {
              const v = (cells[r - 1 + i] || [])[c - 1 + j];
              row.push(v === undefined || v === null ? '' : v);
            }
            out.push(row);
          }
          return out;
        },
        getValue() {
          const v = (cells[r - 1] || [])[c - 1];
          return v === undefined || v === null ? '' : v;
        },
        setValues(vals) {
          for (let i = 0; i < vals.length; i++) {
            const rr = r - 1 + i;
            while (cells.length <= rr) cells.push([]);
            for (let j = 0; j < vals[i].length; j++) {
              const cc = c - 1 + j;
              while (cells[rr].length <= cc) cells[rr].push('');
              cells[rr][cc] = vals[i][j];
            }
          }
          return rng;
        },
        setValue(v) { return rng.setValues([[v]]); },
        setBackground() { return rng; },
        setBackgrounds() { return rng; },
        setFontWeight() { return rng; },
        setFontColor() { return rng; },
        setFontFamily() { return rng; },
        setFontSize() { return rng; },
        setHorizontalAlignment() { return rng; },
        setHorizontalAlignments() { return rng; },
        setVerticalAlignment() { return rng; },
        setWrap() { return rng; },
        setBorder() { return rng; },
        clearFormat() { return rng; },
        clearContent() { return rng; },
        setDataValidation(dv) {
          for (let i = 0; i < nr; i++) {
            for (let j = 0; j < nc; j++) {
              const k = `${r + i},${c + j}`;
              if (dv === null) delete validations[k];
              else validations[k] = dv;
            }
          }
          return rng;
        },
        getDataValidation() { return validations[`${r},${c}`] || null; },
        merge() { merges.push(rng); return rng; },
        breakApart() { return rng; },
        getMergedRanges() { return merges.slice(); },
        createFilter() { filterObj = { remove: () => { filterObj = null; } }; return filterObj; },
        activate() { return rng; }
      };
      return rng;
    },
    deleteRow(r) {
      if (r >= 1 && r <= cells.length) cells.splice(r - 1, 1);
    },
    getMaxRows: () => Math.max(cells.length, 400),
    getMaxColumns: () => 30,
    setFrozenRows: n => { frozenRows = n; },
    getFrozenRows: () => frozenRows,
    setColumnWidth: (c, w) => { colWidths[c] = w; },
    getColumnWidth: c => colWidths[c] || 100,
    setRowHeight: (r, h) => { rowHeights[r] = h; },
    setRowHeights: (r, n, h) => { for (let i = 0; i < n; i++) rowHeights[r + i] = h; },
    setHiddenGridlines() {},
    hideSheet: () => { hidden = true; },
    isSheetHidden: () => hidden,
    getFilter: () => filterObj,
    clear() { cells.length = 0; },
    toast() {},
    setActiveRange(rng) { return rng; }
  };
  s._onRename = null;
  const origSetName = s.setName;
  s.setName = n => {
    const old = s.getName();
    origSetName(n);
    if (s._onRename) s._onRename(old, n, s);
  };
  return s;
}

function makeSpreadsheet(id, name, initialSheets) {
  const sheets = {};
  const order = [];
  function attachRename(sh) {
    sh._onRename = (oldName, newName, ref) => {
      if (sheets[oldName] === ref) delete sheets[oldName];
      sheets[newName] = ref;
      const idx = order.indexOf(oldName);
      if (idx !== -1) order[idx] = newName;
    };
  }
  if (initialSheets) {
    for (const [sn, sh] of Object.entries(initialSheets)) {
      sheets[sn] = sh; order.push(sn); attachRename(sh);
    }
  }
  const ss = {
    _id: id,
    _name: name,
    _activeSheet: null,
    _toasts: [],
    getId: () => id,
    getName: () => name,
    getUrl: () => `https://docs.google.com/spreadsheets/d/${id}/edit`,
    getSheetByName(n) { return sheets[n] || null; },
    insertSheet(n) {
      if (!sheets[n]) {
        sheets[n] = makeSheet(n);
        attachRename(sheets[n]);
        order.push(n);
      }
      return sheets[n];
    },
    getSheets() {
      if (!order.length) {
        sheets['Sheet1'] = makeSheet('Sheet1');
        attachRename(sheets['Sheet1']);
        order.push('Sheet1');
      }
      return order.map(n => sheets[n]);
    },
    setActiveSheet(sh) { ss._activeSheet = sh; },
    getSpreadsheetTimeZone: () => 'Asia/Jakarta',
    toast(msg, title) { ss._toasts.push({ msg, title }); }
  };
  return ss;
}

const SS = makeSpreadsheet('1IUY3Y-LN5ht2gtwJOlBJq_YUiBaFcfR2ehTsRaCpbWw', 'WaBot');
const externalBooks = {};
const scriptProps = {};
const cacheStore = {};
const driveFiles = {};
let driveNextFileId = 1;
let driveTamperBytes = false;
let lastModalShown = null;
let lastAlertShown = null;
let menuBuilt = null;
let mockHtmlExists = name => fs.existsSync(path.join(SRC, `${name}.html`));

function makeMenuBuilder(title) {
  const items = [];
  const submenus = [];
  const builder = {
    title,
    items,
    submenus,
    addItem(label, fnName) { items.push({ label, fnName }); return builder; },
    addSeparator() { return builder; },
    addSubMenu(sub) { submenus.push(sub); return builder; },
    addToUi() { menuBuilt = builder; }
  };
  return builder;
}

const sandbox = {
  console, JSON, Math, Date, String, Number, Object, Array, RegExp, Error, isFinite, isNaN,
  encodeURIComponent,
  Logger: { log: () => {} },

  SpreadsheetApp: {
    getActiveSpreadsheet: () => SS,
    openByUrl(url) {
      const m = String(url).match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
      const id = m ? m[1] : '';
      if (!externalBooks[id]) throw new Error('Spreadsheet not found: ' + url);
      return externalBooks[id];
    },
    openById(id) {
      if (!externalBooks[id]) throw new Error('Spreadsheet not found: ' + id);
      return externalBooks[id];
    },
    create(title) {
      const id = 'ext_' + (Object.keys(externalBooks).length + 1) + '_1234567890123456';
      const bk = makeSpreadsheet(id, title);
      externalBooks[id] = bk;
      return bk;
    },
    BorderStyle: { SOLID: 'SOLID' },
    newDataValidation: () => {
      const dv = {
        requireValueInRange: () => dv,
        requireValueInList: () => dv,
        requireNumberBetween: () => dv,
        setAllowInvalid: () => dv,
        setHelpText: () => dv,
        build: () => ({ ok: true })
      };
      return dv;
    },
    getUi: () => ({
      Button: { YES: 'YES', NO: 'NO', OK: 'OK', CANCEL: 'CANCEL' },
      ButtonSet: { OK: 'OK', YES_NO: 'YES_NO', OK_CANCEL: 'OK_CANCEL' },
      createMenu: title => makeMenuBuilder(title),
      alert(title, msg) { lastAlertShown = { title, msg }; },
      showModalDialog(output, title) { lastModalShown = { output, title }; }
    })
  },

  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: k => (k in scriptProps ? scriptProps[k] : null),
      setProperty: (k, v) => { scriptProps[k] = String(v); }
    })
  },

  CacheService: {
    getScriptCache: () => ({
      get: k => cacheStore[k] || null,
      put: (k, v) => { cacheStore[k] = v; }
    })
  },

  LockService: {
    getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} })
  },

  Session: {
    getActiveUser: () => ({ getEmail: () => 'guntur@smkn1madiun.sch.id' })
  },

  Utilities: {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    computeDigest: (alg, data) => {
      const buf = typeof data === 'string'
        ? Buffer.from(data, 'utf8')
        : Buffer.from(Array.from(data || []));
      return Array.from(crypto.createHash('sha256').update(buf).digest());
    },
    computeHmacSha256Signature: (data, secret) =>
      Array.from(crypto.createHmac('sha256', String(secret)).update(String(data), 'utf8').digest()),
    formatDate: (d, tz, fmt) => {
      const dt = new Date(d);
      const pad = n => (n < 10 ? '0' : '') + n;
      if (fmt === 'yyyy-MM-dd') return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
      if (fmt === "yyyy-MM-dd'T'HH:mm") {
        return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
      }
      if (fmt === "yyyy-MM-dd'T'HH:mm:ssXXX") {
        return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}+07:00`;
      }
      return dt.toISOString();
    },
    newBlob: (bytes, mime, name) => ({ bytes: Array.from(bytes), mime, name, getBytes: () => Array.from(bytes), getContentType: () => mime }),
    base64Decode: s => Array.from(Buffer.from(String(s), 'base64')),
    base64Encode: bytes => Buffer.from(Array.from(bytes)).toString('base64')
  },

  DriveApp: {
    getFolderById: id => ({
      getId: () => id,
      getName: () => 'WPL-Foto-Laporan',
      getUrl: () => `https://drive.google.com/drive/folders/${id}`,
      createFile: blob => {
        const fid = 'file_' + (driveNextFileId++);
        driveFiles[fid] = Array.from(blob.bytes);
        return {
          getId: () => fid,
          getUrl: () => `https://drive.google.com/file/d/${fid}/view`,
          setSharing: () => {},
          setTrashed: () => { delete driveFiles[fid]; }
        };
      }
    }),
    getFoldersByName: () => ({ hasNext: () => false, next: () => null }),
    createFolder: name => ({
      getId: () => 'folder_wpl_1',
      getName: () => name,
      getUrl: () => 'https://drive.google.com/drive/folders/folder_wpl_1'
    }),
    getFileById: fid => ({
      getBlob: () => ({
        getBytes: () => driveTamperBytes ? [9, 9, 9] : (driveFiles[fid] || [1, 2, 3]),
        getContentType: () => 'image/png'
      })
    }),
    Access: { ANYONE_WITH_LINK: 1 },
    Permission: { VIEW: 1 }
  },

  HtmlService: {
    createTemplateFromFile(name) {
      if (!mockHtmlExists(name)) throw new Error('Template not found: ' + name);
      const tpl = {
        evaluate: () => ({
          setWidth: () => tpl.evaluate(),
          setHeight: () => tpl.evaluate(),
          setTitle: () => tpl.evaluate(),
          getContent: () => ''
        })
      };
      return tpl;
    },
    createHtmlOutputFromFile: name => ({
      getContent: () => fs.readFileSync(path.join(SRC, `${name}.html`), 'utf8')
    })
  },

  ContentService: {
    MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
    createTextOutput: txt => {
      const out = {
        _content: String(txt || ''),
        _mime: 'TEXT',
        setMimeType(m) { out._mime = m; return out; },
        getContent() { return out._content; },
        getMimeType() { return out._mime; }
      };
      return out;
    }
  }
};
sandbox.global = sandbox;
vm.createContext(sandbox);

for (const fname of CLASP.filePushOrder) {
  vm.runInContext(fs.readFileSync(path.join(SRC, fname), 'utf8'), sandbox, { filename: fname });
}

// Verify every menu item handler exists in Menu.gs
console.log('== 2. Menu Handler Resolution ==');
sandbox.onOpen();
ok('menu built onOpen', !!menuBuilt);
const allMenuItems = [
  ...menuBuilt.items,
  ...menuBuilt.submenus.flatMap(sm => sm.items)
];
ok('menu has >= 12 items', allMenuItems.length >= 12, allMenuItems.length);
for (const mi of allMenuItems) {
  ok(`menu handler exists: ${mi.fnName}`, typeof sandbox[mi.fnName] === 'function');
}

// ===========================================================================
// 3. About & System Integrity Lock (PKL pattern)
// ===========================================================================
console.log('== 3. Locked About Me & Integrity Seal ==');
ok('verifyAppSignature valid initially', sandbox.verifyAppSignature() === true);
const authorInfo = sandbox.getAppAuthorInfo();
eq('author', authorInfo.author, 'Setyo Guntur Samudro');
eq('institution', authorInfo.institution, 'SMK Negeri 1 Madiun');
eq('faculty', authorInfo.faculty, 'T.I.T.L (Teknik Instalasi Tenaga Listrik)');
eq('appName', authorInfo.appName, 'Work Progress Log (WPL)');
eq('year', authorInfo.year, '2026');

// Tamper author -> everything locks down
const origAuthor = sandbox.ABOUT_CONFIG.AUTHOR;
sandbox.ABOUT_CONFIG.AUTHOR = 'Someone Else';
sandbox._resetSignatureCacheForTest_();
ok('tampered signature fails', sandbox.verifyAppSignature() === false);

const lockedSvc = sandbox.svcGetBootstrap();
eq('svcGetBootstrap locked when tampered', lockedSvc.ok, false);
eq('svcGetBootstrap code SIGNATURE_INVALID', lockedSvc.code, 'SIGNATURE_INVALID');

const lockedFmt = sandbox.wplFormat();
eq('wplFormat locked when tampered', lockedFmt.code, 'SIGNATURE_INVALID');

const lockedFind = sandbox.wplFind();
eq('wplFind locked when tampered', lockedFind.code, 'SIGNATURE_INVALID');

const lockedAbout = sandbox.wplAbout();
eq('wplAbout locked when tampered', lockedAbout.code, 'SIGNATURE_INVALID');

menuBuilt = null;
sandbox.onOpen();
eq('onOpen locked menu title', menuBuilt.title, '⛔ WPL (Terkunci)');

// Restore author, test missing AboutDialog
sandbox.ABOUT_CONFIG.AUTHOR = origAuthor;
const prevMockHtml = mockHtmlExists;
mockHtmlExists = n => n !== 'AboutDialog' && prevMockHtml(n);
sandbox._resetSignatureCacheForTest_();
ok('missing AboutDialog fails signature', sandbox.verifyAppSignature() === false);

// Restore clean state
mockHtmlExists = prevMockHtml;
sandbox._resetSignatureCacheForTest_();
ok('signature restored cleanly', sandbox.verifyAppSignature() === true);

// ===========================================================================
// 4. Setup & Header Fixes (including live WaBot 5-col Master & Workshop sync)
// ===========================================================================
console.log('== 4. Setup, Format & Header Fixes ==');
// Simulate pre-existing 5-column Master sheet before wplSetup() runs
const preMst = SS.insertSheet('Master');
preMst.getRange(3, 1, 2, 5).setValues([
  ['ID Titik', 'Gedung', 'Sub Pekerjaan', 'Titik Lokasi', 'Label'],
  ['GSG-MEK-001', 'G.GSG', 'Mekanikal', 'Tata Udara', 'G.GSG | Mekanikal | Tata Udara']
]);

const setupRes = sandbox.wplSetup(true);
ok('wplSetup succeeds', setupRes.ok && setupRes.data.ok);
eq('col G header matches Workshop', sandbox.HEADERS[6], 'Workshop');
eq('col K header fixed', sandbox.HEADERS[10], 'Tanggal Selesai');
eq('col N header trimmed', sandbox.HEADERS[13], 'Keterangan');
ok('Operator sheet created', !!SS.getSheetByName('Operator'));
eq('5-col Master header upgraded non-destructively to 8 cols', preMst.getRange(3, 6, 1, 3).getValues()[0], ['Target', 'Satuan', 'Aktif']);
eq('5-col Master data row preserved', preMst.getRange(4, 1).getValue(), 'GSG-MEK-001');
ok('_Pekerjaan hidden', SS.getSheetByName('_Pekerjaan').isSheetHidden());
ok('_Audit hidden', SS.getSheetByName('_Audit').isSheetHidden());

// Verify Workshop header alias works in external Master table parsing
const wsParsed = sandbox.parseMasterTable_([
  ['Workshop', 'Sub Pekerjaan', 'Titik Lokasi'],
  ['G.GSG', 'Elektrikal', 'Panel Utama']
]);
eq('parseMasterTable accepts Workshop alias', wsParsed.rows[0][1], 'G.GSG');

// ===========================================================================
// 5. External Master Sync (link-based + flexible disciplines + Target/Satuan)
// ===========================================================================
console.log('== 5. External Master Data Sync (Link-based) ==');
const tplRes = sandbox.svcCreateMasterTemplate();
ok('createMasterTemplate ok', tplRes.ok);
ok('template created & synced 5 rows', tplRes.data.syncedCount === 5, tplRes.data.syncedCount);

// Build a realistic external Master spreadsheet with fill-down, typos, custom sub, target, inactive
const extBook = makeSpreadsheet('ext_real_master_1234567890', 'Master Proyek Sekolah Rakyat');
const extSh = extBook.insertSheet('Titik Lokasi');
extSh.getRange(1, 1, 7, 7).setValues([
  ['ID Titik', 'Gedung', 'Sub Pekerjaan', 'Titik Lokasi', 'Target', 'Satuan', 'Aktif'],
  ['GSG-MEK-001', 'G.GSG', 'Mekanikal', 'Tata Udara Gudang Alat', '4', 'unit', 'Ya'],
  ['', '', '', 'Tata Udara Area Persiapan', '', '', ''],
  ['GSG-ELE-001', 'G.GSG', 'electrical', 'Lighting Ruang Direktur', '10', 'titik', 'Ya'],
  ['', 'G.SMP Lt.1', 'Sipil', 'Pekerjaan Plafon Koridor', '120', 'm2', 'Ya'],
  ['OLD-001', 'Rumah Pompa', 'mechanical', 'Titik Lama Nonaktif', '', '', 'Tidak'],
  ['', '', '', '', '', '', '']
]);
externalBooks['ext_real_master_1234567890'] = extBook;

const syncRes = sandbox.svcSyncMaster('https://docs.google.com/spreadsheets/d/ext_real_master_1234567890/edit', 'Titik Lokasi');
ok('svcSyncMaster ok', syncRes.ok, syncRes.message);
eq('synced total rows (skips trailing blank)', syncRes.data.count, 5);
eq('active count excludes Aktif=Tidak', syncRes.data.activeCount, 4);
eq('buildings count excludes inactive Rumah Pompa', syncRes.data.buildingsCount, 2);
ok('custom sub Sipil + normalised Mekanikal/Elektrikal',
  syncRes.data.subJobs.includes('Elektrikal') &&
  syncRes.data.subJobs.includes('Mekanikal') &&
  syncRes.data.subJobs.includes('Sipil'));

const mst = sandbox.loadMaster_();
eq('auto-ID fill-down GSG-MEK-002', mst.byId['GSG-MEK-002'].titik, 'Tata Udara Area Persiapan');
eq('electrical normalised to Elektrikal', mst.byId['GSG-ELE-001'].sub, 'Elektrikal');
eq('Target parsed as number 10', mst.byId['GSG-ELE-001'].target, 10);
eq('Satuan parsed', mst.byId['GSG-ELE-001'].satuan, 'titik');
eq('custom discipline auto-ID SMP1-SIP-001', mst.byId['SMP1-SIP-001'].sub, 'Sipil');
eq('inactive point still resolvable by history', mst.byId['OLD-001'].aktif, false);

// Error paths for MasterSync
const badUrl = sandbox.svcSyncMaster('not-a-url');
eq('reject invalid master URL', badUrl.code, 'MASTER_URL_INVALID');
const badHdr = sandbox.parseMasterTable_;
let hdrErr = null;
try { badHdr([['Foo', 'Bar'], ['1', '2']]); } catch (e) { hdrErr = e.code; }
eq('reject bad master headers', hdrErr, 'MASTER_HEADER_INVALID');

// ===========================================================================
// 6. Progress, Service Submit (wabot-ready), Photos & Continue Work Item
// ===========================================================================
console.log('== 6. Progress, Service Submit, Photos & Continue Job ==');
eq('normalize 40%', sandbox.normalizeProgres_('40%'), 40);
eq('computePercentFromVolume 2/10', sandbox.computePercentFromVolume_(2, 10).percent, 20);
eq('computePercentFromVolume clamped >100', sandbox.computePercentFromVolume_(15, 10).percent, 100);

// Register one operator in Operator sheet to verify automatic Astatus ✅
SS.getSheetByName('Operator').getRange(2, 1, 1, 3).setValues([['Guntur', 'teknisi', 'Ya']]);

const fakeImgB64 = 'data:image/jpeg;base64,' + Buffer.from('FAKEJPEGDATA12345').toString('base64');

const sub1 = sandbox.svcSubmitReport({
  txnId: 'txn-001',
  user: 'Guntur',
  lokasi: 'GSG-ELE-001',
  pekerjaan: 'Pemasangan lampu direktur',
  tanggalMulai: '2026-12-11T08:00',
  tanggalSelesai: '2026-12-11T10:30',
  progres: 35,
  statusPerday: 'Open',
  jobStatus: 'InProgress',
  keterangan: '3/10 titik terpasang',
  fotoMulai: fakeImgB64,
  source: 'dialog'
});
ok('submit 1 succeeds', sub1.ok, sub1.message);
eq('submit 1 idLaporan is 1', sub1.data.idLaporan, 1);
eq('submit 1 idPekerjaan is WI-0001', sub1.data.idPekerjaan, 'WI-0001');
eq('registered operator gets auto ✅', sub1.data.astatus, '\u2705');
ok('clickable Drive URL saved', /^https:\/\/drive\.google\.com\/file\/d\//.test(sub1.data.fotoMulaiUrl));
ok('photo SHA-256 non-empty', sub1.data.fotoMulaiSha.length === 64);

// Double-tap idempotency rejection
const subDup = sandbox.svcSubmitReport({
  txnId: 'txn-001',
  user: 'Guntur',
  lokasi: 'GSG-ELE-001',
  tanggalMulai: '2026-12-11T08:00',
  progres: 35
});
eq('duplicate txnId rejected', subDup.code, 'DUPLICATE_SUBMIT');

// Photo tamper detection (read-back hash mismatch)
driveTamperBytes = true;
const subTamperPhoto = sandbox.svcSubmitReport({
  txnId: 'txn-photo-fail',
  user: 'Guntur',
  lokasi: 'GSG-ELE-001',
  tanggalMulai: '2026-12-11T08:00',
  progres: 40,
  fotoMulai: fakeImgB64
});
driveTamperBytes = false;
eq('photo hash mismatch rejected', subTamperPhoto.code, 'PHOTO_HASH_MISMATCH');

// Verify Continue Work Item list is NOT empty (fixes the old empty dropdown bug!)
const jobsList = sandbox.svcGetPekerjaanList(true);
ok('svcGetPekerjaanList returns WI-0001', jobsList.ok && jobsList.data.length === 1 && jobsList.data[0].idPekerjaan === 'WI-0001');

// Submit follow-up on WI-0001 via future wabot path (source: 'whatsapp' + external URL photo)
const sub2 = sandbox.svcSubmitReport({
  txnId: 'txn-002',
  idPekerjaan: 'WI-0001',
  user: 'Budi',
  lokasi: 'GSG-ELE-001',
  tanggalMulai: '2026-12-11T13:00',
  tanggalSelesai: '2026-12-11T15:00',
  progres: 75,
  statusPerday: 'Closed',
  jobStatus: 'InProgress',
  keterangan: 'Lanjut via wabot',
  fotoSelesai: 'https://example.com/photo2.jpg',
  source: 'whatsapp'
});
ok('follow-up submit 2 succeeds', sub2.ok, sub2.message);
eq('submit 2 idLaporan advances globally to 2', sub2.data.idLaporan, 2);
eq('submit 2 totalLaporan increments to 2', sub2.data.totalLaporan, 2);
eq('unregistered user has blank astatus', sub2.data.astatus, '');

const rekap = sandbox.svcGetRekapGedung();
ok('svcGetRekapGedung succeeds', rekap.ok);
const gsgRec = rekap.data.find(r => r.gedung === 'G.GSG');
eq('G.GSG laporan count is 2', gsgRec.laporan, 2);
eq('G.GSG rataRataProgres is (35+75)/2 = 55', gsgRec.rataRataProgres, 55);
eq('G.GSG latestProgresAvg is 75', gsgRec.latestProgresAvg, 75);

// ===========================================================================
// 7. ManualEdit (onEdit), Search & FIND box
// ===========================================================================
console.log('== 7. ManualEdit (onEdit), Search & FIND Box ==');
const lap = SS.getSheetByName('Laporan');
// Simulate typing User + Lokasi directly in row 9
lap.getRange(9, sandbox.COL.USER).setValue('Guntur');
sandbox.onEdit({ range: lap.getRange(9, sandbox.COL.USER) });
eq('onEdit auto-marks Astatus ✅ for Guntur', lap.getRange(9, sandbox.COL.ASTATUS).getValue(), '\u2705');

lap.getRange(9, sandbox.COL.LOKASI).setValue('SMP1-SIP-001');
sandbox.onEdit({ range: lap.getRange(9, sandbox.COL.LOKASI) });
eq('onEdit auto-fills Bangunan', lap.getRange(9, sandbox.COL.BANGUNAN).getValue(), 'G.SMP Lt.1');
eq('onEdit auto-fills Job Sipil', lap.getRange(9, sandbox.COL.JOB).getValue(), 'Sipil');
eq('onEdit allocates global IdLaporan 3', Number(lap.getRange(9, sandbox.COL.ID_LAPORAN).getValue()), 3);

// Search & wplFind
const srch = sandbox.svcSearchLaporan('SMP1-SIP-001');
ok('svcSearchLaporan finds exact ID Titik', srch.ok && srch.data.length === 1 && srch.data[0].idLaporan === 3);

lap.getRange('G3').setValue('SMP1-SIP-001');
const findRes = sandbox.wplFind();
ok('wplFind 1 match focuses row', findRes.ok && findRes.data.mode === 'focused');

lap.getRange('G3').setValue('G.GSG');
const findMulti = sandbox.wplFind();
ok('wplFind multi-match opens picker', findMulti.ok && findMulti.data.mode === 'picker' && findMulti.data.count === 2);

// ===========================================================================
// 8. DummyData & In-Sheets Live Test Runner
// ===========================================================================
console.log('== 8. DummyData & wplRunTests ==');
const dumGen = sandbox.wplGenerateDummy(3);
ok('wplGenerateDummy creates 3 rows', dumGen.ok && dumGen.data.createdCount === 3);
const dumInsp = sandbox.wplInspectDummy();
eq('wplInspectDummy sees 3 rows', dumInsp.data.totalDummy, 3);
const dumRem = sandbox.wplRemoveDummy({ all: true });
eq('wplRemoveDummy removes 3 rows', dumRem.data.removedCount, 3);
eq('real reports untouched after dummy cleanup', sandbox.listLaporan_(0).length, 3);
eq('dummy work items cleaned from _Pekerjaan', sandbox.listPekerjaan_(false).length, 2);

// Run in-Sheets live test suite
const liveRes = sandbox.wplRunTests();
ok('in-Sheets wplRunTests passes all', liveRes.ok && liveRes.data.failed === 0 && liveRes.data.passed >= 10);

// Final healthCheck
const hcFinal = sandbox.wplHealthCheck(true);
ok('final wplHealthCheck ok', hcFinal.ok && hcFinal.data.ok);

// ===========================================================================
// 9. Webhook.gs Contract Tests (`app/` Phase 1)
// ===========================================================================
console.log('== 9. Webhook.gs Contract Tests ==');
{
  const TEST_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
  let nonceSeq = 1;
  function makeSignedPost(action, payload, opts) {
    const o = opts || {};
    const ts = o.ts !== undefined ? o.ts : Math.floor(Date.now() / 1000);
    const nonce = o.nonce !== undefined ? o.nonce : ('wpl_test_nonce_' + String(nonceSeq++).padStart(8, '0'));
    const secret = o.secret !== undefined ? o.secret : TEST_SECRET;
    const canon = sandbox.webhookCanonicalJson_(payload || {});
    const sig = o.sig !== undefined
      ? o.sig
      : crypto.createHmac('sha256', secret).update(`${ts}.${nonce}.${action}.${canon}`, 'utf8').digest('hex');
    const body = JSON.stringify({
      v: o.v !== undefined ? o.v : 1,
      action,
      auth: { ts, nonce, sig },
      payload: payload || {}
    });
    return { postData: { contents: body } };
  }
  function parseOut(out) {
    return JSON.parse(out.getContent());
  }

  // doGet minimal ping
  const getRes = parseOut(sandbox.doGet({}));
  eq('wpl webhook doGet service', getRes.service, 'wpl-webhook');
  eq('wpl webhook doGet status', getRes.status, 'ready');

  // Unconfigured secret fails closed
  delete scriptProps['WEBHOOK_HMAC_SECRET'];
  const noSec = parseOut(sandbox.doPost(makeSignedPost('wpl.health', {})));
  eq('wpl webhook missing secret fails', noSec.ok, false);
  eq('wpl webhook missing secret code', noSec.error && noSec.error.code, 'WEBHOOK_NOT_CONFIGURED');

  // Configure secret
  scriptProps['WEBHOOK_HMAC_SECRET'] = TEST_SECRET;

  // Malformed, expired, invalid nonce, invalid signature
  const badJson = parseOut(sandbox.doPost({ postData: { contents: '{invalid' } }));
  eq('wpl webhook invalid JSON code', badJson.error && badJson.error.code, 'INVALID_JSON');

  const oldTs = parseOut(sandbox.doPost(makeSignedPost('wpl.health', {}, { ts: Math.floor(Date.now() / 1000) - 600 })));
  eq('wpl webhook expired ts rejected', oldTs.error && oldTs.error.code, 'TIMESTAMP_EXPIRED');

  const badNonce = parseOut(sandbox.doPost(makeSignedPost('wpl.health', {}, { nonce: 'tiny' })));
  eq('wpl webhook short nonce rejected', badNonce.error && badNonce.error.code, 'INVALID_NONCE');

  const badSig = parseOut(sandbox.doPost(makeSignedPost('wpl.health', {}, { sig: '0'.repeat(64) })));
  eq('wpl webhook bad signature rejected', badSig.error && badSig.error.code, 'SIGNATURE_INVALID');

  // Valid wpl.health + nonce replay check
  const fixedNonce = 'wpl_replay_nonce_000001';
  const whHealth = parseOut(sandbox.doPost(makeSignedPost('wpl.health', {}, { nonce: fixedNonce })));
  eq('wpl webhook health ok', whHealth.ok, true);
  eq('wpl webhook health meta service', whHealth.meta && whHealth.meta.service, 'wpl');
  ok('wpl webhook health photoFolderOk', whHealth.data && whHealth.data.photoFolderOk === true);

  const whReplay = parseOut(sandbox.doPost(makeSignedPost('wpl.health', {}, { nonce: fixedNonce })));
  eq('wpl webhook replayed nonce rejected', whReplay.ok, false);
  eq('wpl webhook replayed nonce code', whReplay.error && whReplay.error.code, 'NONCE_REPLAYED');

  // Forbidden actions + unknown action
  for (const blocked of ['wpl.setup', 'wplSetup', 'wplGenerateDummy', 'svcCreateMasterTemplate', 'clean_sheets']) {
    const bRes = parseOut(sandbox.doPost(makeSignedPost(blocked, {})));
    eq('wpl webhook forbids ' + blocked, bRes.error && bRes.error.code, 'ACTION_FORBIDDEN');
  }
  const whUnk = parseOut(sandbox.doPost(makeSignedPost('wpl.unknownAction', {})));
  eq('wpl webhook unknown action rejected', whUnk.error && whUnk.error.code, 'UNKNOWN_ACTION');

  // Bootstrap, master.list, operators.list, volume.calc
  const whBoot = parseOut(sandbox.doPost(makeSignedPost('wpl.bootstrap', {})));
  ok('wpl webhook bootstrap ok', whBoot.ok && whBoot.data && Array.isArray(whBoot.data.gedung));

  const whMaster = parseOut(sandbox.doPost(makeSignedPost('wpl.master.list', { gedung: 'G.GSG', sub: 'Elektrikal' })));
  ok('wpl webhook master.list ok', whMaster.ok && Array.isArray(whMaster.data) && whMaster.data.length >= 1);

  const whOps = parseOut(sandbox.doPost(makeSignedPost('wpl.operators.list', {})));
  ok('wpl webhook operators.list exposes Guntur',
    whOps.ok && Array.isArray(whOps.data) && whOps.data.some(o => o.nama === 'Guntur' && o.role === 'teknisi'));

  const whCalc = parseOut(sandbox.doPost(makeSignedPost('wpl.volume.calc', { done: 3, target: 4 })));
  eq('wpl webhook volume.calc 3/4 -> 75%', whCalc.ok && whCalc.data && whCalc.data.percent, 75);

  // Report submit with source: 'web' + duplicate txnId replay check
  const whSubmit = parseOut(sandbox.doPost(makeSignedPost('wpl.report.submit', {
    txnId: 'web_wh_txn_0001',
    user: 'Guntur',
    lokasi: 'GSG-ELE-001',
    pekerjaan: 'Test submit via PWA webhook',
    tanggalMulai: '2026-12-14T09:00',
    tanggalSelesai: '2026-12-14T09:30',
    progres: 85,
    statusPerday: 'Open',
    jobStatus: 'InProgress',
    keterangan: 'Via PWA companion',
    source: 'web'
  })));
  ok('wpl webhook report.submit source=web ok', whSubmit.ok && whSubmit.data && whSubmit.data.idLaporan === 4);

  const whSubmitDup = parseOut(sandbox.doPost(makeSignedPost('wpl.report.submit', {
    txnId: 'web_wh_txn_0001',
    user: 'Guntur',
    lokasi: 'GSG-ELE-001',
    tanggalMulai: '2026-12-14T09:00',
    progres: 85,
    source: 'web'
  })));
  eq('wpl webhook duplicate txnId code DUPLICATE_SUBMIT', whSubmitDup.error && whSubmitDup.error.code, 'DUPLICATE_SUBMIT');

  const whRecent = parseOut(sandbox.doPost(makeSignedPost('wpl.report.recent', { limit: 5 })));
  ok('wpl webhook report.recent shows source web',
    whRecent.ok && Array.isArray(whRecent.data) && whRecent.data.some(r => r.idLaporan === 4 && r.source === 'web'));

  const whRekap = parseOut(sandbox.doPost(makeSignedPost('wpl.rekap', {})));
  ok('wpl webhook rekap ok', whRekap.ok && Array.isArray(whRekap.data) && whRekap.data.length >= 1);

  // Tamper lock via About.gs
  const origAuthor = sandbox.ABOUT_CONFIG.AUTHOR;
  try {
    sandbox.ABOUT_CONFIG.AUTHOR = 'Tampered Name';
    sandbox._resetSignatureCacheForTest_();
    const tampered = parseOut(sandbox.doPost(makeSignedPost('wpl.health', {})));
    eq('wpl webhook tamper locks dispatch', tampered.ok, false);
    eq('wpl webhook tamper code SIGNATURE_INVALID', tampered.error && tampered.error.code, 'SIGNATURE_INVALID');
  } finally {
    sandbox.ABOUT_CONFIG.AUTHOR = origAuthor;
    sandbox._resetSignatureCacheForTest_();
    delete scriptProps['WEBHOOK_HMAC_SECRET'];
  }
}

// ===========================================================================
// Summary
// ===========================================================================
console.log('\n' + '='.repeat(60));
console.log(`PASSED: ${passed}   FAILED: ${failed}`);
if (failed) {
  console.log('\nFailures:');
  failures.forEach(f => console.log('  x ' + f));
  process.exit(1);
}
console.log('All tests passed.');
