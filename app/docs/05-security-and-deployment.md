# 05 — Keamanan, RBAC, Deployment & Pengujian (`app/`)

> **Cakupan:** Matriks kepatuhan atas 11 temuan keamanan `BLUEPRINT.md` (`S1`–`S11`), matriks kontrol akses RBAC, skema konfigurasi `.env` *fail-fast*, arsitektur **rootless Podman** (`infra/compose.yaml` + `Containerfile` + Quadlet systemd) 5-service + Cloudflare Tunnel, piramida pengujian, serta *runbook* operasional.

---

## 1. Matriks Kepatuhan Keamanan (`BLUEPRINT.md` `S1`–`S11`)

Tidak ada satu pun temuan keamanan dari sistem lama yang dibiarkan terulang pada `app/`:

| ID Lama | Kerentanan di Sistem Lama | Kontrol Wajib pada `app/` | Verifikasi Otomatis |
|---|---|---|---|
| **S1** | Backdoor plaintext (`admin/admin123`, `iit_lead/...`) aktif saat GAS timeout | Zero akun hardcoded di kode web maupun API. Password di-hash **Argon2id** di SQLite; jika GAS timeout, API mengembalikan `503/504 TIMEOUT`, bukan fallback login palsu. | Grep CI melarang literal kredensial; tes integrasi memverifikasi GAS timeout tidak membuat sesi admin. |
| **S2** | Nomor admin hardcoded `6282139540559` saat env kosong | Config Zod **wajib gagal boot** bila env wajib kosong; seluruh operator & admin WA berasal dari tabel SQLite `phone_bindings`. | Unit test `env.test.ts` + boot check container. |
| **S3** | Seed LID admin hardcoded di kode sumber | Zero hardcoded `@lid`; peta LID dibangun dinamis lewat pairing resmi di DB. | Code review & tes `lidResolver.test.ts`. |
| **S4** | Stored XSS `kendala` → takeover `/api/request-pairing-code` | Vue dilarang memakai `v-html` untuk input user; CSP ketat (`script-src 'self' https://telegram.org`, `frame-ancestors 'self' https://web.telegram.org`, zero `unsafe-eval`/wildcard); semua route kontrol WAHA, konfigurasi live Telegram, & binding di balik `requireAuth` + `requireRole('admin')`; `/internal/bot/admin/*` & `/internal/telegram/reload` dilindungi `X-Internal-Bot-Secret` + validasi admin SQLite + proteksi anti *self-lockout*; token bot & Mini App URL dienkripsi AES-256-GCM; webhook WAHA dilindungi `X-Webhook-Hmac` & Telegram oleh `X-Telegram-Bot-Api-Secret-Token`. | `scripts/security-audit.mjs` larang `v-html`; tes Vitest & Playwright XSS + auth RBAC. |
| **S5** | Password plaintext dikirim ke `api.qrserver.com` & dicetak ke QR badge | Tidak pernah membuat QR berisi password; QR pairing WAHA hanya diteruskan lewat endpoint `admin` ber-JWT (zero domain QR eksternal di CSP). | Security review & peniadaan panggilan domain QR eksternal di CSP. |
| **S6** | Password plaintext di POST body & dibandingkan plaintext | Login hanya lewat HTTPS (Cloudflare Tunnel), diverifikasi server menggunakan `argon2.verify()` + cookie `HttpOnly; SameSite=Lax; Secure`. | Unit test hashing Argon2id. |
| **S7** | Normalisasi role diam-diam mengangkat hak tulis (`IIT` → `staff`) | Role baku terbatas pada `admin \| gudang \| teknisi \| viewer`; enum tidak dikenal ditolak `403 FORBIDDEN`. | Unit test `rbac.test.ts`. |
| **S8** | CSV formula injection (`=`, `+`, `-`, `@`) | Helper bersama `escapeCsvCell()` & `sanitizeCell_()` di `@app/shared` membungkus prefix berbahaya saat export CSV dan sebelum menulis ke Sheets. | Unit test `sanitize.test.ts`. |
| **S9** | Endpoint sensitif `/api/reset-session`, `/api/simulate`, `/api/request-pairing-code` tanpa auth | Tidak ada endpoint `/api/simulate` ke data produksi; seluruh route `/api/admin/*` wajib JWT role `admin`; `/internal/bot/*`, `:4100`, dan `:3000` WAHA hanya di network internal Podman (`0` port publik) + `WAHA_API_KEY`. | Tes endpoint tanpa token → wajib `401 Unauthorized`; scan port publik `waha`/`bot` = kosong. |
| **S10** | `auth_info_baileys` & `.env` ter-commit / masuk zip rilis | `.gitignore`, `.containerignore`, dan skrip `verify-bundle.ps1` menolak mentah-mentah jika `.env`, `*.db`, atau `waha_sessions/` masuk ke repositori atau arsip rilis. | CI secret scan + `verify-bundle.ps1`. |
| **S11** | `.env.example` membocorkan ID & hash produksi | `infra/.env.example` hanya berisi placeholder jelas (`<isi-32-char-hex>`, `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`). | Skrip cek di CI agar tidak ada URL deployment asli di `.env.example`. |

