import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OpnameGasClient,
  WplGasClient,
  parseApiEnv,
  parseQuantityInput,
  previewMovement,
  verifyGasSignature
} from '../packages/shared/dist/index.js';
import { buildApp } from '../apps/api/dist/app.js';
import { seedAdminUser } from '../apps/api/dist/cli/seedAdmin.js';
import { openDatabase } from '../apps/api/dist/db/sqlite.js';
import { HttpWahaClient } from '../apps/api/dist/modules/bot-bridge/wahaClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');
const webDistDir = path.join(appRoot, 'apps', 'web', 'dist');

if (!existsSync(path.join(webDistDir, 'index.html'))) {
  console.error('[e2e-server] apps/web/dist/index.html belum dibuild. Jalankan `pnpm run build` terlebih dahulu.');
  process.exit(1);
}

const GAS_MOCK_PORT = 4199;
const API_PORT = 4099;
const WEB_PORT = 4173;

const OPNAME_SECRET = '1111111111111111111111111111111111111111111111111111111111111111';
const WPL_SECRET = '2222222222222222222222222222222222222222222222222222222222222222';
const WAHA_KEY = '3333333333333333333333333333333333333333333333333333333333333333';

// === Stateful Mock GAS + WAHA Backend ===
const opnameItems = [
  {
    rowIndex: 2,
    no: 1,
    id: '10001',
    key: '10001',
    lokasi: 'Rak A1',
    kodeMaterial: 'MAT-001',
    spesification: 'MCB 16A <img src=x onerror=window.__xss=1>',
    status: 'good',
    statusLabel: 'Tersedia',
    qty: 10,
    uom: 'pcs',
    description: 'Pengujian anti-XSS dan stok awal',
    latestUpdate: '2026-12-14 08:00',
    by: 'System',
    foto: ''
  },
  {
    rowIndex: 3,
    no: 2,
    id: '10002',
    key: '10002',
    lokasi: 'Rak B2',
    kodeMaterial: 'MAT-002',
    spesification: 'Kabel NYM 3x2.5mm',
    status: 'good',
    statusLabel: 'Tersedia',
    qty: 25,
    uom: 'meter',
    description: 'Kabel instalasi listrik utama',
    latestUpdate: '2026-12-14 08:05',
    by: 'System',
    foto: ''
  }
];

const opnameLogs = [];
const processedOpnameTxns = new Map();

const wplMaster = [
  {
    id: 'GSG-ELE-001',
    gedung: 'GSG',
    sub: 'Elektrikal',
    titik: 'Panel LVMDP Utama',
    label: '[GSG-ELE-001] Panel LVMDP Utama',
    target: 4,
    satuan: 'panel',
    aktif: true
  },
  {
    id: 'BKL-ELK-002',
    gedung: 'Bengkel',
    sub: 'Elektrikal',
    titik: 'Stop Kontak Meja Kerja',
    label: '[BKL-ELK-002] Stop Kontak Meja Kerja',
    target: 10,
    satuan: 'titik',
    aktif: true
  }
];

const wplReports = [];
const processedWplTxns = new Map();

