# 08 — Phase 7 Plan: A4 Material Print Cards & Dual-Engine FAQ (`!faq` + `/faq`)

> **Status:** `Selesai & Terverifikasi ✅`  
> **Cakupan:** Menutup dua fitur praktis dari sistem lama (`OLD/GAS/PrintCardService.js` + `PrintCardModal.html` dan `OLD/wabot/src/ppoService.js` + `OLD/ppo/faq.xlsx`) tanpa membawa kembali satu pun bug/kerentanan lama (`BLUEPRINT.md`).

---

## 1. Tujuan & Ruang Lingkup

| Sub-Fase | Fitur yang Ditambahkan | Sumber Lama yang Ditingkatkan | Non-Goals (Dilarang Masuk) |
|---|---|---|---|
| **Phase 7A** | **Kartu Stok Material A4 (4/A4 T-Card)** di PWA (`/opname/print`) + paritas opsional di menu Google Sheets (`Opname/src/PrintCard.gs`) | `OLD/GAS/PrintCardService.js`, `OLD/GAS/PrintCardModal.html` | **Tidak pernah** menghidupkan `PrintUserQR.html` (badge login dengan password plaintext + `api.qrserver.com` [`S5`]), **tidak** memuat CDN eksternal (`jsbarcode`/Google Fonts) agar CSP tetap `script-src 'self'`. |
| **Phase 7B** | **Pencarian FAQ SOP & Pelacakan Pengadaan Material** (`!faq` di Bot WhatsApp + `/faq` di PWA + import CSV/XLSX di SQLite) | `OLD/wabot/src/ppoService.js` (`SOP_FAQS` + `cariFaq()` + `OLD/ppo/faq.xlsx`) | **Tidak pernah** membaca `XLSX.readFile()` secara sinkron di event loop Bot (`BLUEPRINT.md` §4), dan **tidak** mencantumkan perintah sistem lama (`!login` password plaintext) ke teks jawaban SOP. |

---

## 2. Phase 7A — A4 Material Print Cards (4 Kartu per Lembar A4)

### 2.1 Strategi Barcode & Identitas Material
Pada sistem lama, barcode kartu selalu mengandalkan `kodeMaterial` padahal **63 dari 64 item nyata** di `Opname/` bernilai `-` (`PrintCardService.js` fallback ke `ITEM-<rowIndex>` yang berubah jika sheet di-sort).

Pada arsitektur baru `Opname/` + `app/`:
- **Default Barcode:** Encode **canonical 5-digit `Id` (`00000`–`99999`, mis. `00042`)** menggunakan symbology **Code128B**. Ketika kartu dipindai lewat kamera PWA (`BarcodeScannerModal.vue`) atau dikirim fotonya ke WhatsApp (`barcodePipeline.ts`), hasil scan langsung mengenai Layer 1 **Exact Id** — stabil selamanya meskipun baris digeser, di-sort, atau namanya diperbaiki.
- **Mode Opsional UI:** Sediakan toggle *Sumber Barcode: Id 5-Digit (Disarankan) | Kode Material (bila bukan `-`)* pada halaman cetak `/opname/print`.

### 2.2 Generator Code128 SVG Pure-TypeScript (Zero-CDN & Offline-Ready)
- **File baru:** `packages/shared/src/barcode/code128.ts` (diekspos dari `@app/shared` dan `@app/shared/browser`).
- Menghasilkan data bar width/SVG path Code128 Set B + checksum modulo 103 secara murni (tanpa DOM/canvas atau script eksternal CDN).
- Karena dirender langsung sebagai elemen `<svg>` deklaratif Vue (atau helper dimensi deterministik tanpa `v-html`), fitur ini:
  - Patuh penuh pada Nginx CSP `script-src 'self'`.
  - Bekerja **100% offline** di PWA Service Worker.

### 2.3 Parser Rentang Cetak & Normalisasi Halaman 4/A4
- **File baru:** `packages/shared/src/validators/printRange.ts` (diekspos dari `@app/shared` dan `@app/shared/browser`):
  - `parsePrintRange(input: string, maxNo?: number): number[]` mendukung nomor tunggal (`"1"`), rentang (`"1-4"` atau `"4-1"`), daftar terpisah koma/spasi (`"1, 3, 7"`), deduplikasi, dan pengurutan naik.
  - `normalizeTCardPages<T>(cards: readonly T[], cardsPerPage = 4): Array<Array<T | null>>` membagi kartu ke halaman **2×2 A4 portrait** dan melengkapi slot kosong terakhir dengan `null` (render kartu kosong berlubang pelubang / *blank T-Card*) agar tata letak fisik konsisten dengan sistem lama (`PrintCardService.js`).