---

## 2. Matriks Autentikasi & RBAC

| Fitur / Endpoint | `admin` | `gudang` | `teknisi` | `viewer` | Catatan |
|---|---|---|---|---|---|
| **Login / Refresh / Logout / Mini App `/api/auth/telegram-webapp`** | Ya | Ya | Ya | Ya | Refresh token rotasi SHA-256 untuk Web login; Mini App memverifikasi `initData` HMAC-SHA256 (`WebAppData`, maks 300 dtk) + cek live `telegram_bindings.active`. |
| **Opname: Baca & Cari (`/api/opname/items*`)** | Ya | Ya | Opsional (`VIEW_ONLY`) | Ya | — |
| **Opname: Mutasi `+`/`-`/`=` & Set Bad** | Ya | Ya | **Tidak** *(kecuali diizinkan eksplisit)* | Tidak | Wajib menyertakan `txnId` valid. |
| **Opname: Tambah Item Baru (`/api/opname/items` POST)** | Ya | Ya | Tidak | Tidak | — |
| **WPL: Baca Master, Pekerjaan, Rekap, Laporan** | Ya | Ya | Ya | Ya | — |
| **WPL: Submit Laporan Progres (`/api/wpl/reports` POST)** | Ya | Tidak *(kecuali `allow_wpl`)* | Ya | Tidak | Mengirim `source: 'web'` dan `user` dari akun JWT terautentikasi *(bukan input bebas form)*. |
| **WPL: Sync Master Eksternal (`/api/wpl/master/sync`)** | **Ya** | Tidak | Tidak | Tidak | Dicatat ke `audit_events`. |
| **Admin: Binding WA & Telegram, Pairing Bot, Reset Sesi WA** | **Ya** | Tidak | Tidak | Tidak | Semua aksi sensitif dicatat ke `audit_events` (`channel: 'web' \| 'whatsapp' \| 'telegram'`). |
| **GAS Admin Destruktif (`setup`, `format`, `dummy`, `clean`)** | **TIDAK ADA** | **TIDAK ADA** | **TIDAK ADA** | **TIDAK ADA** | Hanya boleh dijalankan manual dari menu Google Sheets (`02-gas-integration-contract.md` §6). |

> **Aturan Atribusi Operator Jujur:** Pada jalur Web, kolom `by` (Opname) dan `user` (WPL) **diambil otomatis dari `req.user.displayName` hasil JWT**, bukan dari field teks yang bisa diketik palsu sebagai orang lain (`BLUEPRINT.md` §10 Fase 8 *"audit actor di setiap tulisan"*). Untuk akun mesin khusus di tablet gudang bersama yang bersifat shared, mode pemilih operator hanya aktif jika admin menandai akun sebagai `shared_kiosk` dan tetap mencatat ID kiosk + nama operator di `_Audit`/log.