// 1x1 transparent PNG base64
const DUMMY_QR_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function handleMockOpname(action, payload) {
  switch (action) {
    case 'opname.health':
      return {
        ok: true,
        data: {
          healthy: true,
          schemaOk: true,
          totalItems: opnameItems.length,
          sortMode: 'id',
          photoFolderOk: true,
          about: { app: 'OpName', version: '2.0', author: 'Setyo Guntur Samudro' }
        }
      };
    case 'opname.list':
      return {
        ok: true,
        data: { total: opnameItems.length, items: opnameItems, sortMode: 'id' }
      };
    case 'opname.search': {
      const q = String(payload.query ?? '').toLowerCase();
      const matched = opnameItems.filter(
        (i) =>
          i.id.toLowerCase().includes(q) ||
          i.spesification.toLowerCase().includes(q) ||
          i.lokasi.toLowerCase().includes(q)
      );
      return {
        ok: true,
        data: { query: String(payload.query ?? ''), total: opnameItems.length, count: matched.length, items: matched }
      };
    }
    case 'opname.logs':
      return { ok: true, data: { total: opnameLogs.length, entries: opnameLogs } };
    case 'opname.apply': {
      const txnId = String(payload.txnId ?? '');
      if (processedOpnameTxns.has(txnId)) {
        return { ok: true, data: processedOpnameTxns.get(txnId) };
      }
      const item = opnameItems.find((i) => i.id === String(payload.id ?? payload.key ?? ''));
      if (!item) {
        return { ok: false, error: { code: 'NOT_FOUND', message: 'Barang tidak ditemukan.' } };
      }
      const parsed = parseQuantityInput(String(payload.qty ?? ''));
      if (!parsed.ok) {
        return { ok: false, error: { code: 'VALIDATION', message: parsed.error } };
      }
      const outcome = previewMovement(item.qty, parsed);
      const beforeQty = item.qty;
      item.qty = outcome.newQty;
      item.by = String(payload.by ?? 'Operator');
      item.latestUpdate = new Date().toISOString();
      item.status = item.qty <= 0 ? 'empty' : item.qty < 5 ? 'low' : 'good';

      const result = {
        item: { ...item },
        beforeQty,
        afterQty: item.qty,
        delta: item.qty - beforeQty,
        clamped: outcome.clamped,
        changeLabel: `${beforeQty} -> ${item.qty} (${String(payload.qty)})`,
        photoWarning: null,
        txnId
      };
      processedOpnameTxns.set(txnId, result);
      opnameLogs.unshift({
        rowIndex: opnameLogs.length + 2,
        no: item.no,
        id: item.id,
        lokasi: item.lokasi,
        kodeMaterial: item.kodeMaterial,
        spesification: item.spesification,
        status: item.status,
        qty: item.qty,
        uom: item.uom,
        change: String(payload.qty),
        changeUpdate: item.latestUpdate,
        by: item.by,
        foto: ''
      });
      return { ok: true, data: result };
    }
    default:
      return { ok: false, error: { code: 'UNSUPPORTED_ACTION', message: `Unsupported action ${action}` } };
  }
}

function handleMockWpl(action, payload) {
  switch (action) {
    case 'wpl.health':
      return {
        ok: true,
        data: {
          healthy: true,
          masterStats: { total: wplMaster.length, active: wplMaster.length, buildings: 2, subJobs: ['Elektrikal'] },
          masterConfig: { url: '', id: 'mock-master', tabName: 'Master', lastSync: '2026-12-14' },
          photoFolderOk: true,
          about: { app: 'WPL', version: '2.0', author: 'Setyo Guntur Samudro' }
        }
      };
    case 'wpl.bootstrap':
      return {
        ok: true,
        data: {
          gedung: ['GSG', 'Bengkel'],
          subPekerjaan: ['Elektrikal', 'Mekanikal'],
          statusPerday: ['Open', 'Closed'],
          jobStatus: ['InProgress', 'Selesai', 'Ditunda'],
          astatus: ['', '✅', '⚠️', '❌'],
          photoMaxBytes: 512000,
          timezone: 'Asia/Jakarta',
          today: '2026-12-14',
          nowLocal: '2026-12-14 10:30',
          recentOperators: [],
          registeredOperators: [],
          activeUserHint: '',
          masterStats: { total: wplMaster.length, active: wplMaster.length, buildings: 2, subJobs: ['Elektrikal'] },
          masterConfig: { url: '', id: 'mock-master', tabName: 'Master', lastSync: '2026-12-14' },
          about: { app: 'WPL', version: '2.0', author: 'Setyo Guntur Samudro' }
        }
      };
    case 'wpl.master.list':
      return { ok: true, data: wplMaster };
    case 'wpl.jobs.list':
      return { ok: true, data: [] };
    case 'wpl.rekap':
      return {
        ok: true,
        data: [
          {
            gedung: 'GSG',
            totalTitik: 1,
            titikDilaporkan: wplReports.filter((r) => r.lokasi === 'GSG-ELE-001').length > 0 ? 1 : 0,
            laporan: wplReports.filter((r) => r.lokasi === 'GSG-ELE-001').length,
            rataRataProgres: 75,
            latestProgresAvg: 75
          }
        ]
      };
    case 'wpl.report.recent':
      return { ok: true, data: wplReports };
    case 'wpl.report.submit': {
      const txnId = String(payload.txnId ?? '');
      if (processedWplTxns.has(txnId)) {
        return { ok: true, data: processedWplTxns.get(txnId) };
      }
      const idLaporan = `LPR-00${wplReports.length + 1}`;
      const idPekerjaan = String(payload.idPekerjaan || `PKR-00${wplReports.length + 1}`);
      const row = {
        rowIndex: wplReports.length + 2,
        no: wplReports.length + 1,
        idLaporan,
        tanggal: '2026-12-14',
        user: String(payload.user ?? 'Operator'),
        astatus: String(payload.astatus ?? ''),
        lokasi: String(payload.lokasi ?? ''),
        bangunan: 'GSG',
        job: 'Elektrikal',
        pekerjaan: String(payload.pekerjaan ?? 'Panel LVMDP Utama'),
        tanggalMulai: String(payload.tanggalMulai ?? ''),
        tanggalSelesai: String(payload.tanggalSelesai ?? ''),
        progres: Number(payload.progres ?? 0),
        statusPerday: String(payload.statusPerday ?? 'Open'),
        keterangan: String(payload.keterangan ?? ''),
        jobStatus: String(payload.jobStatus ?? 'InProgress'),
        fotoMulai: '',
        fotoSelesai: '',
        idPekerjaan
      };
      wplReports.unshift(row);
      const result = {
        idLaporan,
        idPekerjaan,
        row: row.rowIndex,
        no: row.no,
        tanggal: row.tanggal,
        user: row.user,
        astatus: row.astatus,
        progres: row.progres,
        fotoMulaiTersimpan: false,
        fotoSelesaiTersimpan: false,
        fotoMulaiUrl: '',
        fotoSelesaiUrl: '',
        fotoMulaiSha: '',
        fotoSelesaiSha: '',
        totalLaporan: wplReports.length,
        warnings: []
      };
      processedWplTxns.set(txnId, result);
      return { ok: true, data: result };
    }
    default:
      return { ok: false, error: { code: 'UNSUPPORTED_ACTION', message: `Unsupported action ${action}` } };
  }
}

