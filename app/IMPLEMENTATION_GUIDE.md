# Panduan Implementasi Detail `app/` (`Phase 2 → Phase 6`)

> **Status Saat Ini:** `Phase 0–6 Selesai` · Seluruh implementasi `packages/shared`, `apps/api`, `apps/bot`, `apps/web`, `infra/`, `e2e/`, dan CI telah selesai. Mulai setup Windows tanpa domain lewat [`set-up.md`](set-up.md) atau deploy & operasional host via [`docs/06-runbook.md`](docs/06-runbook.md).  
> **Target Konteks:** Dokumen ini dibuat *self-contained* agar developer atau sesi agen baru yang langsung dibuka di folder `D:\MyCode\PKL\Opname\app\` memiliki blueprint file-by-file, skema SQLite, kontrak API, konfigurasi **WAHA (`GOWS`) + Rootless Podman**, dan perintah verifikasi tanpa kehilangan konteks apa pun.  
> **Atribusi PKL:** `Setyo Guntur Samudro` · `SMK Negeri 1 Madiun` · `T.I.T.L (Teknik Instalasi Tenaga Listrik)` · `2026`

> [!IMPORTANT]
> **Rotasi Secret Sebelum Produksi:** Pada sesi verifikasi Phase 1 (`2026-12-14`), secret pengujian sementara sempat teruji via chat. Sebelum memakai `app/` untuk operasional produksi, **generate ulang** kedua `WEBHOOK_HMAC_SECRET` di *Script Properties* GAS (`OpName` & `ProgressLogger`), simpan URL `/exec` + secret ke `infra/.env` (yang di-ignore Git), lalu jalankan `node scripts/verify-gas-webhooks.mjs --env infra/.env`.

---

## 1. Status Terverifikasi Saat Ini (Hasil Phase 0 & Phase 1)

Kedua backend **sheet-native Google Apps Script** di luar folder `app/` sudah selesai dibangun, lulus unit/integration test, di-push via `clasp`, dan teruji *live* melalui HTTPS redirect Google Apps Script:

| Backend | Proyek Sheet & GAS | Kemampuan yang Sudah Aktif di `Webhook.gs` | Bukti Verifikasi Terakhir |
|---|---|---|---|
| **Opname** (`../Opname/`) | Sheet `OpName` (`1eBnKw6J...`) · Script `1Eokj-Pr...` · Tab `Main-Interface`, `Log-Interface` | `doGet` ping, `opname.health`, `opname.list`, `opname.get`, `opname.search`, `opname.logs`, `opname.apply`, `opname.add`, `opname.setBad`, `opname.rememberOperator`, `opname.sort`, `opname.refreshStatus` + `verifyAppSignature()` + `flushPendingEdit_()` + blokir `ACTION_FORBIDDEN` (`opnameSetup`, `opnameFormat`, dll.) | **411 / 411** tes lokal lulus · **25 file** di-push · **6 / 6** probe live `/exec` lulus |
| **WPL** (`../WPL/`) | Sheet `WaBot` (`1IUY3Y-L...`) · Script `ProgressLogger` (`1siIruRf...`) · Tab `Laporan`, `Master`, `Operator`, `Catatan`, `_Pekerjaan`, `_Audit` | `doGet` ping, `wpl.health`, `wpl.bootstrap`, `wpl.master.list`, `wpl.master.config`, `wpl.master.sync`, `wpl.operators.list` (`svcListOperators`), `wpl.jobs.list`, `wpl.jobs.detail`, `wpl.volume.calc`, `wpl.report.submit` (`source: 'whatsapp' \| 'web'`), `wpl.report.recent`, `wpl.report.search`, `wpl.rekap` + blokir `ACTION_FORBIDDEN` (`wplSetup`, `wplSeedDummyData`, dll.) | **147 / 147** tes lokal lulus · **23 file** di-push · **6 / 6** probe live `/exec` lulus |
| **Smoke Verifier** (`scripts/verify-gas-webhooks.mjs`) | Script Node 18+ tanpa dependensi npm | Menguji `canonicalJson`, `buildSignedRequest`, penolakan HMAC salah, blokir `opnameSetup`/`wplSetup`, dan query baca ke kedua `/exec` melalui `redirect: 'follow'` | Offline `--self-test` + **12 / 12** live check lulus |

### 1.1 Ringkasan Kontrak Wire GAS V1 (Wajib Ditaati `@app/shared`)
- **Jangan kirim HTTP header kustom / `Authorization` ke GAS Web App:** `doPost(e)` Apps Script tidak membaca `e.headers`, dan `POST` ke `/exec` selalu dibalas Google dengan `302 Found` ke `script.googleusercontent.com`. Gunakan `fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body })`.
- **Canonical signing string:**
  ```text
  signingInput = `${ts}.${nonce}.${action}.${canonicalJson(payload)}`
  sig          = crypto.createHmac('sha256', secret).update(signingInput, 'utf8').digest('hex')
  ```
- **Toleransi waktu:** `Math.abs(nowEpochSec - ts) <= 300`, `nonce` 16–128 karakter `[A-Za-z0-9_-]`.
- **Bentuk response seragam dari `Webhook.gs`:**
  ```ts
  {
    ok: boolean,
    data: T | null,
    error: { code: string, message: string } | null,
    meta: { service: 'opname' | 'wpl', action: string, gasCode: string | null, executedAt: string }
  }
  ```

---

## 2. Keputusan Arsitektur Terkunci (`Phase 0`)

Seluruh spesifikasi di [`docs/`](docs/01-architecture.md) mengunci keputusan berikut — **jangan diubah tanpa persetujuan user**:

1. **Runtime Kontainer: Rootless Podman (`5` service terisolasi)**
   - Layanan: `waha` (`devlikeapro/waha`, `2026.6.1+`), `bot` (`apps/bot`), `api` (`apps/api`), `web` (`apps/web`), dan `cloudflared`.
   - `waha` (`:3000`) dan `bot` (`:4100`) memiliki **`0` port publik** di host/VPS.
   - Rootless safety: pakai `Containerfile` non-root, `userns_mode: keep-id` (bila perlu untuk SQLite/sessions), catatan flag SELinux `:Z` pada bind-mount Linux, dan `loginctl enable-linger $USER` + template **Podman Quadlet** (`infra/quadlet/`).
2. **Gateway WhatsApp: `WAHA` (`WHATSAPP_DEFAULT_ENGINE=GOWS`) + Abstraksi `WhatsAppTransport`**
   - User sudah punya nomor WhatsApp khusus operasional (`D0.2`).
   - Tidak memelihara koneksi raw socket Baileys sendiri — WAHA mengurus koneksi WA, QR/Pairing Code, dan media, lalu mendorong webhook bertanda tangan `X-Webhook-Hmac` ke `http://bot:4100/webhook/waha`.
   - Seluruh alur bisnis di `apps/bot` memanggil interface `WhatsAppTransport`, sehingga kelak pindah ke **Meta Cloud API** cukup menambah satu adapter baru.