---

## 3. Skema Environment & Validasi *Fail-Fast* (`infra/.env.example`)

Semua variabel divalidasi oleh Zod (`@app/shared/src/env.ts`) saat `api` atau `bot` menyala. Jika satu variabel wajib hilang atau terlalu pendek, proses langsung berhenti dengan pesan jelas dan exit code `1`:

```dotenv
# === Runtime Umum ===
NODE_ENV=production
TZ=Asia/Jakarta
LOG_LEVEL=info

# === Gateway API (apps/api) ===
API_HOST=0.0.0.0
API_PORT=4000
SQLITE_PATH=/data/app.db
CORS_ORIGIN=https://opname.domain-anda.example

# Rahasia JWT & Sesi (WAJIB minimal 32 karakter acak)
JWT_ACCESS_SECRET=<generate-64-hex-chars>
JWT_REFRESH_SECRET=<generate-64-hex-chars>
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d

# Jembatan Internal apps/api <-> apps/bot <-> waha (WAJIB minimal 32 karakter acak)
INTERNAL_BOT_SECRET=<generate-64-hex-chars>
API_INTERNAL_URL=http://api:4000
BOT_INTERNAL_URL=http://bot:4100

# === Integrasi Channel Bot ===
# Gunakan "waha" bila WA_ENABLED=true (atau kosongkan jika Telegram saja)
COMPOSE_PROFILES=waha

# === Channel WhatsApp (devlikeapro/waha) ===
WA_ENABLED=true
# compose.yaml otomatis memulai dan menyambungkan ulang sesi WAHA_SESSION saat PC/kontainer restart
WAHA_BASE_URL=http://waha:3000
WAHA_API_KEY=<generate-64-hex-chars>
WAHA_SESSION=default
WHATSAPP_DEFAULT_ENGINE=GOWS
WHATSAPP_HOOK_URL=http://bot:4100/webhook/waha
WHATSAPP_HOOK_EVENTS=message,session.status
WHATSAPP_HOOK_HMAC_KEY=<generate-64-hex-chars>
WAHA_DASHBOARD_ENABLED=false
WAHA_SWAGGER_ENABLED=false

# === Channel Telegram Bot (@BotFather) ===
TELEGRAM_ENABLED=false
TELEGRAM_BOT_TOKEN=
# polling (rekomendasi lokal/Windows tanpa domain) | webhook (butuh HTTPS publik)
TELEGRAM_MODE=polling
TELEGRAM_WEBHOOK_URL=
TELEGRAM_WEBHOOK_SECRET=<generate-64-hex-chars>

# === Integrasi Google Apps Script Web Apps ===
OPNAME_GAS_EXEC_URL=https://script.google.com/macros/s/<OPNAME_DEPLOYMENT_ID>/exec
OPNAME_WEBHOOK_SECRET=<generate-64-hex-chars-sama-dengan-Script-Property-OpName>

WPL_GAS_EXEC_URL=https://script.google.com/macros/s/<WPL_DEPLOYMENT_ID>/exec
WPL_WEBHOOK_SECRET=<generate-64-hex-chars-sama-dengan-Script-Property-WaBot>

# === Kebijakan Bot Worker (apps/bot) & Mini App (Opsional) ===
BOT_HOST=0.0.0.0
BOT_PORT=4100
WA_ALLOW_GROUPS=false
TELEGRAM_ALLOW_GROUPS=false
TELEGRAM_MINI_APP_URL=

# === Cloudflare Tunnel ===
CLOUDFLARED_TOKEN=<token-tunnel-dari-cloudflare-zero-trust>
```

*(Validasi channel di `env.ts` memastikan minimal satu channel aktif: `WA_ENABLED=true` atau `TELEGRAM_ENABLED=true`; bila `TELEGRAM_MODE=webhook`, `TELEGRAM_WEBHOOK_URL` wajib `https://` dan `TELEGRAM_WEBHOOK_SECRET` wajib `>= 32` karakter.)*