const mockBackendServer = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${GAS_MOCK_PORT}`);

  // Mock GAS endpoints (Memverifikasi signature HMAC-SHA256 secara nyata!)
  if (req.method === 'POST' && (url.pathname === '/gas/opname' || url.pathname === '/gas/wpl')) {
    const body = await readJsonBody(req);
    const isOpname = url.pathname === '/gas/opname';
    const secret = isOpname ? OPNAME_SECRET : WPL_SECRET;
    const sigCheck = verifyGasSignature(body, secret);
    if (!sigCheck.ok) {
      return sendJson(res, 401, {
        ok: false,
        error: { code: sigCheck.code, message: sigCheck.message }
      });
    }
    const action = String(body.action ?? '');
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
    const result = isOpname ? handleMockOpname(action, payload) : handleMockWpl(action, payload);
    return sendJson(res, 200, {
      ...result,
      meta: {
        service: isOpname ? 'opname' : 'wpl',
        action,
        executedAt: new Date().toISOString()
      }
    });
  }

  // Mock WAHA endpoints (Memeriksa X-Api-Key!)
  if (url.pathname.startsWith('/api/')) {
    if (req.headers['x-api-key'] !== WAHA_KEY) {
      return sendJson(res, 401, { error: 'Unauthorized WAHA mock' });
    }
    if (req.method === 'GET' && url.pathname === '/api/sessions/default') {
      return sendJson(res, 200, {
        name: 'default',
        status: 'WORKING',
        me: { id: '628111111111@c.us', pushName: 'Bot E2E' }
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/default/auth/qr') {
      return sendJson(res, 200, {
        mimetype: 'image/png',
        data: DUMMY_QR_PNG_B64
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/default/auth/request-code') {
      return sendJson(res, 200, { code: '1234-5678' });
    }
    if (req.method === 'POST' && url.pathname === '/api/sessions/default/logout') {
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/sessions/default/restart') {
      return sendJson(res, 200, { status: 'STARTING' });
    }
  }

  sendJson(res, 404, { error: 'Not found in mock server' });
});

await new Promise((resolve) => mockBackendServer.listen(GAS_MOCK_PORT, '127.0.0.1', resolve));

// === Real @app/api BFF + SQLite (:memory:) ===
const apiEnv = parseApiEnv({
  NODE_ENV: 'test',
  TZ: 'Asia/Jakarta',
  LOG_LEVEL: 'warn',
  API_HOST: '127.0.0.1',
  API_PORT: String(API_PORT),
  SQLITE_PATH: ':memory:',
  CORS_ORIGIN: `http://127.0.0.1:${WEB_PORT}`,
  JWT_ACCESS_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  JWT_REFRESH_SECRET: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  JWT_ACCESS_TTL: '15m',
  JWT_REFRESH_TTL: '7d',
  INTERNAL_BOT_SECRET: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
  API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}`,
  BOT_INTERNAL_URL: 'http://127.0.0.1:4100',
  WAHA_BASE_URL: `http://127.0.0.1:${GAS_MOCK_PORT}`,
  WAHA_API_KEY: WAHA_KEY,
  WAHA_SESSION: 'default',
  OPNAME_GAS_EXEC_URL: `http://127.0.0.1:${GAS_MOCK_PORT}/gas/opname`,
  OPNAME_WEBHOOK_SECRET: OPNAME_SECRET,
  WPL_GAS_EXEC_URL: `http://127.0.0.1:${GAS_MOCK_PORT}/gas/wpl`,
  WPL_WEBHOOK_SECRET: WPL_SECRET
});