### 2.4 Antarmuka Cetak PWA (`apps/web`)
- **Rute baru:** `/opname/print` (`apps/web/src/views/OpnamePrintView.vue`) terdaftar di `apps/web/src/router/index.ts` (memerlukan login, terbuka untuk semua role dengan `canReadOpname`).
- **Pintu masuk dari `/opname` (`OpnameListView.vue`):**
  - Tombol global **Cetak Kartu A4** di toolbar menuju `/opname/print`.
  - Dukungan query parameter opsional (mis. `/opname/print?ids=00001,00004` atau pilihan centang cepat di halaman cetak + input rentang nomor item `1-4, 7`).
- **Tata Letak Fisik T-Card A4 (`@media print`):**
  - CSS `@page { size: A4 portrait; margin: 0; }` dan grid `2 × 2` kartu per halaman dengan `break-after: page` per lembar A4.
  - Tiap kartu memuat komponen fisik identik dari `PrintCardModal.html` (tanpa Google Fonts / CDN):
    1. **Header kartu:** Logo instansi/proyek inline SVG (atau data URL aman), indikator lubang gantungan (`6mm dashed circle`), serta barcode `<svg>` Code128B (`00042`).
    2. **Judul:** `KARTU STOK MATERIAL`.
    3. **Metadata:** `ID Item`, `Kode Material`, `Spesifikasi / Nama`, `Lokasi Rak`, `UoM`, dan `Stok Awal`.
    4. **Tabel Buku Besar Tulis Tangan (15 baris):** kolom `No | Tanggal | Masuk/Keluar | Paraf | Sisa Stok | Catatan` siap cetak untuk ditempel fisik di rak gudang.
    5. Toolbar atas (`.no-print`) otomatis disembunyikan saat mencetak (`window.print()`).
- **Kepatuhan XSS:** Seluruh nilai item dirender memakai interpolasi teks Vue (`{{ ... }}`), **zero `v-html`**.

### 2.5 Paritas Opsional Sheet-Native Google Apps Script (`Opname/`)
Bila admin juga ingin mencetak langsung dari menu Google Sheets `OpName` tanpa membuka PWA:
- **File baru di `Opname/src/`:**
  - `PrintCard.gs`: fungsi publik zero-arg `opnamePrintCards()` + `opnameBuildPrintCardsData(rangeInput)` yang memanggil `assertAppIntegrity_()`, membaca data `Main-Interface`, menggunakan `parsePrintRange`, dan mengambil logo secara aman lewat `getAboutLogoSafe()` + optional Script Property `PRINT_LOGO_ID`.
  - `PrintCardDialog.html`: dialog HTML modal bertema bersih & CSS `@page` A4 dengan encoder Code128 SVG inline murni (zero `cdn.jsdelivr.net`, zero Google Fonts external CSS).
- **Menu & Batas Keamanan Webhook:**
  - Didaftarkan pada menu `⚡ Opname ▸ 🏷️ Cetak Kartu Material (4/A4)`.
  - Diblokir eksplisit di `Opname/src/Webhook.gs` bila ada panggilan HTTP (`ACTION_FORBIDDEN`, tidak pernah dibuka ke endpoint publik).

---

## 3. Phase 7B — Dual-Engine FAQ & Procurement Tracker (`!faq` + `/faq`)

### 3.1 Skema SQLite Baru (`apps/api/src/db/migrations/002_faq_and_procurement.sql`)
Menggantikan pembacaan file Excel sinkron `faq.xlsx` di event loop bot (`BLUEPRINT.md` §4):