---

## 4. Topologi Rootless Podman (`infra/compose.yaml` & Quadlet)

Berbeda dari sistem lama (`B2` — di mana bot tidak pernah masuk compose), seluruh layanan dijalankan menggunakan **rootless Podman** / **Docker Compose** dalam container terpisah pada jaringan internal `app_net` (service `waha` memakai `profiles: ["waha"]` agar hanya berjalan ketika `WA_ENABLED=true`, sedangkan Nginx `web` meneruskan `/api/` ke `api:4000` dan `/webhook/telegram` ke `bot:4100`):

```text
                    Internet (HTTPS)
                           │
                  ┌────────▼────────┐
                  │   cloudflared   │  (Outbound tunnel only, nol port host terbuka)
                  └────────┬────────┘
                           │ Podman network: app_net
                  ┌────────▼────────┐
                  │       web       │  Nginx unprivileged: PWA static + proxy /api -> api:4000
                  │   (:8080 int)   │  Header CSP, X-Frame-Options, nosniff
                  └────────┬────────┘
                           │
         ┌─────────────────┴─────────────────┐
         ▼                                   ▼
┌─────────────────┐  /internal/*    ┌─────────────────┐  Webhook HMAC   ┌──────────────────┐
│       api       │◀───────────────▶│       bot       │◀───────────────▶│       waha       │
│ Fastify + SQLite│   (JWT/Secret)  │ Router + Sharp/ │  & X-Api-Key    │ devlikeapro/waha │
│ Vol: app_data   │                 │ ZXing + OCR     │  (:3000 int)    │ Engine: GOWS     │
└────────┬────────┘                 └─────────────────┘                 │ Vol:waha_sessions│
         │ HTTPS POST + HMAC (redirect: follow)                         └──────────────────┘
         ▼
 Google Apps Script Web Apps (OpName & WPL ProgressLogger)
```

### Aturan Konfigurasi Khusus Rootless Podman
1. **Rootless by Default (`userns_mode: keep-id`):** volume `app_data:/data` dan `waha_sessions:/app/.sessions` tetap mengikuti UID pengguna non-root di host sehingga bebas error `EACCES` tanpa perlu daemon root Docker.
2. **Label SELinux (`:Z`):** pada distro Linux ber-SELinux (Fedora, CentOS Stream, RHEL, Alma/Rocky), tambahkan flag `:Z` pada volume bind-mount (`./data/app:/data:Z`), sedangkan named volume Podman sudah otomatis di-relabel.
3. **Auto-Start Setelah Reboot / Logout (`loginctl`):**
   - Pada host Linux, aktifkan linger sekali saja agar kontainer rootless terus berjalan meski user tidak sedang login SSH/desktop:
     ```bash
     loginctl enable-linger $USER
     ```
   - Gunakan unit **Podman Quadlet** (`infra/quadlet/*.container` → `~/.config/containers/systemd/`) + `systemctl --user enable --now app-waha.service ...`, **atau** jalankan stack via `podman compose -f infra/compose.yaml up -d`.
4. **Nol Port Publik pada `waha` & `bot`:** port `3000` (WAHA) dan `4100` (Bot Webhook) **tidak** di-publish (`ports:` kosong) ke interface host; hanya kontainer di dalam `app_net` yang dapat menjangkaunya.
5. **Healthcheck Nyata:**
   - `api`: `GET http://127.0.0.1:4000/health/live` (cek SQLite read OK).
   - `bot`: `GET http://127.0.0.1:4100/health/live` + `dns.setDefaultResultOrder('ipv4first')` aktif.
   - `waha`: `GET http://127.0.0.1:3000/api/server/status` (dengan `X-Api-Key`).
   - `web`: `GET http://127.0.0.1:8080/healthz`.

---

## 5. Piramida Pengujian & Verifikasi CI