const db = openDatabase(':memory:');
await seedAdminUser(db, {
  username: 'e2eadmin',
  password: 'E2eAdminPass#2026',
  displayName: 'Admin E2E'
});

const opnameClient = new OpnameGasClient({
  execUrl: apiEnv.OPNAME_GAS_EXEC_URL,
  secret: apiEnv.OPNAME_WEBHOOK_SECRET,
  maxRetries: 0
});
const wplClient = new WplGasClient({
  execUrl: apiEnv.WPL_GAS_EXEC_URL,
  secret: apiEnv.WPL_WEBHOOK_SECRET,
  maxRetries: 0
});
const wahaClient = new HttpWahaClient({
  baseUrl: apiEnv.WAHA_BASE_URL,
  apiKey: apiEnv.WAHA_API_KEY,
  session: apiEnv.WAHA_SESSION
});

const apiApp = await buildApp({
  db,
  env: apiEnv,
  opnameClient,
  wplClient,
  wahaClient,
  logger: false
});
await apiApp.listen({ port: API_PORT, host: '127.0.0.1' });

// === Static Dist Server + Reverse Proxy (/api/* -> 127.0.0.1:4099) ===
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.vtt': 'text/vtt; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon'
};

const webProxyServer = http.createServer((req, res) => {
  const urlPath = (req.url ?? '/').split('?')[0];

  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok\n');
    return;
  }

  if (urlPath.startsWith('/api/')) {
    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: API_PORT,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          host: `127.0.0.1:${API_PORT}`
        }
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );
    proxyReq.on('error', (err) => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: { code: 'OFFLINE', message: err.message } }));
    });
    req.pipe(proxyReq);
    return;
  }

  const normalized = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  let candidate = path.join(webDistDir, normalized === '\\' || normalized === '/' ? 'index.html' : normalized);
  if (candidate.startsWith(webDistDir) && existsSync(candidate) && statSync(candidate).isDirectory()) {
    const dirIndex = path.join(candidate, 'index.html');
    if (existsSync(dirIndex)) {
      candidate = dirIndex;
    }
  }
  if (!candidate.startsWith(webDistDir) || !existsSync(candidate) || statSync(candidate).isDirectory()) {
    candidate = path.join(webDistDir, 'index.html');
  }

  const ext = path.extname(candidate).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache'
  });
  res.end(readFileSync(candidate));
});

await new Promise((resolve) => webProxyServer.listen(WEB_PORT, '127.0.0.1', resolve));
console.log(`[e2e-server] READY at http://127.0.0.1:${WEB_PORT}`);

async function shutdown() {
  webProxyServer.close();
  await apiApp.close();
  db.close();
  mockBackendServer.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
