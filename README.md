# Opname Workspace

Tiga aplikasi terpisah dalam satu repo hasil rewrite sistem lama. Seluruh komponen — `Opname/` (Google Apps Script sheet-native + `Webhook.gs` + `PrintCard.gs`), `WPL/` (Google Apps Script sheet-native + `Webhook.gs`), dan `app/` (Phase 0–8: Unified Dual-Channel WhatsApp WAHA + Telegram Bot + Web/Mobile PWA + Kartu A4 + Dual-Engine FAQ + Docker/Podman packaging) — telah selesai diimplementasikan dan terverifikasi. Untuk setup cepat di Windows menggunakan Docker atau Podman tanpa domain/Cloudflare, lihat [`app/set-up.md`](app/set-up.md).

```
D:\MyCode\PKL\Opname\
├── Opname/   ← Stock Opname Gudang (GAS sheet-native v1.0.0 + Webhook.gs live)
├── WPL/      ← Work Progress Log (GAS sheet-native v1.0.0 + Webhook.gs live)
├── app/      ← Unified WhatsApp + Telegram Bot + Web/Mobile PWA (Phase 0–8 selesai — lihat app/set-up.md)
├── OLD/      ← arsip sistem lama + _rewrite-backup-v1 (jangan diedit)
├── BLUEPRINT.md
├── problem.md
└── README.md
```

---

## Rencana kerja

### 1. Opname — Stock Opname Gudang ⬅ **selesai diimplementasikan & di-push**

Penghitungan fisik stok gudang langsung di Google Sheets (*container-bound* Google Apps Script, tanpa web app eksternal). Rincian lengkap ada di [`Opname/README.md`](Opname/README.md), dan diagram alur rinci (Obsidian/Mermaid) ada di [`Opname/FLOW_DIAGRAMS.md`](Opname/FLOW_DIAGRAMS.md).

**Pertanyaan yang dijawab:** "Barang ini ada berapa, di rak mana, dan berapa yang sebenarnya ada?"

**Isi yang sudah dibangun:**

- **Sheet-native (`Main-Interface` + `Log-Interface` append-only):** kunci utama `Id` 5 digit (`00000`–`99999`), input manual langsung di sheet via `onEdit` dengan deferred sort, serta `LockService` + `txnId` idempotency.
- **Dialog modal besar (2× ukuran, tema Warm Stone & Ivory, teks hitam `#000000`):** `OpnameDialog` (pencarian fuzzy 3 lapis, tambah/kurang/koreksi stok, item baru, upload foto Drive), `LogDialog`, dan `AboutDialog` bergaya KPM (seal SHA-256 + override via Script Properties; lihat `Opname/.env.example`).
- **Tombol / blok skrip siap pasang:** `opnameAddStock`, `opnameRemoveStock`, `opnameSetQty`, `opnameAddItem`, `opnameFind` (atau `opnameOpenDialog`), `opnamePrintCards`, `opnameResetIdCounterPrompt` (reset counter ke `00000` saat kedua sheet kosong dari baris 6 ke bawah), dan `opnameFormat`. Pemisahan ketat **Logo #1** (`ABOUT_LOGO_ID`, sekolah) vs **Logo #2** (`PRINT_LOGO_ID`, perusahaan REKA INKA Group pada Print Card), serta penanda `🔴 DANGER` di menu dummy/test.
- **Terverifikasi lokal & live (`clasp push` 27 file):** 250/250 pure unit tests + **459/459** integration, Id Reset, PrintCard (`4/A4`), & Webhook tests lulus, **`clasp push --force` (27 file)** selesai, dan jembatan `Webhook.gs` terverifikasi live (**6/6**). Saat pindah deployment ke akun Google kantor, deploy ulang Web App (`Execute as: Me`, `Anyone`), rotasi `WEBHOOK_HMAC_SECRET`, dan jalankan `opnameSetup()` / `opnameRunTests()` dari Google Sheets.

*(Catatan: rancangan awal berbasis Vue 3 + TypeScript yang sebelumnya direncanakan diarsipkan di `OLD/_rewrite-backup-v1/Opname/`.)*

### 2. WPL — Work Progress Log ⬅ **v1.0.0 sheet-native selesai & di-push**