| Lapisan Uji | Tooling | Cakupan Wajib |
|---|---|---|
| **1. GAS Webhook Contract Tests** | Node test runner di `Opname/tests/` & `WPL/apps-script/tests/` | HMAC validasi, anti-replay nonce, clock skew ±300s, penolakan `opname.setup` / `wpl.setup` (`ACTION_FORBIDDEN`), normalisasi envelope. |
| **2. Shared Domain Unit Tests** | Vitest (`packages/shared`) | `env.ts` fail-fast, HMAC signer deterministik, kalkulator progres & volume, `sanitizeCell` anti formula-injection, parser `+N`/`-N`/`=N`. |
| **3. API Integration Tests** | Vitest + Fastify `inject()` + in-memory/temp SQLite | Login/refresh rotation, Argon2id, RBAC 401/403 per role, proxy Opname & WPL ke mock GAS server, idempotency cache untuk `DUPLICATE_TXN`. |
| **4. Bot Router & View Tests** | Vitest + WAHA & Telegram Mocks + Snapshot (`apps/bot`) | Validasi signature `X-Webhook-Hmac` & `X-Telegram-Bot-Api-Secret-Token`, global escape (`!menu`/`/menu`, `!batal`/`/batal` di tengah langkah 4), resolusi `@lid` & reply ke `rawFrom`, `callback_query` inline keyboard, pipeline barcode ZXing + OCR pada sampel gambar uji, idempotency `envelope.messageId`, routing simultan WA + Telegram, snapshot view. |
| **5. Web & E2E Tests** | Vitest + Vue Test Utils + Playwright (`apps/web`) | Search key isolation (`:key="item.id"`), XSS guard (`<script>`/`<img onerror>` di keterangan), offline outbox IndexedDB → replay otomatis saat online, alur admin proxy WAHA. |
| **6. Security & Bundle Hygiene** | PowerShell/Bash check di CI | Verifikasi `.env.example` bebas secret asli, `git ls-files` bebas `.env` / `*.db` / `waha_sessions`, serta uji `podman compose -f infra/compose.yaml config`. |

---

## 6. Backup, Pemantauan & Incident Runbook

### 6.1 Backup Harian Otomatis
- **Google Sheets (`OpName`, `WaBot`, Master Eksternal):** dapat di-snapshot otomatis mingguan via Google Drive revision/copy atau jadwal export XLSX read-only.
- **SQLite (`app.db`):** dijalankan lewat skrip `infra/scripts/backup-sqlite.ps1` (memakai perintah aman `sqlite3 app.db ".backup '/backups/app_YYYYMMDD.db'"`, **jangan** salin file mentah saat transaksi berjalan agar tidak merusak WAL). Retensi disarankan 14 hari terakhir.

### 6.2 Prosedur Insiden Utama
1. **Bot WhatsApp Logout / Sesi WAHA Terputus (`STOPPED` / `FAILED`):**
   - Admin login ke Web Companion `/admin` → klik **Restart / Reset Sesi WA** (hanya mereset sesi pada volume `waha_sessions/`, tidak mengganggu `app.db` maupun Google Sheets) → pindai ulang QR atau masukkan 8-digit Pairing Code baru.
2. **Kebocoran Secret Webhook GAS atau WAHA (`OPNAME_WEBHOOK_SECRET`, `WPL_WEBHOOK_SECRET`, `WAHA_API_KEY`, `WHATSAPP_HOOK_HMAC_KEY`):**
   - Generate 64 hex karakter baru → perbarui di `.env` dan/atau *Script Properties* GAS terkait → recreate service terdampak via Podman (`podman compose -f infra/compose.yaml up -d api bot waha`). Zero downtime bagi operator sheet-native.
3. **Peringatan `SIGNATURE_INVALID` dari Segel `About.gs`:**
   - Menandakan metadata author/institusi PKL di `About.gs` dimodifikasi atau tidak sinkron; kembalikan `About.gs` ke revisi resmi `v1.0.0` dan verifikasi ulang dengan skrip integritas lokal.