3. **Otorisasi Nomor WA di SQLite `apps/api` (`phone_bindings` + `lid_mappings`)**
   - Mengatasi bug `BLUEPRINT.md` `B3`/`B4` dan `S2`/`S3`: tidak ada nomor/LID admin hardcoded, tidak disimpan di sheet yang terhapus oleh sync, dan balasan selalu menuju `rawFrom` sementara pengecekan izin memakai `resolvedPhone` E.164.
4. **Offline-First Web & Mobile PWA Companion (Vue 3 + TS)**
   - Tema *Warm Stone & Ivory* (`#F6F3EC`, `#FFFFFF`, `#1B3A4B`, `#000000`) konsisten dengan modal [`Opname/`](../Opname/README.md) dan [`WPL/`](../WPL/apps-script/README.md).
   - Antrean **IndexedDB Outbox** ber-ULID `txnId` merekonsiliasi `DUPLICATE_TXN` / `DUPLICATE_SUBMIT` sebagai status berhasil agar tidak menggandakan stok atau laporan.
5. **Keamanan Wajib (`BLUEPRINT.md` `S1`–`S11`)**
   - Nol backdoor `LOCAL_ACCOUNTS`, nol password di QR, nol `v-html` untuk input lapangan, config Zod *fail-fast*, dan `.env` / `*.db` / `waha_sessions/` dilarang masuk Git maupun arsip rilis.