1. **Tabel `faq_sop_items` (Engine 1 — SOP Operasional):**
   - Kolom: `id INTEGER PRIMARY KEY AUTOINCREMENT`, `question TEXT NOT NULL`, `answer TEXT NOT NULL`, `keywords TEXT NOT NULL DEFAULT ''`, `sort_order INTEGER NOT NULL DEFAULT 100`, `active INTEGER NOT NULL DEFAULT 1`, `updated_by TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
   - Saat migrasi `002` berjalan pertama kali, tabel di-seed otomatis dengan SOP yang **mutakhir sesuai arsitektur baru** (memakai `!lapor`, `!lanjut`, `!rekap`, `!cari`, `!opname`, `!tambah`, `!batal`, `!status`, plus panduan foto & hak akses `phone_bindings` di `/admin` — **menghapus seluruh referensi usang `!login <user> <pass>`**).

2. **Tabel `procurement_items` (Engine 2 — Pelacakan Pengadaan BOM/PR/PO dari format `faq.xlsx`):**
   - Kolom persis memetakan header baris ke-4 pada `OLD/ppo/faq.xlsx` (`List Percepatan Material Elektr`):
     - `id INTEGER PRIMARY KEY AUTOINCREMENT`
     - `kode_material TEXT NOT NULL`
     - `bangunan TEXT NOT NULL`
     - `description TEXT NOT NULL`
     - `spec_tech TEXT NOT NULL`
     - `qty_bom REAL`
     - `unit TEXT NOT NULL DEFAULT ''`
     - `rev TEXT NOT NULL DEFAULT ''`
     - `qty_pr REAL`
     - `nomor_pr TEXT NOT NULL DEFAULT ''`
     - `tanggal_pr TEXT NOT NULL DEFAULT ''`
     - `target_eta TEXT NOT NULL DEFAULT ''`
     - `nomor_po TEXT NOT NULL DEFAULT ''`
     - `status_po TEXT NOT NULL DEFAULT ''`
     - `eta_po TEXT NOT NULL DEFAULT ''`
     - `status_kedatangan TEXT NOT NULL DEFAULT ''`
     - `tanggal_kedatangan TEXT NOT NULL DEFAULT ''`
     - `qty_kedatangan REAL`
     - `deviasi REAL`
     - `imported_at TEXT NOT NULL`
   - Indeks pencarian: `idx_proc_kode`, `idx_proc_bangunan`, `idx_proc_status`.

### 3.2 Repositori, Importer & Endpoint API (`apps/api`)
- **Repositori (`apps/api/src/db/repositories/faqRepo.ts`):**
  - `searchDualFaq(db, query, opts)`: memecah `query` menjadi token lowercase dan menjalankan pencocokan multi-token (*every token matches* di salah satu field terindeks) terhadap `faq_sop_items` (`active = 1`) dan `procurement_items`, mengembalikan hasil terpisah + terurut dalam `< 5ms` (nol I/O Excel).
  - CRUD `faq_sop_items` (`listSopFaqs`, `createSopFaq`, `updateSopFaq`, `deleteSopFaq`) + `replaceProcurementItems(db, items, actor)` di dalam satu `withTransaction` SQLite atomik.
- **Endpoint REST (`apps/api/src/routes/faq.ts`):**
  - `GET /api/faq/search?query=&limit=` — `requireAuth` (semua role aktif: `admin`, `gudang`, `teknisi`, `viewer`).
  - `GET/POST/PATCH/DELETE /api/admin/faq/sop` — `requireAuth` + `requireRole('admin')` + audit trail.
  - `POST /api/admin/faq/import-procurement` — `requireAuth` + `requireRole('admin')`; menerima payload JSON array (maks. mis. 5.000 baris) yang sudah disanitasi formula-nya dan mencatat `audit_events` (`faq.procurement.import`).
  - `POST /internal/bot/faq/search` — dilindungi header `X-Internal-Bot-Secret` (`requireInternalBot`), mengembalikan hasil dual-engine ke `apps/bot`.
- **CLI One-Shot Importer (`apps/api/src/cli/importFaqXlsx.ts`):**
  - Perintah: `pnpm --filter @app/api import-faq-xlsx -- ../OLD/ppo/faq.xlsx` (atau path sheet pengadaan terbaru).
  - Menangani baris header pada index ke-3 (baris 4 Excel seperti di `OLD/ppo/faq.xlsx`), membersihkan nilai rusak Excel seperti `#VALUE!`, menggabungkan kode material multi-baris secara rapi, lalu mengisi `procurement_items` secara atomik lewat `withTransaction`.
  - Menggunakan library parser ringan terisolasi di CLI saja (atau `devDependencies`/optional tool CLI, **bukan** di runtime `apps/bot` agar bot tetap ringan & non-blocking).

### 3.3 Integrasi Bot WhatsApp (`apps/bot`)
- **Router Global Anti-Jebakan (`apps/bot/src/router/commandRouter.ts`):**
  - Tambahkan perintah `!faq <kata_kunci>` (beserta alias `faq` dan `? <kata_kunci>`).
  - **Non-destruktif:** Dievaluasi di blok global **tanpa menghapus sesi wizard** yang sedang berjalan (`!lapor`, `!opname`, `!tambah`), sehingga teknisi di tengah pengisian laporan tetap bisa mengecek jadwal kedatangan material (`!faq 4 way dos`) lalu melanjutkan langkah laporannya (`U1`).