Aplikasi untuk **teknisi dan operator mencatat progres pekerjaan lapangan** langsung di dalam Google Sheets (*container-bound* Google Apps Script `ProgressLogger` di spreadsheet `WaBot`, dengan modal *Warm Stone & Ivory*, `onEdit`, foto bukti Drive terverifikasi SHA-256, serta *Master Data* berbasis link Google Sheet eksternal). Backend `Service.gs` bersifat UI-agnostik sehingga siap disambungkan ke `wabot` pada tahap berikutnya. Rincian terkini ada di [`WPL/docs/08-v1-sheet-native.md`](WPL/docs/08-v1-sheet-native.md), diagram alur rinci (Obsidian/Mermaid) ada di [`WPL/docs/09-flow-diagrams.md`](WPL/docs/09-flow-diagrams.md), dan rincian kode ada di [`WPL/apps-script/README.md`](WPL/apps-script/README.md).

**Pertanyaan yang dijawab:** "Pekerjaan ini sudah sampai berapa persen, kendalanya apa?"

**Bukan** log/changelog proyek. Ini aplikasi yang dipakai teknisi/petugas di lapangan.

**Status saat ini:**

- **Sheet-native `v1.0.0` selesai:** tab `Laporan` (17 kolom, `"Tanggal Selesai"` sudah diperbaiki, kotak `FIND :`, banner `#1B3A4B`), `Master` (sync via `SpreadsheetApp.openByUrl()` + generator template), `Operator`, `Catatan`, serta tab tersembunyi `_Pekerjaan` & `_Audit`.
- **Segel Integritas & About Me terkunci (`About.gs`):** mengikuti standar proyek PKL (`Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L · 2026`), teruji mengunci seluruh entri saat metadata dimodifikasi.
- **Terverifikasi lokal & di-push:** **147/147 tes lokal lulus** (`node tests/run_tests.js`), **23 file** sudah di-push via `clasp push --force`, dan jembatan `Webhook.gs` terverifikasi live (**6/6**). Tinggal jalankan `⚡ WPL ▸ ⚙️ Sistem ▸ ✅ Setup / Validasi Sheet` di Google Sheets bila belum dijalankan.

### 3. app — Unified Multi-Channel Bot (WhatsApp WAHA + Telegram) + Web/Mobile PWA Companion ⬅ **Phase 0–8 selesai & terverifikasi (siap Docker / Podman / Windows)**

Lapisan pendamping lapangan (*companion*) yang menghubungkan **kedua** backend sheet-native (`Opname/` dan `WPL/`) lewat jembatan `Webhook.gs` bertanda tangan HMAC-SHA256 dalam body JSON tanpa mengorbankan isolasi proses atau mengubah Google Sheets sebagai *single source of truth*. Mendukung pilihan channel **WhatsApp (`waha` GOWS), Telegram (`@BotFather` polling/webhook + inline keyboard + 1-klik approve di Admin UI), atau keduanya bersamaan**.

**Isi & dokumentasi di `app/`:**

- **Peluncur Demo Sekali Jalan (Auto-Wipe Data/Sesi):** [`run-demo.bat`](run-demo.bat) (mendukung `-Channels wa|telegram|both`, membuat `.env.demo` sementara, memverifikasi GAS, menyalakan stack demo terisolasi, dan menghapus seluruh DB/sesi saat berhenti)
- **Kartu Material A4 (4/A4) & Dual-Engine FAQ (`!faq` + `/faq`):** [`app/docs/08-phase7-print-card-and-faq.md`](app/docs/08-phase7-print-card-and-faq.md)
- **Setup Windows Fresh Install (Docker/Podman, Tanpa Domain):** [`app/set-up.md`](app/set-up.md) · [`app/docs/07-windows-beginner-setup.md`](app/docs/07-windows-beginner-setup.md)
- **Runbook Operasional Produksi (Linux / Quadlet / Cloudflare Tunnel):** [`app/docs/06-runbook.md`](app/docs/06-runbook.md)
- **Indeks & Ikhtisar:** [`app/README.md`](app/README.md)
- **Master Roadmap (Phase 0 → Phase 8 + daftar tugas user):** [`app/PLAN.md`](app/PLAN.md)
- **Playbook Implementasi Detail (Phase 2 → Phase 6, DDL SQLite, Endpoint & Compose):** [`app/IMPLEMENTATION_GUIDE.md`](app/IMPLEMENTATION_GUIDE.md)
- **Arsitektur Sistem & Model Data Kanonik:** [`app/docs/01-architecture.md`](app/docs/01-architecture.md)
- **Kontrak Integrasi GAS (`Webhook.gs` Opname & WPL + HMAC):** [`app/docs/02-gas-integration-contract.md`](app/docs/02-gas-integration-contract.md)
- **Spesifikasi Bot Multi-Channel (WAHA `GOWS` & Telegram Bot API, `BotTransport`, LID, Router Anti-Jebakan, Barcode/OCR):** [`app/docs/03-wabot-spec.md`](app/docs/03-wabot-spec.md)
- **Spesifikasi Web/Mobile PWA (Vue 3, Offline Outbox IndexedDB, Admin Pairing WA & Telegram):** [`app/docs/04-web-companion-spec.md`](app/docs/04-web-companion-spec.md)
- **Keamanan (`S1`–`S11`), RBAC, Rootless Podman + Cloudflared & Tes:** [`app/docs/05-security-and-deployment.md`](app/docs/05-security-and-deployment.md)
- **Laporan Kesiapan Produksi (`problem.md`):** [`problem.md`](problem.md)