---

## 3. Rencana Eksekusi Detail: Phase 2 — Monorepo & `@app/shared`

### 3.1 Struktur File Target Phase 2
```text
D:\MyCode\PKL\Opname\app\
├── .gitignore                 # blokir node_modules/, dist/, .env, *.db, *.db-wal, waha_sessions/, *.log
├── .containerignore           # sama ketatnya untuk build image Podman
├── package.json               # private workspace root, engines node >= 20, pnpm scripts
├── pnpm-workspace.yaml        # packages: ['packages/*', 'apps/*']
├── tsconfig.base.json         # strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true
├── infra/
│   └── .env.example           # placeholder bersih tanpa nilai/ID produksi nyata (S11)
└── packages/
    └── shared/
        ├── package.json       # name: "@app/shared", type: "module"
        ├── tsconfig.json
        ├── vitest.config.ts
        └── src/
            ├── index.ts
            ├── env.ts                     # parseApiEnv() & parseBotEnv() (Zod fail-fast)
            ├── types/
            │   ├── common.ts              # AppRole, ApiEnvelope, OperatorBinding, MutationSource
            │   ├── opname.ts              # OpnameItem, OpnameMovementInput, OpnameCreateItemInput, OpnameLogEntry
            │   └── wpl.ts                 # WplMasterPoint, WplWorkItem, WplReportInput, WplBuildingRekap, WplOperator
            ├── gas/
            │   ├── canonical.ts           # canonicalJson() (samakan persis dengan scripts/verify-gas-webhooks.mjs)
            │   ├── signer.ts              # signGasRequest(action, payload, secret)
            │   ├── client.ts              # GasHttpClient (302 follow, AbortController 25s/60s, retry aman READ/idempoten)
            │   ├── opnameClient.ts        # wrapper bertipe untuk opname.*
            │   └── wplClient.ts           # wrapper bertipe untuk wpl.*
            └── validators/
                ├── qtyParser.ts           # samakan semantik "+3", "-2", "50" dengan Opname/src/Util.gs
                ├── progress.ts            # normalizeProgress() 0..100 & computeVolumePercent(done, target)
                └── sanitize.ts            # collapseWhitespace, neutralizeFormulaCell (' prefix kecuali '-' & angka), escapeCsvCell
```

### 3.2 Aturan Kunci Phase 2
1. **Refactor/share `canonicalJson`:** `scripts/verify-gas-webhooks.mjs` harus tetap bisa dijalankan tanpa build Step (`--self-test`), sementara `@app/shared/src/gas/canonical.ts` menjadi paket TypeScript resmi — uji lintas-konsistensi keduanya di Vitest.
2. **Aturan Retry di `GasHttpClient`:**
   - **Boleh auto-retry** (maks 2× backoff + jitter pada error jaringan/`5xx`/timeout) hanya untuk action *read-only* (`opname.health`, `opname.search`, `opname.list`, `opname.get`, `opname.logs`, `wpl.health`, `wpl.bootstrap`, `wpl.master.list`, `wpl.jobs.*`, `wpl.rekap`, `wpl.operators.list`, `wpl.report.*`) **DAN** mutasi yang membawa `txnId` (`opname.apply`, `opname.add`, `wpl.report.submit`).
   - Pastikan setiap retry menghasilkan `{ ts, nonce, sig }` baru (karena nonce lama ditolak `NONCE_REPLAYED`), sambil menjaga `payload.txnId` tetap **sama**!