- **Klien & View (`apps/bot/src/apiClient.ts` & `apps/bot/src/views/faqView.ts`):**
  - `apiClient.searchFaq(query, limit)` memanggil `/internal/bot/faq/search`.
  - `faqView.ts` memakai fungsi murni `(state) => string` untuk *snapshot test*:
    - Bila tanpa kata kunci: tampilkan contoh penggunaan `!faq lapor`, `!faq 4 way dos`, `!faq kabel NYY`.
    - Bila hasil SOP ditemukan: tampilkan ringkas tanya-jawab bernomor.
    - Bila hasil Pengadaan ditemukan: tampilkan `[Material] <Description> (<Bangunan>)`, `Kode`, `Qty BOM`, `Status PO`, `Status Kedatangan`, `Target ETA`.

### 3.4 Antarmuka Web PWA (`apps/web`)
- **Halaman Operator (`apps/web/src/views/FaqView.vue`, rute `/faq`):**
  - Ditautkan di navigasi utama desktop & mobile (`AppShell.vue`).
  - Kolom pencarian cepat (`input-find`) + tab atau dua bagian hasil:
    1. **SOP & Panduan Operasional** (kartu Q&A mudah dibaca).
    2. **Status Pengadaan Material (PR / PO / Kedatangan)** (tabel responsif + filter bangunan/status PO + badge warna `BELUM PO`, `SUDAH PO`, `BELUM DATANG`, `CLOSE` + ekspor CSV aman anti-formula-injection).
- **Panel Admin (`apps/web/src/views/AdminView.vue`):**
  - Bagian kelola **SOP FAQ** (tambah/edit/nonaktifkan Q&A tanpa sentuh kode).
  - Form **Impor Data Pengadaan (CSV)** di browser (parsing CSV aman client-side memakai parser quoted-CSV yang tepat -> pratinjau jumlah baris -> `POST /api/admin/faq/import-procurement`).

---

## 4. Urutan Implementasi & Kriteria Verifikasi

### Urutan Pengerjaan Disarankan
1. **Tahap 7.1 (`@app/shared`):** DTO `FaqSopItem`, `ProcurementItem`, `FaqSearchResult`; `code128.ts`; `printRange.ts` + Vitest unit tests (checksum Code128B, parse rentang `1-4,7`, padding halaman 4/A4).
2. **Tahap 7.2 (`apps/api`):** Migrasi SQLite `002_faq_and_procurement.sql`, `faqRepo.ts`, `routes/faq.ts`, endpoint `/internal/bot/faq/search`, CLI `importFaqXlsx.ts`, dan integration test Fastify `inject()` (RBAC, anti-injection, dual search).
3. **Tahap 7.3 (`apps/bot`):** Routing `!faq` non-destruktif di `commandRouter.ts`, `apiClient.searchFaq`, `faqView.ts` + simulator & snapshot tests (memastikan `!faq` mid-wizard tidak merusak sesi `!lapor`).
4. **Tahap 7.4 (`apps/web`):** `OpnamePrintView.vue` (`/opname/print`), tombol di `OpnameListView.vue`, `FaqView.vue` (`/faq`), panel Admin SOP/impor CSV + Vitest (`@vue/test-utils` anti-XSS) & update CSP/nav check.
5. **Tahap 7.5 (Opsional `Opname/` GAS):** `PrintCard.gs` + `PrintCardDialog.html`, `Menu.gs`, larangan di `Webhook.gs`, tes lokal `integration_harness.js`, serta `clasp push --force`.
6. **Tahap 7.6 (E2E & Audit):** Tambah skenario Playwright E2E untuk cetak A4 + pencarian `/faq`, lalu jalankan penuh `pnpm run build`, `pnpm run typecheck`, `pnpm run test`, `pnpm run verify:gas:self`, `pnpm run audit:security`, dan `pnpm run test:e2e`.

### Kontrol Keamanan & Kualitas Wajib
- Tidak ada ketergantungan CDN pihak ketiga pada SVG barcode cetak ataupun view (`audit:security` tetap ketat `script-src 'self'`).
- Tidak ada `v-html` di `OpnamePrintView.vue` maupun `FaqView.vue` (aman terhadap data CSV pengadaan atau catatan BOM yang berisi karakter HTML).
- Impor pengadaan admin wajib memakai sanitizer formula CSV/sel saat ekspor maupun simpan agar sel Excel seperti `#VALUE!` atau awalan `=+-@` aman (`S8`).
- Tidak ada parsing `.xlsx` sinkron di dalam proses HTTP API atau Bot (`BLUEPRINT.md` §4).
