# Master Plan Implementasi — `app/` (`wabot` + Web/Mobile PWA Companion)

> **Fase Saat Ini:** `Phase 0–8 Selesai & Terverifikasi ✅` · **Langkah Operator Host:** Setup Windows Docker/Podman tanpa domain via [`set-up.md`](set-up.md), atau deploy produksi Linux/Cloudflare via [`docs/06-runbook.md`](docs/06-runbook.md)  
> **Target Integrasi:** Backend GAS [`Opname/`](../Opname/README.md) (`1Eokj-PrYT1tXshQznLV4Qpc6PMEpnfqkfXG-RFk99ZIvfwENGG0SEkg9`) dan [`WPL/`](../WPL/apps-script/README.md) (`1siIruRfNeCskJer3x0AC9Rq6RAaiVSmpXPS7IfUE2bQjh3DcUEtUURIh`)  
> **Dokumen Pendukung:** [`set-up.md`](set-up.md) · [`IMPLEMENTATION_GUIDE.md`](IMPLEMENTATION_GUIDE.md) · [`01-architecture.md`](docs/01-architecture.md) · [`02-gas-integration-contract.md`](docs/02-gas-integration-contract.md) · [`03-wabot-spec.md`](docs/03-wabot-spec.md) · [`04-web-companion-spec.md`](docs/04-web-companion-spec.md) · [`05-security-and-deployment.md`](docs/05-security-and-deployment.md) · [`06-runbook.md`](docs/06-runbook.md) · [`07-windows-beginner-setup.md`](docs/07-windows-beginner-setup.md) · [`08-phase7-print-card-and-faq.md`](docs/08-phase7-print-card-and-faq.md)

---

## Ringkasan Eksekutif Rencana

Implementasi `app/` telah diselesaikan dalam **8 fase berurutan** agar setiap lapisan dapat diuji secara terpisah sebelum digabungkan:

1. **Phase 0 (Decision Gate):** Mengunci 5 keputusan operasional (termasuk runtime **rootless Podman** + nomor khusus + **WAHA `GOWS`**).
2. **Phase 1 (GAS Webhook Bridges):** Menambahkan adaptor `Webhook.gs` tipis dan bertanda tangan HMAC ke proyek Apps Script `Opname` dan `WPL`, lalu men-deploy keduanya sebagai GAS Web App tanpa mengganggu operasional Google Sheets yang sudah berjalan.
3. **Phase 2 (Monorepo & `@app/shared`):** Menyiapkan `pnpm` workspace, model data kanonik tunggal, skema Zod, dan klien GAS dengan penanganan redirect `302 Found`, timeout, dan `txnId` idempotency.
4. **Phase 3 (Unified BFF API — `apps/api`):** Membangun gateway Fastify + SQLite untuk autentikasi JWT + RBAC, *binding* nomor WhatsApp ke identitas operator, proxy admin ke internal WAHA API (pairing QR/code & status sesi), serta proxy aman ke kedua GAS.
5. **Phase 4 (WhatsApp Gateway `waha` + Bot Worker `apps/bot`):** Menjalankan kontainer `devlikeapro/waha` (`GOWS`) secara internal dan membangun `apps/bot` dengan `WhatsAppTransport`, penerima signed webhook + `X-Api-Key`, resolusi LID, router non-trapping, modul Stock Opname (termasuk pipeline foto barcode/OCR), modul WPL (baru/lanjut/rekap/volume→%), dan view murni yang dapat di-snapshot test.
6. **Phase 5 (Web & Mobile PWA — `apps/web`):** Membangun antarmuka Vue 3 + TS (*Warm Stone & Ivory*) dengan Service Worker offline-first, IndexedDB Outbox, scanner kamera barcode, kalkulator volume WPL, panel Admin pairing WA, dan modal About PKL.
7. **Phase 6 (Security Audit & Packaging):** Audit S1–S11, Playwright E2E, Compose Docker/Podman, Quadlet systemd, & Runbook produksi.
8. **Phase 7 (A4 Print Cards & Dual-Engine FAQ):** Menambahkan Kartu Material A4 (`4/A4` Code128B pure TS di PWA `/opname/print` dan GAS `PrintCard.gs`) serta Dual-Engine FAQ + Tracker Pengadaan (`!faq` non-destruktif di bot & `/faq` di PWA).
9. **Phase 8 (Dual-Channel Telegram Bot, Rich Menus & Optional Mini Apps):** Menambahkan channel **Telegram Bot (`@BotFather`)** dengan `TelegramTransport` (`polling` & `webhook`), sub-menu inline bertingkat (`menu:stock`, `menu:wpl`, `menu:faq`), **Panel Kontrol Admin** di bot (`/admin`, approval pending 1-ketuk, kelola operator TG/WA, audit log), pengaturan **Token Bot & Mini App URL secara *live* dari Admin Web (`/admin`)** (`004_bot_runtime_config.sql` terenkripsi AES-256-GCM + hot-reload `POST /internal/telegram/reload` tanpa restart), serta dukungan opsional **Telegram Mini Apps** (`/app`, tombol menu `Buka App`, auto-login `initData` HMAC-SHA256) dengan WAHA tetap opsional via `COMPOSE_PROFILES`.