3. **Skema `env.ts`:** secret wajib `>= 32` karakter; URL wajib HTTPS/HTTP valid; tolak placeholder seperti `<...>` saat `NODE_ENV=production`.

### 3.3 Exit Criteria Phase 2
```powershell
pnpm install
pnpm -r typecheck
pnpm --filter @app/shared test
```
Semua unit test (`canonical`, `signer`, `opnameClient`/`wplClient` dengan mock `fetch`, `qtyParser`, `progress`, `sanitize`, `env` fail-fast) harus 100% lulus.

---

## 4. Rencana Eksekusi Detail: Phase 3 — Unified BFF API (`apps/api`)

### 4.1 Stack & Paket `apps/api`
- Framework HTTP: `fastify` + `@fastify/helmet` + `@fastify/cors` + `@fastify/cookie` + `@fastify/rate-limit`
- Database: `better-sqlite3` (`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`)
- Keamanan & Auth: `argon2` (Argon2id password hash) + `jose` (JWT HS256/EdDSA access + refresh token) + `pino` logger (redact `password`, `authorization`, `cookie`, `*secret*`, `*token*`)

### 4.2 Skema Database SQLite (`apps/api/src/db/migrations/001_init.sql`)
```sql
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'gudang', 'teknisi', 'viewer')),
  allow_opname INTEGER NOT NULL DEFAULT 1,
  allow_wpl INTEGER NOT NULL DEFAULT 1,
  is_shared_kiosk INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS phone_bindings (
  phone_e164 TEXT PRIMARY KEY,
  operator_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'gudang', 'teknisi', 'viewer')),
  allow_opname INTEGER NOT NULL DEFAULT 0,
  allow_wpl INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  bound_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lid_mappings (
  lid TEXT PRIMARY KEY,
  phone_e164 TEXT,
  push_name TEXT,
  source TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wizard_sessions (
  chat_id TEXT PRIMARY KEY,
  module TEXT NOT NULL CHECK (module IN ('stock', 'wpl')),
  step TEXT NOT NULL,
  state_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_cache (
  txn_id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('web', 'whatsapp', 'cli', 'system')),
  action TEXT NOT NULL,
  target TEXT,
  ok INTEGER NOT NULL,
  detail_json TEXT,
  created_at TEXT NOT NULL
);
```

### 4.3 Daftar Endpoint `apps/api` & Kontrol Akses

| Grup Route | Endpoint | Akses Minimum | Catatan |
|---|---|---|---|
| **Health** | `GET /health/live` | Internal / healthcheck | Cek proses hidup + SQLite query `SELECT 1`. |
| **Auth** | `POST /api/auth/login`, `/refresh`, `/logout`, `GET /api/auth/me` | Publik (`/login` rate-limited) / JWT | Cookie `HttpOnly; SameSite=Lax; Secure` (saat HTTPS) atau bearer access token singkat (`15m`). Nol `LOCAL_ACCOUNTS`. |
| **Opname** | `GET /api/opname/items`, `GET /api/opname/items/:key`, `GET /api/opname/logs` | JWT (`allow_opname` atau `viewer` baca) | Memanggil `OpnameGasClient` + fallback read cache singkat bila GAS timeout. |
| **Opname Write** | `POST /api/opname/movements`, `POST /api/opname/items`, `POST /api/opname/bad-flag` | JWT (`admin` / `gudang`) | `by` diisi server dari `req.user.displayName` (kecuali akun `is_shared_kiosk` eksplisit). Cek `idempotency_cache` sebelum & sesudah panggil GAS (`DUPLICATE_TXN` → kembalikan respons sukses cache bila ada). |
| **WPL Read** | `GET /api/wpl/bootstrap`, `/master`, `/jobs`, `/jobs/:id`, `/reports`, `/rekap` | JWT | Mendukung filter `gedung`, `sub`, `query`, `limit`. |
| **WPL Write** | `POST /api/wpl/reports` | JWT (`admin` / `teknisi`) | `user` diisi server dari `req.user.displayName`, `source: 'web'`, foto dikompresi klien `<= 500 KB`. |
| **Admin** | `GET/POST/PATCH/DELETE /api/admin/phone-bindings`, `GET /api/admin/lids/pending`, `POST /api/admin/wpl/master/sync`, `GET /api/admin/health/deep` | JWT `admin` wajib | Catat semua perubahan ke `audit_events`. |
| **WAHA Proxy** | `GET /api/admin/bot/status`, `GET /api/admin/bot/qr`, `POST /api/admin/bot/pairing-code`, `POST /api/admin/bot/reset-session` | JWT `admin` wajib | Mem-proxy ke `WAHA_BASE_URL` memakai header `X-Api-Key`. Tidak pernah membuka `:3000` WAHA ke internet! |
| **Internal Bot** | `POST /internal/bot/identity/resolve`, `GET/PUT/DELETE /internal/bot/sessions/:chatId`, `POST /internal/bot/gas/opname/*`, `POST /internal/bot/gas/wpl/*` | Header `X-Internal-Bot-Secret` | Satu-satunya pintu `apps/bot` menuju DB & GAS. `WEBHOOK_HMAC_SECRET` hanya ada di `apps/api`. |