---

## Kenapa tiga folder terpisah

Ini bukan pemisahan gaya-gayaan. Sistem lama **sudah** menempelkan Opname dan WPL jadi satu proses, dan di situlah lahir hampir semua bug-nya:

| Masalah di sistem lama | Penyebab |
|---|---|
| Laporan saling menghapus | Dua penulis ke satu file Excel, tanpa lock |
| Bot tidak merespons | Baca Excel sinkron memblokir event loop bersama |
| Siapa pun bisa kirim laporan | Otorisasi dipasang di jalur gudang, tidak di jalur lapangan |

Detail lengkap: [`BLUEPRINT.md`](BLUEPRINT.md) §1.

---

## Sebelum menulis kode

Baca [`BLUEPRINT.md`](BLUEPRINT.md). Itu hasil deep-scan seluruh sistem lama (12.651 file), berisi:

- **6 blocker** yang harus diputuskan lebih dulu
- **11 temuan keamanan** — termasuk backdoor password hardcoded dan kredensial yang tercetak di QR badge
- **8 masalah integritas data** — termasuk bug di mana retry membuat stok terhitung dua kali
- **Keputusan arsitektur** yang direkomendasikan

Tiga temuan yang paling menentukan arah:

1. **63 dari 64 item tidak punya Kode Material** (isinya `-`). Jadi identitas item harus berbasis baris, bukan kode.
2. **Fitur "opname" tidak ada di UI web lama** — hanya lewat WhatsApp. Endpoint backend-nya sudah lengkap tapi tidak pernah dipanggil.
3. **`Progres` di WPL adalah free-text** (`"30%"`, `"10"`, `"cek"`), jadi tidak bisa diagregasi — padahal itu seluruh alasan modul itu ada.

---

## Data nyata yang tersedia di `OLD/`

Ini **aset kerja**, bukan sampah. Pakai sebagai acuan saat membangun:

| File | Isi |
|---|---|
| `OLD/data/exported_source_inventory.json` | **64 item inventaris** — nama, rak, qty, UoM, link foto Drive |
| `OLD/data/source_raw.csv` | Data mentah sumber, 65 baris |
| `OLD/ppo/data-titik-lokasi.xlsx` | **1.050 titik kerja**, 36 gedung, 72 kombinasi gedung×sub |
| `OLD/ppo/faq.xlsx` | **615 baris** material pengadaan listrik |
| `OLD/ppo/laporan-progress.xlsx` | 33 laporan lama (kolom Foto kosong semua) |

Juga berguna: `OLD/docs/change.md` (changelog 596 baris, 40+ versi deploy) untuk melacak keputusan historis, dan `OLD/GAS/`, `OLD/web/`, `OLD/wabot/` sebagai referensi kode lama.

---

## Status

| Folder | Status |
|---|---|
| `Opname/` | ✅ Selesai dibangun (`v1.0.0` + `PrintCard.gs` + `opnameResetIdCounter`, **27 file** di-push via `clasp`; 250 pure + **459/459** integration & Webhook test lulus; bridge live **6/6** lulus) |
| `WPL/` | ✅ Selesai dibangun (`v1.0.0` sheet-native, 23 file di-push via `clasp`; **147/147** tes lokal lulus; bridge live **6/6** lulus; siap sambung Bot) |
| `app/` | ✅ Phase 0–8 selesai & terverifikasi (**99/99** Vitest tes workspace termasuk Telegram Bot & Admin binding, **8/8** Playwright E2E, Docker & Podman Compose dengan profile `waha` opsional + auto-resume sesi) — panduan setup ([`app/set-up.md`](app/set-up.md) · [`app/docs/06-runbook.md`](app/docs/06-runbook.md)) |