---

## Peta Dependensi Antar Fase

```text
Phase 0 (Decision Gate — D0.1..D0.5 Terkunci)
   │
   ├──▶ Phase 1 (GAS Webhook.gs di Opname & WPL + Live Deploy)
   │       │
   └──▶ Phase 2 (pnpm Monorepo + packages/shared + GAS Client + Vitest)
           │
           ├──▶ Phase 3 (apps/api BFF + Auth JWT + SQLite + WAHA Admin Proxy)
           │       │
           │       ├──▶ Phase 4 (waha GOWS + apps/bot Transport/Router/OCR/Wizards)
           │       │
           │       └──▶ Phase 5 (apps/web Vue 3 PWA + Offline Outbox + Admin UI)
           │
           ├──▶ Phase 6 (Security Audit S1–S11 + E2E + Rootless Podman/Cloudflared)
           │
           ├──▶ Phase 7 (A4 Material Print Cards + Dual-Engine FAQ !faq & /faq)
           │
           └──▶ Phase 8 (Dual-Channel Telegram Bot + Optional WAHA Compose Profile)
```

---

## Phase 0 — Decision Gate (Keputusan Operasional Terkunci)

Status keputusan pra-implementasi untuk menjalankan `app/`:

| # | Keputusan | Ketetapan | Catatan & Dampak Implementasi |
|---|---|---|---|
| **D0.1** | **Target Hosting Bot & Web** | ✅ **Self-hosted machine dengan rootless Podman** (`podman compose` / Quadlet) + **Cloudflare Tunnel (`cloudflared`)** | Zero port forwarding di router; volume `app_data` & `waha_sessions` memakai UID mapping `keep-id` + `loginctl enable-linger` (bila host Linux). |
| **D0.2** | **Gateway WhatsApp & Nomor Bot** | ✅ **Nomor khusus sudah tersedia** + **WAHA (`devlikeapro/waha`, `2026.6.1+` unified free image, engine `GOWS`)** di balik interface `WhatsAppTransport` | \$0 biaya per-pesan, mendukung penuh media & webhook HMAC, ~50–100 MB RAM (tanpa Chromium), serta siap ditukar ke Meta Cloud API nanti tanpa mengubah flow Opname/WPL. |
| **D0.3** | **Sumber Kebenaran Otorisasi Nomor WA** | ✅ **Tabel `phone_bindings` + `lid_mappings` di SQLite `apps/api`** + sinkron `Astatus ✅` via tab `Operator` WPL | Menutup bug lama `BLUEPRINT.md` `B3`/`B4` di mana `setupUsersSheet()` menghapus kolom nomor HP. |
| **D0.4** | **Kebijakan Pengaturan Bot & Pairing** | ✅ **Hanya lewat Web Admin (JWT `admin`)** mem-proxy REST API internal WAHA (`:3000` tertutup dari publik) | Mencegah pengambilalihan akun admin lewat chat liar maupun endpoint pairing terbuka (`S2`, `S4`, `S9`). |
| **D0.5** | **Kebijakan Foto ke Google Sheets** | ✅ **Kompresi maks `1200px` / `<= 500 KB` JPEG** sebelum dikirim ke GAS (Drive `Opname Foto` & `WPL-Foto-Laporan` + SHA-256 di `_Audit`) | Menghindari batas payload/timeout GAS Web App dan menjaga konsistensi bukti fisik. |

### Exit Criteria Phase 0
- Kelima keputusan `D0.1`–`D0.5` terkunci; siapkan OS mesin host (Linux / Windows+WSL2) & jalankan instalasi Podman sebelum Phase 6.

---

## Phase 1 — GAS Webhook Bridges (`Opname/` & `WPL/`) *(Selesai & Terverifikasi Live ✅)*

> **Tujuan:** Membuka jalur HTTP JSON terautentikasi ke fungsi domain yang *sudah ada* di kedua GAS tanpa menyentuh logika inti atau merusak penggunaan sheet-native saat ini.  
> **Rujukan Detail:** [`docs/02-gas-integration-contract.md`](docs/02-gas-integration-contract.md) · **Skrip Smoke Test:** [`scripts/verify-gas-webhooks.mjs`](scripts/verify-gas-webhooks.mjs)

### Status Pekerjaan Kode
1. ✅ **`Opname/`** (`Webhook.gs` & pendukung):
   - Selesai: `D:\MyCode\PKL\Opname\Opname\src\Webhook.gs`, `PROP_WEBHOOK_SECRET` di `Config.gs`, `"webapp"` di `appsscript.json`, `.clasp.json`, `.env.example`, dan tes kontrak di `tests/integration_harness.js` (**411/411 pass**).
2. ✅ **`WPL/`** (`Webhook.gs` & pendukung):
   - Selesai: `D:\MyCode\PKL\Opname\WPL\apps-script\src\Webhook.gs`, `svcListOperators()` + JSDoc `source: 'web'` di `Service.gs`, `PROP_WEBHOOK_SECRET` di `Config.gs`, `"webapp"` di `appsscript.json`, `.clasp.json`, `.env.example`, dan tes kontrak di `tests/run_tests.js` (**147/147 pass**).