### 4.4 CLI Seeder Admin & Exit Criteria Phase 3
- Buat script `pnpm --filter @app/api seed-admin` (interaktif atau env `SEED_ADMIN_USER` + `SEED_ADMIN_PASS` sekali jalan; tidak menyimpan password default di repo).
- Uji Fastify `app.inject()` untuk memastikan:
  - Request tanpa JWT ke `/api/admin/bot/reset-session` → `401`.
  - Role `teknisi` mencoba `POST /api/opname/movements` atau `POST /api/admin/wpl/master/sync` → `403`.
  - `idempotency_cache` mencegah mutasi ganda saat retry `txnId`.

---

## 5. Rencana Eksekusi Detail: Phase 4 — `waha` (`GOWS`) & `apps/bot`

### 5.1 Struktur `apps/bot`
```text
apps/bot/
├── Containerfile
├── package.json               # dependencies: fastify, sharp, @zxing/library, tesseract.js, @app/shared
└── src/
    ├── main.ts                # dns.setDefaultResultOrder('ipv4first') di baris 1! Jalankan Fastify internal (:4100)
    ├── apiClient.ts           # panggilan terautentikasi ke http://api:4000/internal/bot/*
    ├── transport/
    │   ├── interface.ts       # WhatsAppTransport & InboundEnvelope
    │   └── waha/
    │       ├── webhook.ts     # POST /webhook/waha (wajib verifikasi HMAC X-Webhook-Hmac!)
    │       ├── client.ts      # POST /api/sendText, /api/sendImage, GET media URL (X-Api-Key)
    │       └── lidResolver.ts # @c.us -> SQLite lid_mappings -> GET /api/{session}/lids/{lid}
    ├── router/
    │   ├── commandRouter.ts   # Evaluasi GLOBAL ESCAPE (!menu, !batal, !help, !status) SEBELUM wizard!
    │   └── globalCommands.ts
    ├── modules/
    │   ├── stock/
    │   │   ├── opnameFlow.ts      # !cari, !opname, !tambah wizard (tervalidasi, tanpa '|' rapuh)
    │   │   └── barcodePipeline.ts # sharp().rotate().resize(1200).grayscale() -> @zxing/library -> tesseract.js
    │   └── wpl/
    │       ├── wplLaporFlow.ts    # !lapor 9-step menu bernomor, Target->%, jam mulai/selesai jujur, Sharp<=500KB
    │       ├── wplLanjutFlow.ts   # !lanjut memuat WI-xxxx terbuka dari _Pekerjaan
    │       └── wplRekapFlow.ts    # !rekap [gedung]
    └── views/
        ├── menuView.ts
        ├── opnameView.ts
        └── wplView.ts         # FUNGSI MURNI (data) => string agar 100% snapshot-testable!
```

