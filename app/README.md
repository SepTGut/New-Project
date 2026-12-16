# `app/` — Unified WhatsApp Bot (`wabot`) & Web/Mobile PWA Companion

> **Status:** `Phase 0–7 Selesai` *(implementasi monorepo, `@app/api`, `@app/bot`, `@app/web` PWA, Cetak Kartu Material 4/A4, Dual-Engine FAQ `!faq` + `/faq`, packaging Docker/Podman, Playwright E2E & CI selesai; mulai setup Windows tanpa domain/Cloudflare di [`set-up.md`](set-up.md) atau deploy produksi Linux di [`docs/06-runbook.md`](docs/06-runbook.md))*  
> **Posisi di Workspace:** Aplikasi ketiga di `D:\MyCode\PKL\Opname\app\` yang menghubungkan **kedua** backend sheet-native (`Opname/` dan `WPL/`) lewat satu ekosistem WhatsApp Bot + Web/Mobile PWA Companion yang aman, idempoten, dan terisolasi prosesnya.  
> **Pembuat / PKL:** Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L (Teknik Instalasi Tenaga Listrik) · 2026

---

## Ringkasan Sistem

Saat ini, [`Opname/`](../Opname/README.md) dan [`WPL/`](../WPL/README.md) sudah berjalan stabil sebagai sistem **sheet-native** (*container-bound* Google Apps Script di Google Sheets `OpName` dan `WaBot`) lengkap dengan dialog modal *Warm Stone & Ivory*, `onEdit`, `LockService`, dan segel integritas `About.gs`.

Folder `app/` hadir sebagai **lapisan pendamping lapangan (*companion layer*)** tanpa memindahkan *source of truth* keluar dari Google Sheets:

1. **`waha` (WhatsApp HTTP API Gateway — `devlikeapro/waha`, engine `GOWS`) + `apps/bot` (Bot Worker — Node + TS):** menjalankan satu kontak WhatsApp operasional menggunakan image terpadu WAHA (`2026.6.1+`) yang gratis dan mendukung penuh media, *signed webhook*, serta multi-sesi tanpa browser Chromium, sementara `apps/bot` menjalankan *non-trapping wizard*, resolusi `@lid`, dan pipeline *barcode→OCR* di belakang antarmuka `WhatsAppTransport` (siap tukar ke Meta Cloud API bila suatu hari diperlukan).
2. **`apps/web` (Web & Mobile PWA Companion — Vue 3 + TS):** aplikasi web responsif & *installable offline-first* PWA untuk scan barcode kamera HP, hitung fisik stok opname, input progres WPL + foto Before/After terkompresi, *offline outbox* (IndexedDB), serta panel admin untuk pairing WhatsApp & binding nomor operator.
3. **`apps/api` (Backend-for-Frontend / Auth Gateway — Node + TS + SQLite):** pintu tunggal ber-JWT & RBAC antara browser, worker bot/WAHA, database lokal (`phone_bindings`, `lid_mappings`, sesi, audit), dan webhook GAS.
4. **`packages/shared` (Kontrak Kanonik & Klien GAS):** definisi tipe TypeScript tunggal (`ApiEnvelope`, `OpnameItem`, `WplReportInput`, dll.), penanda-tangan HMAC-SHA256, *retry* aman dengan `txnId`, dan parser/validasi Zod.

---

## Prinsip Desain Non-Negosiasi (Belajar dari [`BLUEPRINT.md`](../BLUEPRINT.md))

| Prinsip | Masalah Sistem Lama yang Ditutup |
|---|---|
| **Isolasi Proses & Rootless Podman** | Memisahkan gateway WAHA (`devlikeapro/waha`), worker Bot (`apps/bot`), HTTP/Auth/SQLite (`apps/api`), aset statis PWA (`apps/web`), dan `cloudflared` dalam kontainer **rootless Podman** agar I/O berat atau *disconnect* WA tidak menjatuhkan layanan lain (`B2`, arsitektur §4 `BLUEPRINT.md`). |
| **Gateway WAHA (`GOWS`) + Transport Agnostik** | Memakai `devlikeapro/waha` (`2026.6.1+`) yang ringan (~50–100 MB RAM, webhook bertanda tangan HMAC, tanpa Chromium) di balik antarmuka `WhatsAppTransport` — menghilangkan kompleksitas raw socket Baileys sambil tetap membuka jalur migrasi ke Meta Cloud API. |
| **Google Sheets Tetap Single Source of Truth** | Semua mutasi stok & laporan tetap melewati fungsi inti `Opname/` (`applyMovementToItem_`, `addItemCore_`) dan `WPL/` (`svcSubmitReport`, `svcSyncMaster`) yang memakai `LockService`, Drive SHA-256, dan segel `About.gs`. Tidak ada file Excel lokal sebagai DB bersama (`D1`). |
| **Webhook GAS Bertanda Tangan HMAC-SHA256 dalam Body** | `doPost(e)` Apps Script tidak membaca custom HTTP header. Autentikasi diletakkan di JSON body (`auth: { ts, nonce, sig }`) + anti-replay `CacheService`. Fungsi Setup/Format/Reset **dilarang keras** dibuka via HTTP (`S4`). |
| **Idempotency Key di Semua Penulisan** | Setiap pengiriman WA (`WA_${messageId}` dari WAHA) dan PWA Offline Outbox (ULID `txnId`) membawa token unik agar *retry* tidak pernah menghitung stok atau mencatat laporan dua kali (`D3`). |
| **Tanpa Backdoor & Tanpa Kredensial di Source** | Tidak ada `LOCAL_ACCOUNTS`, nomor admin hardcoded, atau password di QR code (`S1`–`S6`). Server gagal boot (*fail-fast*) jika `.env` tidak lengkap. |
| **Bot Anti-Jebakan & LID-Safe** | Perintah global (`!menu`, `!batal`, `!status`) selalu lolos di tengah wizard (`U1`), dan pembalasan pesan selalu memakai `rawFrom` terpisah dari resolusi nomor JID/LID (`BLUEPRINT.md` §6.6 #6). |

---

## Struktur Folder (`app/`)

> **Catatan:** Seluruh struktur di bawah telah diimplementasikan lengkap hingga **Phase 7** (termasuk [`set-up.md`](set-up.md) untuk **Docker & Podman**, `infra/compose.local.yaml`, `infra/quadlet/`, `scripts/security-audit.mjs`, `e2e/`, dan CI). Sebelum produksi penuh, pastikan rotasi `WEBHOOK_HMAC_SECRET`, pengisian `infra/.env`, `seed-admin`, impor data `faq.xlsx`, serta pairing WAHA di host tujuan sudah dijalankan.

```text
D:\MyCode\PKL\Opname\app\
├── README.md                          ← Dokumen ini (indeks & gambaran umum)
├── run-demo.bat                       ← Peluncur demo sekali jalan (.env sementara; hapus DB & sesi otomatis saat berhenti)
├── set-up.md                          ← Panduan fresh install Windows tanpa domain (langkah demi langkah)
├── PLAN.md                            ← Roadmap implementasi Phase 0 → Phase 7 + checklist user
├── IMPLEMENTATION_GUIDE.md            ← Playbook detail file-by-file Phase 2 → Phase 6 + DDL SQLite
├── .github/workflows/app-ci.yml       ← Pipeline CI (build, typecheck, tests, audit, Playwright E2E)
├── scripts/
│   ├── verify-gas-webhooks.mjs        ← Smoke verifier HTTPS HMAC-SHA256 ke Opname & WPL Web App (/exec)
│   └── security-audit.mjs             ← Audit keamanan & isolasi sumber/container
├── docs/
│   ├── 01-architecture.md             ← Arsitektur target, batas proses, model kanonik & diagram
│   ├── 02-gas-integration-contract.md ← Kontrak Webhook.gs untuk Opname & WPL + protokol HMAC
│   ├── 03-wabot-spec.md               ← Spesifikasi Bot WA (WAHA GOWS), LID, router, barcode/OCR & view
│   ├── 04-web-companion-spec.md       ← Spesifikasi PWA Vue 3, offline outbox, scanner & panel admin
│   ├── 05-security-and-deployment.md  ← Matriks S1–S11, RBAC, .env, Rootless Podman, Cloudflared & tes
│   ├── 06-runbook.md                  ← Runbook operasional produksi (Linux/Quadlet, backup, rotasi, insiden)
│   ├── 07-windows-beginner-setup.md   ← Salinan referensi panduan pemula Windows (Docker/Podman, tanpa domain)
│   ├── 08-phase7-print-card-and-faq.md ← Spesifikasi & status Phase 7: Kartu Stok A4 (4/A4) & Dual-Engine FAQ (!faq / /faq)
│   └── 09-system-flow-diagrams.md     ← Kumpulan 12 diagram alur Mermaid siap Obsidian (arsitektur, bot, PWA & GAS)
├── e2e/
│   ├── test-server.mjs                ← Server uji terpadu (mock GAS/WAHA ber-HMAC + API nyata + dist web)
│   ├── playwright.config.ts           ← Konfigurasi Playwright Chromium
│   └── app.spec.ts                    ← 8 skenario E2E browser nyata
├── packages/
│   └── shared/                        ← Tipe kanonik, Zod schema, penanda-tangan HMAC, klien GAS
├── apps/
│   ├── api/                           ← BFF Gateway (Node 26 `node:sqlite`, Argon2id, Auth/JWT, PhoneBindings, IPC)
│   ├── bot/                           ← Bot Router, Wizard, Barcode/OCR & transport WAHA
│   └── web/                           ← PWA Companion (Vue 3 + TS + Vite + Workbox + IndexedDB)
├── infra/
│   ├── compose.yaml                   ← 5 layanan Podman produksi (0 port publik): waha · api · bot · web · cloudflared
│   ├── compose.local.yaml             ← Override Windows/lokal tanpa domain + profile opsional quicktunnel
│   ├── nginx.conf                     ← Nginx unprivileged + CSP ketat + reverse proxy /api/
│   ├── quadlet/                       ← Unit systemd Podman opsional (auto-start host Linux)
│   └── backup-sqlite / init-env       ← init-env.ps1 (ASCII PS5.1-safe), backup-sqlite.{ps1,sh}, verify-bundle.ps1
│   └── .env.example                   ← Template env tanpa secret produksi
└── package.json                       ← pnpm workspace root
```

---

## Peta Dokumentasi Lengkap

| Dokumen | Fokus Utama | Pembaca Utama |
|---|---|---|
| [`set-up.md`](set-up.md) | Panduan langkah demi langkah *fresh install* di Windows menggunakan Docker/Podman tanpa domain pribadi (`init-env.ps1`, `--env-file infra/.env`, QR pairing, persistensi off/on, Quick Tunnel opsional). | Pemula Windows, Pengguna Akhir |
| [`PLAN.md`](PLAN.md) | Rencana eksekusi 7 fase, *decision gate* Phase 0, checklist aksi manual user, dan *exit criteria*. | Developer, User, Pembimbing PKL |
| [`IMPLEMENTATION_GUIDE.md`](IMPLEMENTATION_GUIDE.md) | Playbook implementasi terperinci **Phase 2 → Phase 6** (file tree, DDL SQLite, tabel endpoint, konfigurasi Podman & copy-paste prompt lanjutan). | Developer, Sesi Agen Berikutnya |
| [`scripts/verify-gas-webhooks.mjs`](scripts/verify-gas-webhooks.mjs) | Skrip smoke verifier Node 18+ (offline `--self-test` + probe live ke `/exec` Opname & WPL). | Developer, Admin |
| [`docs/01-architecture.md`](docs/01-architecture.md) | Arsitektur lintas-proses, pemetaan kepemilikan data (Sheets vs SQLite vs IndexedDB), model domain TypeScript kanonik, dan *sequence diagram* idempotency & offline sync. | Developer, Arsitek |
| [`docs/02-gas-integration-contract.md`](docs/02-gas-integration-contract.md) | Spesifikasi persis `Webhook.gs` untuk `Opname` (`1Eokj-Pr...`) & `WPL` (`1siIruRf...`), HMAC-SHA256 di body, penanganan HTTP `302`, daftar action, error code, dan larangan endpoint destruktif. | Developer GAS & Backend |
| [`docs/03-wabot-spec.md`](docs/03-wabot-spec.md) | Gateway WAHA (`GOWS`), `WhatsAppTransport`, resolusi LID vs JID, *binding* nomor operator, *non-trapping router*, pipeline barcode→OCR, dan snapshot view murni. | Developer Bot |
| [`docs/04-web-companion-spec.md`](docs/04-web-companion-spec.md) | UI/UX *Warm Stone & Ivory* mobile-first PWA, modul Opname & barcode scanner, modul WPL & kalkulator volume→%, *offline outbox* IndexedDB, proteksi XSS, dan panel admin proxy WAHA. | Developer Frontend |
| [`docs/05-security-and-deployment.md`](docs/05-security-and-deployment.md) | Audit kepatuhan S1–S11 `BLUEPRINT.md`, matriks RBAC, validasi env fail-fast Zod, topologi rootless Podman + Quadlet + Cloudflare Tunnel, strategi tes, backup & *incident runbook*. | DevOps, Auditor, Developer |
| [`docs/06-runbook.md`](docs/06-runbook.md) | Runbook operasional produksi (deploy host Linux/Windows, `seed-admin`, pairing WAHA, backup/restore SQLite WAL, rotasi secret, dan penanganan insiden). | Operator, SysAdmin |
| [`docs/07-windows-beginner-setup.md`](docs/07-windows-beginner-setup.md) | Panduan langkah demi langkah *fresh install* di Windows tanpa domain pribadi (instalasi Podman, generator `init-env.ps1`, `compose.local.yaml`, hingga QR pairing & Quick Tunnel opsional). | Pemula Windows, Pengguna Akhir |
| [`docs/08-phase7-print-card-and-faq.md`](docs/08-phase7-print-card-and-faq.md) | Rencana & spesifikasi teknis **Phase 7**: Kartu Material A4 (`4/A4` Code128 zero-CDN) & Dual-Engine FAQ + Pengadaan Material (`!faq` + `/faq`). | Developer, User, Pembimbing PKL |
| [`docs/09-system-flow-diagrams.md`](docs/09-system-flow-diagrams.md) | Kumpulan **12 diagram alur teknis Mermaid** eksklusif (arsitektur jaringan, WAHA off/on resume, JWT/RBAC, GAS HMAC, bot router/wizard, offline outbox, cetak A4 & FAQ) siap dibuka di **Obsidian**. | Developer, Arsitek, User, Obsidian |

---

## Referensi Proyek Saudara

- [README Workspace Utama (`../README.md`)](../README.md) — konteks tiga folder (`Opname/`, `WPL/`, `app/`) dan aset data di `OLD/`.
- [Blueprint Audit Sistem Lama (`../BLUEPRINT.md`)](../BLUEPRINT.md) — daftar lengkap temuan `B1`–`B6`, `S1`–`S11`, `D1`–`D8`, `U1`–`U12`, `P1`–`P8`.
- [Dokumentasi `Opname/` (`../Opname/README.md`)](../Opname/README.md) — spesifikasi sheet-native Stock Opname (`v1.0.0`).
- [Dokumentasi `WPL/` (`../WPL/docs/08-v1-sheet-native.md`)](../WPL/docs/08-v1-sheet-native.md) — spesifikasi sheet-native Work Progress Log (`v1.0.0`, `Service.gs`).