3. ✅ **Skrip Verifikasi Smoke:** [`scripts/verify-gas-webhooks.mjs`](scripts/verify-gas-webhooks.mjs) (`--self-test` & **12/12** probe live lulus).
4. ✅ **Push ke Apps Script:** `clasp push --force` berhasil mendorong **25 file** ke `Opname` dan **23 file** ke `WPL`.

### Deploy Browser & Keamanan Secret
1. ✅ Kedua Script Editor (**OpName** & **ProgressLogger WPL**) sudah diisi `WEBHOOK_HMAC_SECRET` dan dideploy sebagai Web App (`Execute as: Me`, `Who has access: Anyone`).
2. ⚠️ **Rotasi sebelum produksi:** Pastikan menukar `WEBHOOK_HMAC_SECRET` di *Script Properties* ke secret produksi baru (simpan hanya di `infra/.env` lokal, jangan di git/chat) lalu jalankan ulang `node scripts/verify-gas-webhooks.mjs --env infra/.env`.

### Exit Criteria & Verifikasi Phase 1
- ✅ `node WPL/apps-script/tests/run_tests.js` (**147/147**), `node Opname/tests/integration_harness.js` (**411/411**), dan `--self-test` hijau.
- ✅ Smoke script `node app/scripts/verify-gas-webhooks.mjs` melawan `/exec` live **12 / 12 lulus** (`GET` ping, `SIGNATURE_INVALID`, `ACTION_FORBIDDEN` untuk `opnameSetup`/`wplSetup`, serta `opname.health`, `opname.search`, `opname.logs`, `wpl.health`, `wpl.bootstrap`, `wpl.operators.list` = `ok: true`).

---

## Phase 2 — Monorepo Foundation & `@app/shared` *(Selesai & Terverifikasi ✅)*

> **Tujuan:** Menyiapkan struktur `pnpm` monorepo yang bersih, config *fail-fast*, tipe domain kanonik tunggal, serta klien GAS yang tangguh terhadap HTTP `302` dan *retry*.  
> **Rujukan Detail:** [`docs/01-architecture.md`](docs/01-architecture.md), [`docs/02-gas-integration-contract.md`](docs/02-gas-integration-contract.md)