### 5.2 Detail Teknis Wajib di Phase 4
1. **Verifikasi HMAC Webhook WAHA (`transport/waha/webhook.ts`):**
   - Konfigurasikan WAHA dengan `WHATSAPP_HOOK_HMAC_KEY`.
   - WAHA mengirim header `X-Webhook-Hmac` (SHA-512 HMAC hex dari raw body JSON). Gunakan `app.addContentTypeParser` / `fastify-raw-body` agar verifikasi HMAC memakai **raw bytes body asli** (bukan `JSON.stringify(req.body)` yang urutannya bisa bergeser!).
2. **Filter Event Masuk:**
   - Abaikan selain event `message`, abaikan `payload.fromMe === true`, abaikan `status@broadcast`, dan abaikan `@g.us` jika `WA_ALLOW_GROUPS=false`.
3. **Resolusi `rawFrom` vs `resolvedPhone`:**
   - Balasan **selalu** dikirim ke `rawFrom`. Jika `resolvedPhone` tidak ditemukan di `phone_bindings` atau `active === false`, catat LID/nomor dan balas pesan sopan berisi instruksi menghubungi Admin (tanpa pernah mengeksekusi mutasi Opname maupun WPL).
4. **Pengujian (`pnpm --filter @app/bot test`):**
   - Webhook simulator test menguji `!menu` / `!batal` memutus wizard `!lapor` di langkah ke-4 (`U1`), simulasi `@lid`, duplicate `messageId` idempotency, barcode/OCR sample fixtures, serta snapshot test seluruh `views/`.

---

## 6. Rencana Eksekusi Detail: Phase 5 — PWA `apps/web`

### 6.1 Stack & Struktur `apps/web`
- Paket: `vue`, `pinia`, `vue-router`, `vite`, `vite-plugin-pwa`, `idb`, `ulid`, `@zxing/browser`
- Struktur:
  - `src/styles/tokens.css`: *Warm Stone & Ivory* (`#F6F3EC`, `#FFFFFF`, `#1B3A4B`, `#B45F06`, `#000000`), minimal sentuh `44×44 px`.
  - `src/outbox/idbOutbox.ts`: simpan mutasi `{ txnId, module, action, payload, createdAt, status }` di IndexedDB saat offline atau jaringan gagal; dengarkan event `online` untuk replay berurutan; perlakukan `DUPLICATE_TXN` / `DUPLICATE_SUBMIT` sebagai sukses terekonsiliasi.
  - `src/domain/compressPhoto.ts`: resize sisi terpanjang `1200px`, JPEG kualitas `0.75` (`<= 500 KB`), wajib panggil `URL.revokeObjectURL` di `onBeforeUnmount` dan saat foto diganti (`U9`).
  - `src/views/`: `LoginView`, `HomeView`, `OpnameListView`, `OpnameNewView`, `OpnameLogView`, `WplFormView`, `WplRekapView`, `OutboxView`, `AdminView`.
  - `src/components/`: `BarcodeScannerModal.vue`, `CountModal.vue`, `AboutModal.vue` (`Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L · 2026`).
- **Larangan Keras Frontend:** dilarang `v-html` untuk data teks lapangan (`S4`/`S10`); dilarang `:key="idx"` (`U7`); ekspor CSV wajib melewati `escapeCsvCell()` (`S8`).

---

## 7. Rencana Eksekusi Detail: Phase 6 — Rootless Podman, Cloudflared & E2E

### 7.1 Blueprint `infra/compose.yaml` (5 Service Rootless Podman)
Semua kontainer berada di network internal `app_net`; **`waha` dan `bot` tidak memiliki `ports:` ke host**:

```yaml
services:
  waha:
    image: devlikeapro/waha:latest
    restart: unless-stopped
    userns_mode: keep-id
    environment:
      - WHATSAPP_DEFAULT_ENGINE=GOWS
      - WAHA_API_KEY=${WAHA_API_KEY}
      - WHATSAPP_HOOK_URL=http://bot:4100/webhook/waha
      - WHATSAPP_HOOK_EVENTS=message,session.status
      - WHATSAPP_HOOK_HMAC_KEY=${WHATSAPP_HOOK_HMAC_KEY}
      - WAHA_DASHBOARD_ENABLED=false
      - WAHA_SWAGGER_ENABLED=false
    volumes:
      - waha_sessions:/app/.sessions
    networks: [app_net]
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- --header=\"X-Api-Key: $${WAHA_API_KEY}\" http://127.0.0.1:3000/api/server/status >/dev/null || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 5

  api:
    build:
      context: ..
      dockerfile: apps/api/Containerfile
    restart: unless-stopped
    userns_mode: keep-id
    env_file: .env
    volumes:
      - app_data:/data
    networks: [app_net]
    healthcheck:
      test: ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:4000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
      interval: 20s
      timeout: 5s
      retries: 5

  bot:
    build:
      context: ..
      dockerfile: apps/bot/Containerfile
    restart: unless-stopped
    depends_on:
      - api
      - waha
    env_file: .env
    networks: [app_net]
    healthcheck:
      test: ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:4100/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
      interval: 20s
      timeout: 5s
      retries: 5

  web:
    build:
      context: ..
      dockerfile: apps/web/Containerfile
    restart: unless-stopped
    depends_on:
      - api
    networks: [app_net]
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 3

  cloudflared:
    image: cloudflare/cloudflared:latest
    restart: unless-stopped
    command: tunnel --no-autoupdate run --token ${CLOUDFLARED_TOKEN}
    depends_on:
      - web
    networks: [app_net]

volumes:
  app_data:
  waha_sessions:

networks:
  app_net:
    driver: bridge
```

### 7.2 Catatan Host Podman Linux (Ubuntu/Debian/Fedora/NAT VPS)
1. **Firewall Host (`ufw`):** jika host punya IPv6 publik, tutup semua port masuk (`ufw default deny incoming`, hanya buka SSH jika perlu) karena ingress aplikasi melewati outbound `cloudflared` tunnel.
2. **Persistensi Rootless:** jalankan `loginctl enable-linger $USER` agar `podman compose` atau unit Quadlet (`~/.config/containers/systemd/`) tidak mati saat sesi SSH ditutup.
3. **SELinux (Fedora/RHEL):** jika memakai bind-mount direktori host alih-alih named volume, tambahkan akhiran `:Z`.
4. **Swap 2 GB RAM VPS:** pada mesin 1–2 GB RAM, siapkan swap 2 GB bila menjalankan `tesseract.js` OCR agar OOM killer tidak mematikan kontainer.

---

## Status Akhir & Panduan Operasional (`Phase 0–6 Selesai`)

Seluruh 6 fase implementasi `app/` sudah dibangun dan terverifikasi:
- **Unit & Integration Tests:** `pnpm run test` lulus penuh (`@app/shared` 32 tes, `@app/api` 16 tes, `@app/bot` 12 tes, `@app/web` 11 tes).
- **Playwright Real Browser E2E:** `pnpm run test:e2e` lulus **6/6** (login, anti-XSS + mutasi Opname, kalkulator volume WPL, antrean offline IndexedDB Outbox + sinkronisasi ulang, Admin WAHA QR + binding operator, dan modal About PKL).
- **Hardening & OCI Containers:** `pnpm run audit:security` (**8/8** lulus), `infra/scripts/verify-bundle.ps1` (`LULUS`), serta 3 image Podman (`localhost/opname-{api,bot,web}:latest`) terbangun dengan user non-root dan lulus smoke test runtime.

Untuk menjalankan aplikasi di host nyata:
- **Windows PC tanpa domain pribadi:** ikuti panduan langkah demi langkah di [`set-up.md`](set-up.md) (menggunakan [`infra/scripts/init-env.ps1`](infra/scripts/init-env.ps1) dan [`infra/compose.local.yaml`](infra/compose.local.yaml)).
- **Linux VPS / server dengan domain (Cloudflare Tunnel + Quadlet):** ikuti [`docs/06-runbook.md`](docs/06-runbook.md).