### Ruang Lingkup Pekerjaan
1. Inisialisasi `D:\MyCode\PKL\Opname\app\package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, ESLint/TypeScript strict (`noUncheckedIndexedAccess`, `strict: true`).
2. Buat `packages/shared/`:
   - `src/env.ts`: skema Zod untuk konfigurasi server & bot — wajib *throw* pada startup jika secret kosong atau `< 32` karakter (menutup `S11`).
   - `src/types/`: model kanonik `ApiEnvelope<T>`, `OpnameItem`, `OpnameMovementInput`, `WplMasterPoint`, `WplWorkItem`, `WplReportInput`, `WplRekapBuilding`, `OperatorBinding`.
   - `src/gas/signer.ts` & `src/gas/client.ts`: pembangun payload `{ v: 1, auth: { ts, nonce, sig }, action, payload }`, penangan `fetch(..., { redirect: 'follow' })`, `AbortController` timeout (misal 25s read / 45s upload foto), *exponential backoff* + jitter untuk error jaringan sementara, serta normalisasi envelope `Opname` (`success`) dan `WPL` (`ok`) ke satu bentuk kanonik.
   - `src/validators/`: fungsi bersama validasi progres `0..100`, parsing `+N`/`-N`/`=N`, kalkulasi volume→persen, sanitasi teks anti-formula-injection (`=`, `+`, `-`, `@`).
3. Buat `infra/.env.example` bersih berisi placeholder kosong tanpa nilai/ID produksi nyata (`S11`).

### Exit Criteria & Verifikasi Phase 2
- `pnpm --filter @app/shared build` dan `pnpm --filter @app/shared test` (Vitest) lulus 100%.
- Tes unit memverifikasi `signPayload()` cocok dengan implementasi `Utilities.computeHmacSha256Signature` GAS, dan normalisasi envelope menstandardisasi `{ success }` & `{ ok }`.

---

## Phase 3 — Unified Backend Gateway (`apps/api`) *(Selesai & Terverifikasi ✅)*

> **Tujuan:** Menyediakan satu server HTTP aman di balik Cloudflare Tunnel untuk autentikasi pengguna web, kontrol & status bot via IPC internal, manajemen *binding* nomor WhatsApp, dan audit log aplikasi.  
> **Rujukan Detail:** [`docs/01-architecture.md`](docs/01-architecture.md), [`docs/05-security-and-deployment.md`](docs/05-security-and-deployment.md)

### Ruang Lingkup Pekerjaan
1. Setup Fastify + TypeScript dengan Helmet, CORS terkonfigurasi ketat, `@fastify/rate-limit`, JSON body limit yang terukur (`6mb` untuk foto terkompresi), dan logger Pino terstruktur (redaksi otomatis token/password/secret).
2. Setup SQLite (Node 26 built-in `node:sqlite` + migrasi SQL terversi di `apps/api/src/db/migrations/`, tanpa addon C++ eksternal):
   - `users` (username, `display_name`, `password_hash` via Argon2id `node:crypto`, `role`: `admin | gudang | teknisi | viewer`, `active`).
   - `refresh_tokens` (hash token rotasi, `expires_at`, `revoked_at`).
   - `phone_bindings` (`phone_e164` PK, `operator_name`, `role`, `allow_opname`, `allow_wpl`, `active`, `bound_by`, `updated_at`).
   - `lid_mappings` (`lid` PK, `phone_e164`, `source`, `updated_at`) agar resolusi LID dari WAHA persisten lintas restart.
   - `audit_events` (jejak login, binding nomor, restart/logout sesi WAHA, perubahan master, dengan aktor nyata).
   - `idempotency_cache` / cache ringan (respons `txnId` 24 jam + read-only cache titik master WPL & item Opname untuk mempercepat UI saat offline/lambat, sambil tetap menganggap GAS sebagai *source of truth*).
3. CLI Seeder Admin Pertama (`pnpm --filter @app/api seed-admin` atau `node apps/api/dist/cli/seedAdmin.js`): membaca env `SEED_ADMIN_USER` / `SEED_ADMIN_PASS` / `SEED_ADMIN_NAME`, flag `--username` / `--password` / `--name`, atau prompt TTY interaktif — **tidak ada password default hardcoded di kode** (`S1`).
4. Endpoint REST terotorisasi JWT (`requireAuth` + `requireRole(...)`):
   - `/api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`, `/api/auth/me`
   - `/api/opname/*` (`GET /items`, `GET /items/:id`, `POST /movements`, `POST /items`, `POST /bad-flag`)
   - `/api/wpl/*` (`GET /bootstrap`, `GET /master`, `GET /jobs`, `POST /reports`, `GET /reports`, `GET /rekap`, `POST /master/sync` [admin only])
   - `/api/admin/*` (`GET/POST/PATCH/DELETE /phone-bindings`, `GET /bot/status`, `POST /bot/pairing-code`, `GET /bot/qr`, `POST /bot/reset-session`, `GET /health/deep` — mem-proxy WAHA REST API secara aman memakai `WAHA_API_KEY`)
   - Internal Bot Bridge (`/internal/bot/*`): dilindungi `INTERNAL_BOT_SECRET` khusus komunikasi `apps/bot` ↔ `apps/api` di jaringan internal Podman.

### Exit Criteria & Verifikasi Phase 3
- `curl -X POST http://localhost:4000/api/admin/bot/reset-session` tanpa JWT mengembalikan `401 Unauthorized` (menutup `S9`).
- Role `teknisi` ditolak `403 Forbidden` saat mencoba mutasi stok Opname atau membuka endpoint `/api/admin/*`, kecuali diberi izin eksplisit.
- Integration test Fastify `inject()` dengan mock GAS server lulus semua skenario RBAC, idempotency replay, dan validasi input.

---

## Phase 4 — Gateway WAHA (`GOWS`) & Bot Worker Terisolasi (`apps/bot`) *(Selesai & Terverifikasi ✅)*

> **Tujuan:** Menghubungkan `devlikeapro/waha` (`GOWS`) yang ringan & stabil ke pekerja bot TypeScript terisolasi dengan router anti-jebakan wizard, resolusi LID, barcode→OCR, dan pengujian end-to-end berbasis webhook simulasi.  
> **Rujukan Detail:** [`docs/03-wabot-spec.md`](docs/03-wabot-spec.md)

### Ruang Lingkup Pekerjaan
1. Layanan Gateway WAHA (`waha` container):
   - Jalankan `devlikeapro/waha` (`2026.6.1+`) dengan `WHATSAPP_DEFAULT_ENGINE=GOWS`, volume persisten `waha_sessions:/app/.sessions`, **`0` port publik** ke internet/host, wajib `WAHA_API_KEY`, dan event webhook bertanda tangan HMAC (`WHATSAPP_HOOK_HMAC_KEY`, `X-Webhook-Hmac`) diarahkan ke `http://bot:4100/webhook/waha`.
   - Set `WAHA_DASHBOARD_ENABLED=false` (atau internal-only); seluruh aksi pairing QR/Pairing Code dilayani lewat `apps/api` → Web Admin ber-JWT (`S4`/`S9`).
2. `apps/bot` Worker & Abstraksi `WhatsAppTransport`:
   - Interface `WhatsAppTransport` dengan implementasi pertama **`WahaTransport`** (`POST /webhook/waha` memverifikasi `X-Webhook-Hmac`, mengunduh media melalui endpoint WAHA dengan `X-Api-Key`, dan membalas lewat `POST /api/sendText` / `POST /api/sendImage`), menjaga batas bersih jika kelak menambah `MetaCloudApiTransport`.
   - `dns.setDefaultResultOrder('ipv4first')` di entrypoint worker untuk kestabilan jaringan container/WSL2.
3. Lapisan Identitas & Otorisasi:
   - Resolusi pengirim: simpan `rawFrom` (`payload.from` dari event WAHA) untuk target `chatId` balasan, dan resolusi `phoneE164` menggunakan peta LID (`GET /api/{session}/lids` WAHA + cache `lid_mappings` di SQLite `apps/api`).
   - Query `apps/api` / `phone_bindings` untuk memeriksa `active`, `operator_name`, `allow_opname`, `allow_wpl`. Pengirim tak terdaftar mendapat penolakan sopan berisi nomor/LID terdeteksi (tanpa membuka akses tulis ke `Opname` ataupun `WPL` — menutup `S5`).
4. *Non-Trapping Command Router* & Wizard Store (persisten dengan TTL 15 menit):
   - Interceptor perintah global dievaluasi **sebelum** handler langkah wizard: `!menu`, `!batal`, `!help`, `!status`, `!opname`, `!cari`, `!tambah`, `!lapor`, `!lanjut`, `!rekap`.
5. Modul Stock Opname (`modules/stock/`):
   - `!cari <query>` dan `!opname <query>` memakai `opname.search`, navigasi bernomor (`1`, `2`, ...) + `+N`, `-N`, `=N`, `rusak`/`normal` + foto opsional.
   - `!tambah` berbasis wizard terpandu tervalidasi ketat (`U11`).
   - **Pipeline Foto Barcode→OCR:** Terima event WAHA `hasMedia: true` → unduh buffer media WAHA → `sharp().rotate().resize(1200, 1200, { fit: 'inside' })` → decode `@zxing/library` (<50ms) → fallback `tesseract.js` → jalankan `opname.search`.
6. Modul WPL (`modules/wpl/`):
   - `!lapor` & `!lanjut` (`_Pekerjaan` `WI-xxxx`), menu bernomor Gedung → Sub Pekerjaan → Titik Master, kalkulasi `Done / Target`, `tanggalMulai`/`tanggalSelesai` nyata (`D7`), foto Mulai/Selesai terkompresi `sharp` ke WPL Drive + SHA-256 (`B5`), `txnId = "WA_" + message.id` dan `source = "whatsapp"`.
   - `!rekap [gedung]` untuk membaca ringkasan dari `wpl.rekap`.
7. View murni (`views/*.ts`): semua template teks WA berada di fungsi murni `(state) => string` untuk *snapshot testing*.

### Yang Harus Dilakukan User Sendiri (Pairing Nomor Khusus ke WAHA)
1. Pastikan SIM/HP berisi akun WhatsApp khusus bot aktif.
2. Login ke Web Admin `app` → buka **Admin ▸ WhatsApp Bot** → pindai QR atau klik **Minta Pairing Code** 8 digit (disajikan lewat proxy aman `apps/api` → WAHA) lalu masukkan di *Perangkat Tertaut* WhatsApp HP.
3. Daftarkan nomor HP operator gudang & teknisi lapangan di menu **Admin ▸ Binding Nomor Operator**.

### Exit Criteria & Verifikasi Phase 4
- `pnpm --filter @app/bot test` memverifikasi:
  - Penolakan webhook WAHA bila signature `X-Webhook-Hmac` tidak cocok.
  - Simulasi event webhook `!menu` dan `!batal` di tengah langkah 4 wizard `!lapor` langsung membatalkan wizard (`U1`).
  - Simulasi LID `@lid` membalas ke `rawFrom` sambil memeriksa hak akses berdasarkan nomor telepon yang ter-resolve.
  - Dua event identik dengan `id` pesan sama tidak menghasilkan pengiriman ganda ke GAS.
  - Snapshot test seluruh view pesan Opname & WPL hijau.

---

## Phase 5 — Web & Mobile PWA Companion (`apps/web`) *(Selesai & Terverifikasi ✅)*

> **Tujuan:** Menghadirkan antarmuka lapangan yang cepat di HP maupun desktop, konsisten dengan estetika *Warm Stone & Ivory* di modal `Opname`/`WPL`, serta tetap bisa mencatat transaksi saat sinyal gudang/proyek hilang lewat IndexedDB Outbox.  
> **Rujukan Detail:** [`docs/04-web-companion-spec.md`](docs/04-web-companion-spec.md)

### Ruang Lingkup Pekerjaan
1. Setup Vue 3 (`<script setup lang="ts">`) + Pinia + Vue Router + Vite + `vite-plugin-pwa` (Workbox *precache* App Shell — menutup `U10`).
2. Sistem Desain (*Design Tokens* di `styles/tokens.css`): kanvas `#F6F3EC`, kartu `#FFFFFF`, aksen primer `#1B3A4B`, teks `#000000` kontras tinggi di luar ruangan, target sentuh minimal `44×44px`, nol `v-html` pada data user (menutup `S10`/`P8`).
3. Modul & Halaman Inti:
   - **Login & Profil:** autentikasi JWT tanpa daftar akun plaintext demo.
   - **Dashboard Terpadu:** status kesehatan koneksi ke `Opname GAS`, `WPL GAS`, status koneksi `wabot`, serta badge jumlah antrean *Offline Outbox*.
   - **Stock Opname:** pencarian fuzzy (memakai `:key="item.id"` agar state edit tidak bocor — menutup `U7`), kamera barcode scanner (`html5-qrcode`/`@zxing/browser`) dalam modal terpisah, dialog cepat `+ Masuk`, `- Keluar`, `= Hitung Fisik`, toggle `Rusak (Bad)`, tambah item baru, riwayat log, dan kompresor foto client-side (`max 1200px`, kualitas `0.75`, `URL.revokeObjectURL` bersih — menutup `U9`).
   - **WPL Progress:** mode **Pekerjaan Baru** & **Lanjutkan Pekerjaan (`_Pekerjaan`)**, pemilih berjenjang Gedung → Sub Pekerjaan → Titik Master (dengan info `Target` & `Satuan`), kalkulator otomatis `Selesai / Target → %`, input tanggal/jam nyata, upload foto Mulai & Selesai terkompresi, halaman Rekap Gedung, dan ekspor CSV aman anti-formula-injection (`S8`).
   - **Offline Outbox (IndexedDB `idb`):** setiap submit stok atau laporan WPL saat `navigator.onLine === false` (atau jaringan gagal) disimpan dengan ULID `txnId` dan diputar ulang otomatis saat koneksi kembali; error `DUPLICATE_TXN` / `DUPLICATE_SUBMIT` dari server dianggap sudah tersimpan (*idempotent reconciliation*).
   - **Panel Admin (`admin` only):** Live status & QR/Pairing Code WhatsApp *(diambil melalui proxy aman `apps/api` → WAHA, tidak membuka dashboard `:3000` ke publik)*, CRUD *Binding* Nomor Operator, pemicu `Sync Master Data WPL`, pemantauan status sheet/segel `About.gs`.
   - **Modal About:** identitas proyek PKL (`Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L · 2026`).

### Exit Criteria & Verifikasi Phase 5
- `pnpm --filter @app/web build` sukses menghasilkan aset statis + `sw.js` Workbox.
- Uji komponen Vitest + `@vue/test-utils`: kalkulator volume→%, penolakan formula CSV `=CMD()`, sanitasi XSS pada kolom `keterangan`/`description`, dan IndexedDB outbox replay.
- Uji Lighthouse/PWA dasar: App Shell terbuka dalam mode *offline* DevTools dan item antrean terkirim otomatis saat mode *online* dipulihkan tanpa duplikasi.

---

## Phase 6 — Security Hardening, E2E & Deployment Rootless Podman *(Selesai & Terverifikasi ✅)*

> **Tujuan:** Memastikan seluruh sistem lulus pemeriksaan keamanan `S1`–`S11`, tes E2E terotomasi, dan berjalan stabil 24/7 di mesin host menggunakan **rootless Podman** (`podman compose up -d` / systemd Quadlet).  
> **Rujukan Detail:** [`docs/05-security-and-deployment.md`](docs/05-security-and-deployment.md)

### Ruang Lingkup Pekerjaan
1. Audit & verifikasi seluruh checklist `S1`–`S11`, `D1`–`D8`, `U1`–`U12`, dan `B1`–`B6` dari [`BLUEPRINT.md`](../BLUEPRINT.md).
2. Buat `infra/compose.yaml` + `Containerfile` OCI (*rootless-ready*) untuk **5 service terpisah**:
   - `waha` (`devlikeapro/waha`, `WHATSAPP_DEFAULT_ENGINE=GOWS`, volume `waha_sessions`, **`0` port host terbuka**, wajib `WAHA_API_KEY` + webhook HMAC)
   - `bot` (Node + TS Worker + Sharp/ZXing/Tesseract, **0 port host terbuka**, hanya dihubungi WAHA & `api` di network internal)
   - `api` (Node + TS Fastify + volume SQLite `app_data` + UID `keep-id` / `:Z` SELinux ready)
   - `web` (Nginx unprivileged menyajikan hasil build statis PWA + proxy `/api/*` → `api:4000`, CSP & security headers lengkap)
   - `cloudflared` (tunnel terautentikasi menggunakan `CLOUDFLARED_TOKEN` ke `web:8080`)
   *(Plus template unit Linux **Podman Quadlet** di `infra/quadlet/` agar otomatis jalan saat boot tanpa daemon root).*
3. Non-root Containerfile user, `.containerignore` / `.dockerignore` ketat, `.gitignore` memblokir `.env`, `*.db`, `waha_sessions/`, dan skrip release/backup otomatis yang **tidak pernah** membundel `.env` atau sesi WhatsApp (`S10`).
4. Buat suite Playwright E2E (login → hitung opname → input WPL → simulasi offline queue → admin pairing status) dan CI workflow `.github/workflows/app-ci.yml`.
5. Susun *Runbook Operasional* (rotasi secret HMAC GAS & `WAHA_API_KEY`, backup harian `app.db`, langkah `loginctl enable-linger`, serta pemulihan sesi WAHA).

### Exit Criteria & Verifikasi Phase 6
- `podman compose -f infra/compose.yaml config` valid; `podman compose -f infra/compose.yaml up -d` menyalakan kelima kontainer secara rootless dengan status `healthy`.
- Seluruh test workspace (`pnpm -r test`), typecheck (`pnpm -r typecheck`), build (`pnpm -r build`), dan Playwright E2E lulus tanpa skip/mock longgar pada jalur kritis.

---

## Phase 7 — A4 Material Print Cards & Dual-Engine FAQ (`Selesai & Terverifikasi ✅`)

> **Tujuan:** Memulihkan dua fitur lapangan berharga dari sistem lama — **Kartu Stok Material A4 (4/A4 T-Card)** dan **Pencarian `!faq` / `/faq` (SOP + pelacakan pengadaan BOM/PR/PO)** — tanpa membawa kembali CDN eksternal, badge login `S5`, atau bacaan `XLSX.readFile` sinkron di bot.  
> **Rujukan Detail:** [`docs/08-phase7-print-card-and-faq.md`](docs/08-phase7-print-card-and-faq.md)

### Ruang Lingkup Pekerjaan
1. **Phase 7A — Kartu Material A4 (`4 cards / A4 portrait`):**
   - Generator SVG **Code128B pure TypeScript** (zero CDN eksternal, lolos CSP ketat & bekerja offline di PWA) serta `parsePrintRange` / `normalizeTCardPages` di `@app/shared`.
   - Rute PWA `/opname/print` (`OpnamePrintView.vue`, tombol dari `/opname`) dengan tata letak 4 kartu/lembar A4, barcode berbasis canonical **5-digit `Id`** (opsional `kodeMaterial`), indikator lubang gantungan, dan tabel tulis-tangan 15 baris (`@media print` bersih, zero `v-html`).
   - Paritas opsional di menu Google Sheets `Opname/` (`PrintCard.gs` + `PrintCardDialog.html`, diblokir di `Webhook.gs`).
2. **Phase 7B — Dual-Engine FAQ & Pengadaan Material (`!faq` + `/faq`):**
   - Migrasi SQLite `002_faq_and_procurement.sql` (`faq_sop_items` dengan SOP versi baru bebas `!login`, plus `procurement_items` untuk data BOM/PR/PO ala `faq.xlsx`).
   - Query multi-token `< 5ms` di `apps/api` (`GET /api/faq/search`, CRUD Admin SOP, impor CSV/JSON Pengadaan + CLI importer `importFaqXlsx.ts` untuk `OLD/ppo/faq.xlsx`, serta `/internal/bot/faq/search`).
   - Perintah bot **non-destruktif** `!faq <kata_kunci>` di `apps/bot` (tidak menghapus wizard `!lapor`/`!opname` yang sedang aktif) + halaman PWA `/faq` dan tab Admin import.

### Exit Criteria & Verifikasi Phase 7 *(Selesai & Terverifikasi ✅)*
- ✅ Unit test encoder Code128B (`36/36` di `@app/shared`), dual-engine FAQ repo + WAHA client resilience (`22/22` di `@app/api`), snapshot `faqView.ts` + non-destructive `!faq` (`13/13` di `@app/bot`), serta PWA `/opname/print` + `/faq` (`14/14` di `@app/web`) lulus penuh (total **85/85** Vitest).
- ✅ Smoke importer CLI `importFaqXlsx.js` sukses mengimpor **721 baris** pengadaan dari `OLD/ppo/faq.xlsx`, **8/8** skenario Playwright E2E lulus, dan **428/428** integration harness `Opname/` (`PrintCard.gs` + `Menu.gs` + `Webhook.gs` + `About.gs`) lulus tanpa temuan.

---

## Phase 8 — Dual-Channel Telegram Bot Integration *(Selesai & Terverifikasi ✅)*

> **Tujuan:** Memungkinkan bot operasional berjalan melalui **WhatsApp (`waha` GOWS)**, **Telegram (`@BotFather`)**, atau **keduanya secara bersamaan** tanpa menduplikasi logika router/wizard dan tanpa memaksa operator menyalakan WAHA saat memilih Telegram saja.

### Ruang Lingkup Pekerjaan
1. **`@app/shared` (`env.ts`, `types/common.ts`):**
   - Menambahkan `BOT_CHANNELS = ['whatsapp', 'telegram']`, `MUTATION_SOURCES = ['whatsapp', 'telegram', 'web']`, serta `telegramBindingSchema` / `BotOperatorBinding`.
   - Menambahkan validasi conditional Zod untuk `WA_ENABLED`, `TELEGRAM_ENABLED`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_MODE` (`polling` | `webhook`), `TELEGRAM_WEBHOOK_URL`, `TELEGRAM_WEBHOOK_SECRET`, dan `TELEGRAM_ALLOW_GROUPS` (wajib minimal satu channel aktif).
2. **`apps/api` (`003_telegram_integration.sql`, `telegramBindingRepo.ts`, `telegramAdminClient.ts`, `routes/admin.ts`, `routes/internalBot.ts`):**
   - Migrasi SQLite `003` menambahkan `telegram_bindings`, `telegram_pending_users`, dan dukungan `channel = 'telegram'` di `audit_events`.
   - Endpoint Admin baru: `GET /api/admin/telegram/status`, `GET/POST/PATCH/DELETE /api/admin/telegram/bindings`, dan `GET/POST/DELETE /api/admin/telegram/pending` (persetujuan 1-klik `/start`).
   - Penanganan `WA_ENABLED=false` secara anggun pada endpoint admin WAHA tanpa error 500.
3. **`apps/bot` (`BotTransport`, `transport/telegram/`, `views/keyboards.ts`, `router/commandRouter.ts`):**
   - Refactor `WhatsAppTransport` menjadi `BotTransport` (tetap menyediakan alias kompatibel) dengan dukungan multi-transport (`transports: Partial<Record<BotChannel, BotTransport>>`).
   - Implementasi `TelegramTransport` (`client.ts`, `parser.ts`, `poller.ts`, `webhook.ts`) termasuk endpoint `POST /webhook/telegram` dengan verifikasi header `X-Telegram-Bot-Api-Secret-Token` (disensor di log Pino) dan *inline keyboard* (`views/keyboards.ts`).
   - `CommandRouter` menerima perintah `!cmd` maupun `/cmd` (termasuk `/menu@Bot` dan `/start`).
4. **`apps/web` (`AdminView.vue`) & `infra/` (`compose.yaml`, `compose.local.yaml`, `nginx.conf`, `init-env.ps1`, `run-demo.ps1`):**
   - Panel **Telegram Bot & Binding Operator Telegram** di `/admin` (status bot, antrean `/start` dengan tombol **Setujui / Abaikan**, formulir tambah manual, serta tabel binding aktif).
   - Service `waha` dipindahkan ke `profiles: ["waha"]` di `compose.yaml`, `nginx.conf` meneruskan `/webhook/telegram`, `compose.local.yaml` membuka `8080:8080` untuk loopback/WSL2 Podman relay, serta `init-env.ps1` / `run-demo.ps1` mendukung pemilihan `-Channels whatsapp|telegram|both`.

### Exit Criteria & Verifikasi Phase 8 *(Selesai & Terverifikasi ✅)*
- ✅ **99 / 99** tes Vitest monorepo lulus (`@app/shared`: 39, `apps/api`: 25, `apps/bot`: 20 termasuk `telegram-transport.test.ts`, `apps/web`: 15).
- ✅ Mode `WA_ENABLED=false` + `TELEGRAM_ENABLED=true` terverifikasi berjalan tanpa memblokir startup API maupun admin panel.

---

## Ringkasan Tugas Manual User per Fase

| Fase | Aksi yang Hanya Bisa Dilakukan Pemilik Akun / Admin |
|---|---|
| **Phase 0** | ✅ Sudah selesai: pilih runtime **Docker Desktop / rootless Podman**, siapkan nomor WA khusus, kunci **WAHA (`GOWS`)** + `WhatsAppTransport`. |
| **Phase 1** | ✅ Kode & Web App `/exec` terverifikasi live (**12/12**); saat pindah ke akun Google kantor, deploy Web App (`Execute as: Me`, `Anyone`), jalankan `init-env.ps1 -Force`, lalu samakan `WEBHOOK_HMAC_SECRET` di *Script Properties* GAS `OpName` & `ProgressLogger`. |
| **Phase 3** | Jalankan `seedAdmin.js` secara interaktif (`exec -it api node apps/api/dist/cli/seedAdmin.js`) setelah kontainer `api` menyala untuk membuat user Admin Web tanpa password hardcoded di repo. |
| **Phase 4** | Scan QR / masukkan Pairing Code dari halaman **Web Admin ▸ WhatsApp Bot** (`/admin`, di-proxy ke WAHA) menggunakan HP bot bernomor khusus (`WHATSAPP_START_SESSION=default` & `WHATSAPP_RESTART_ALL_SESSIONS=true` otomatis menyambung ulang setelah PC restart), lalu daftarkan nomor HP petugas gudang & teknisi. |
| **Phase 6** | Windows tanpa domain: ikuti [`set-up.md`](set-up.md) (`--env-file infra/.env` + `infra/compose.local.yaml`, opsional Quick Tunnel). Server Linux + domain: ikuti [`docs/06-runbook.md`](docs/06-runbook.md) (`enable-linger`, `infra/compose.yaml` / `infra/quadlet/`, `CLOUDFLARED_TOKEN`, jadwal backup `app.db`). |
| **Phase 7** | `Opname/` sudah di-push via `clasp push --force` (27 file). Impor data pengadaan `faq.xlsx` melalui upload CSV di `/admin` atau `importFaqXlsx.js`. |
| **Phase 8** | Pilih channel saat menjalankan `init-env.ps1` (`whatsapp`, `telegram`, atau `both`). Jika memakai Telegram, buat bot di `@BotFather`, isi `TELEGRAM_BOT_TOKEN`, lalu kirim `/start` ke bot dan setujui 1-klik di `/admin` → **Binding Operator Telegram**. |
