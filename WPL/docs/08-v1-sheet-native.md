# 08 — WPL `v1.0.0` Sheet-Native (Saat Ini & Terverifikasi)

Tanggal: 2026-12-14
Status: **v1.0.0 + Phase 1 Webhook Bridge selesai dibangun, terverifikasi 147/147 tes lokal & 6/6 live probe, segel integritas aktif, dan 23 file sudah di-push via `clasp`; ekosistem pendamping [`../../app/`](../../app/README.md) (Phase 0–6) siap setup host ([`../../app/set-up.md`](../../app/set-up.md)).**
Spreadsheet: [`WaBot`](https://docs.google.com/spreadsheets/d/1IUY3Y-LN5ht2gtwJOlBJq_YUiBaFcfR2ehTsRaCpbWw/edit)
GAS project: `1siIruRfNeCskJer3x0AC9Rq6RAaiVSmpXPS7IfUE2bQjh3DcUEtUURIh` (`ProgressLogger`)

---

## 1. Keputusan Arsitektur Final (`v1.0.0`)

Semua arah berikut diputuskan pada sesi 2026-12-11 dan menggantikan rancangan awal (SQLite, Web App standalone, password login terpisah, serta master hardcode):

| Aspek | Keputusan Final `v1.0.0` | Alasan |
|---|---|---|
| **Basis awal** | **Fresh start** — tidak memigrasikan 33 laporan WhatsApp lama | Sistem baru bersih; 33 laporan lama tidak dibawa |
| **Antarmuka utama** | **Sheet-native di dalam Google Sheets** (gaya `Opname/`): guided modals + ketik langsung `onEdit` + menu `⚡ WPL` + tombol gambar + kotak `FIND :` | Menyatukan pengalaman operator di Sheets sekarang, sambil menyiapkan backend siap sambung ke `wabot` nanti |
| **Master Data** | **Link Google Sheet eksternal** (`SpreadsheetApp.openByUrl()`) disinkronkan ke cache tab lokal `Master` + generator **`Buat Template Sheet Master`** | Tidak perlu hardcode/rebuild kode saat lokasi berubah; bekerja untuk sheet privat maupun terbagi di Drive |
| **Disiplin & Target Master** | `Sub Pekerjaan` menormalisasi typo `Mekanikal`/`Elektrikal` sekaligus **menerima disiplin kustom** (`Sipil`, `Plumbing`, dll.); kolom opsional `Target` & `Satuan` | Mendukung proyek berkembang di luar M&E serta kalkulator Volume → `%` di dialog |
| **Identitas Operator** | **Tanpa dinding login** (*Opname-style*): pelapor memilih/mengetik nama (diingat di `RECENT_OPERATORS`), plus tab `Operator` opsional untuk auto-mark `Astatus = ✅` | Cepat di lapangan & konsisten dengan pola `Opname/` |
| **Model Progres** | **Persen `0–100`** (`AVG()` dan agregasi per gedung selalu valid) + kalkulator Volume → `%` otomatis bila Master memiliki `Target`/`Satuan` | Menghindari 22 format teks campur aduk seperti sistem lama |
| **Foto Bukti** | Upload JPEG terkompresi (`≤500 KB`) ke Drive folder `WPL-Foto-Laporan`, **verifikasi SHA-256 read-back**, link Drive yang dapat diklik ditulis ke `Laporan` P/Q | Bukti foto pasti tersimpan & dapat dibuka langsung dari sheet |
| **Tema Visual** | Sheet `Laporan` mempertahankan palet WPL (`#1B3A4B` banner, `#B45F06` FIND, `#351C75` header, zebra `#FFE6DD`); modal dialog memakai *Warm Stone & Ivory* (`2×`, teks `#000000`) | Keterbacaan tinggi konsisten dengan `Opname/` |
| **About Me & Kunci Sistem** | `About.gs` + `AboutDialog.html` + `scripts/seal_integrity.mjs` (`Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L · 2026`, SHA-256 `_SYSTEM_SEAL`) | Konsisten dengan proyek PKL lain (`KPM&LineFeeding_scirpt`, `STTP`, `Opname/`); mengunci seluruh fungsi bila metadata/template dimodifikasi |

---

## 2. Struktur 6 Tab di Spreadsheet `WaBot`

| Tab | Visibilitas | Kolom | Fungsi |
|---|---|---|---|
| `Laporan` | Terlihat | **17 kolom** (`A..Q`, header baris 6, data baris 7+) | Jurnal *append-only* harian: `No \| IdLaporan \| Tanggal \| User \| Astatus(status account pekerja)*opsional \| Lokasi \| Workshop \| Job \| Pekerjaan \| Tanggal Mulai \| Tanggal Selesai \| Progres \| Status(perday) \| Keterangan \| Job Status(overall) \| Foto Mulai \| Foto Selesai`. Kolom G disesuaikan menjadi `"Workshop"` (perbaikan typo `"Wokrshop "`), typo `"Taggal Selesai"` diperbaiki menjadi `"Tanggal Selesai"`, spasi ekor `"Keterangan "` dibersihkan, serta group header baris 5 memakai `"MANUAL/App"` & `"MANUAL · upload/App"` |
| `Master` | Terlihat | **8 kolom** (`A..H`, header baris 3, data baris 4+) | Cache lokal hasil sync link Master eksternal: `ID Titik \| Gedung \| Sub Pekerjaan \| Titik Lokasi \| Label \| Target \| Satuan \| Aktif` |
| `Operator` | Terlihat | **3 kolom** (`A..C`, header baris 1) | Daftar pelapor terdaftar (`Nama \| Role \| Aktif`); bila cocok, kolom `Astatus` otomatis terisi `✅` |
| `Catatan` | Terlihat | **3 kolom** | Panduan tata letak sheet, format link Master eksternal, dan daftar fungsi zero-arg untuk tombol gambar |
| `_Pekerjaan` | Tersembunyi | **11 kolom** | Induk *work item* (`WI-0001..`): `ID Pekerjaan \| Lokasi \| Bangunan \| Job \| Pekerjaan \| Tanggal Assign \| Status \| Progres \| Total Laporan \| Dibuat At \| Dibuat Oleh` |
| `_Audit` | Tersembunyi | **8 kolom** | Jejak verifikasi: `ID Laporan \| ID Pekerjaan \| Input At \| Foto Mulai SHA256 \| Foto Selesai SHA256 \| Verified \| Txn ID \| Source` |

---

## 3. Format Sheet Master Data Eksternal (Panduan Operator)

Operator memelihara Google Sheet terpisah (baris 1 = header, baris 2+ = data, 1 baris = 1 titik) lalu menempel URL-nya di **`⚡ WPL ▸ 📚 Master Data ▸ 🔗 Hubungkan & Sync Master`**:

| Header | Wajib? | Aturan & Nilai yang Diterima | Contoh |
|---|---|---|---|
| `ID Titik` | Opsional | Kode unik permanen. Dipertahankan jika diisi; **otomatis dibuat** (`<BLDG>-<SUB>-<NNN>`, mis. `GSG-ELE-001`) bila kosong | `GSG-ELE-001` |
| `Gedung` | **Wajib** | Nama gedung / workshop / lantai (juga menerima header `Workshop` atau `Bangunan`; sel kosong setelahnya otomatis *fill-down*) | `G.GSG` |
| `Sub Pekerjaan` | **Wajib** | `Mekanikal`, `Elektrikal` (typo dinormalisasi), atau disiplin lain (`Sipil`, `Plumbing`) | `Elektrikal` |
| `Titik Lokasi` | **Wajib** | Nama ruangan / unit titik pekerjaan | `Lighting Lantai 1 (Ruang Direktur)` |
| `Target` | Opsional | Angka target volume (`> 0`) untuk mengaktifkan kalkulator `%` di form | `10` |
| `Satuan` | Opsional | Satuan volume (`titik`, `meter`, `unit`, `set`, `m2`, `kg`) | `titik` |
| `Aktif` | Opsional | `Ya` / `Tidak` (kosong = `Ya`; `Tidak` menyembunyikan titik dari picker tanpa merusak laporan historis) | `Ya` |

Jika belum punya sheet Master, klik **`⚡ WPL ▸ 📚 Master Data ▸ 📄 Buat Template Sheet Master`** — sistem membuatkan spreadsheet template berformat rapi di Drive berisi 5 baris contoh (termasuk contoh disiplin `Sipil` dan `Target`/`Satuan`) dan langsung menautkan serta menyinkronkannya.

---

## 4. Kontrak Layanan Siap `wabot` & PWA (`Service.gs` → Phase 1 `app/`)

Seluruh logika bisnis berada di `Service.gs` tanpa ketergantungan ke `SpreadsheetApp.getUi()` maupun `HtmlService`. Semua fungsi dibungkus `guarded_()` (pengecekan integritas `assertAppIntegrity_()` + envelope `{ ok, data, code, message }`):

- `svcGetBootstrap()`, `svcGetMasterPoints(gedung, sub, query)`, `svcGetPekerjaanList(onlyOpen)`
- `svcComputeVolumePercent(done, target)`
- `svcSubmitReport(payload)` — menerima `source: 'dialog' | 'manual' | 'whatsapp' | 'web' | 'dummy'`, foto base64 maupun URL eksternal, klaim `txnId` idempotency, dan menulis `Laporan` + `_Audit` + `_Pekerjaan` di dalam satu `LockService`
- `svcGetRecentReports(limit)`, `svcGetPekerjaanDetail(idPekerjaan)`, `svcGetRekapGedung()`, `svcSearchLaporan(query, limit)`
- `svcSyncMaster(urlOrId, tabName)`, `svcCreateMasterTemplate()`, `svcGetMasterConfig()`

### Audit Kesiapan Webhook Phase 1

Kode Phase 1 pada sisi WPL sudah diimplementasikan, di-push (`clasp push --force`), dan terverifikasi live (**6/6** via `verify-gas-webhooks.mjs`). Ekosistem `app/` Phase 0–6 juga sudah selesai — rotasi `WEBHOOK_HMAC_SECRET` produksi saat setup host via [`../../app/set-up.md`](../../app/set-up.md) atau [`../../app/docs/06-runbook.md`](../../app/docs/06-runbook.md) (spesifikasi kontrak: [`../../app/docs/02-gas-integration-contract.md`](../../app/docs/02-gas-integration-contract.md)):

| Item | Status Sekarang | Detail Phase 1 |
|---|---|---|
| **HTTP Webhook (`src/Webhook.gs`)** | ✅ **Selesai, Di-push & Live (`6/6`)** | `doPost(e)` + `doGet(e)` ping dengan verifikasi HMAC-SHA256 JSON body, ±300s timestamp, nonce `CacheService`, probe `wpl.health`, serta blokir `ACTION_FORBIDDEN` (`wplSetup`, `wplFormatSheet`, `wplSeedDummyData`, `wplClearDummyData`, `wplRunTests`, `svcCreateMasterTemplate`). |
| **`svcListOperators()` (`wpl.operators.list`)** | ✅ **Selesai & Di-push** | Diekspos di `Service.gs` + `Webhook.gs` agar Web Admin `app/` membaca `{ nama, role, aktif }` secara utuh. |
| **Konfigurasi & Manifest** | ✅ **Selesai & Di-deploy** | `PROP_WEBHOOK_SECRET = 'WEBHOOK_HMAC_SECRET'` (`Config.gs`/`.env.example`) & `"webapp"` (`appsscript.json`) sudah di-push & dideploy `/exec`. *(Rotasi secret sebelum produksi via `init-env.ps1`.)* |
| **Tes Kontrak Webhook** | ✅ **Lulus (`147/147`)** | Uji HMAC valid/salah, replay nonce, expired timestamp, `wpl.health`, `wpl.operators.list`, `source: 'web'`, tamper lock, dan `ACTION_FORBIDDEN` di `tests/run_tests.js`. |

---

## 5. Inventaris Kode Apps Script (23 File Didorong ke `ProgressLogger`)

| File | Tugas |
|---|---|
| `src/appsscript.json` | Manifest V8 `Asia/Jakarta`, scope `spreadsheets`, `drive`, `script.container.ui`, `script.external_request`, `userinfo.email`, blok `webapp` |
| `src/Config.gs` | Satu-satunya sumber konstanta sheet, palet, peta kolom, ukuran modal, dan kunci Script Properties |
| `src/Util.gs` | Sanitasi sel, normalisasi disiplin & tanggal, `extractSpreadsheetId_()`, SHA-256, `guarded_()` |
| `src/About.gs` + `src/AboutDialog.html` | Kartu About PKL + segel integritas `_SYSTEM_SEAL` (`verifyAppSignature()`, `assertAppIntegrity_()`) |
| `src/Progress.gs` | Validasi persen `0–100` & kalkulator `computePercentFromVolume_()` |
| `src/Repository.gs` | Seluruh I/O spreadsheet, `withLock_()`, `loadMaster_()`, `listPekerjaan_()`, `listAuditMap_()`, operator helper |
| `src/Photos.gs` | Upload foto Drive ke `WPL-Foto-Laporan` + verifikasi ulang SHA-256 |
| `src/MasterSync.gs` | Impor link Google Sheet Master (`openByUrl`), auto-ID, validasi header, generator template |
| `src/Search.gs` | Pencarian 3-lapis (Exact ID → Token → Compact/Dice/Levenshtein) & `wplFind()` |
| `src/Service.gs` | API domain agnostik UI siap `wabot` |
| `src/ManualEdit.gs` | Trigger `onEdit(e)` untuk ketik langsung di baris 7+ `Laporan` |
| `src/DummyData.gs` | Generator & pembersih laporan dummy bertanda `[DUMMY-XXXXXXXX]` (aditif, aman) |
| `src/Sheet.gs` | Formatter `Laporan` (zebra batch), validasi dinamis, dan dokumentasi tab `Catatan` |
| `src/Setup.gs` | `wplSetup()` / `setupAll()` dan satu implementasi otoritatif `wplHealthCheck()` / `healthCheck()` |
| `src/Dialogs.gs` | Pembuka modal zero-arg & RPC bridge `api*` |
| `src/Webhook.gs` | Jembatan Web App `doPost`/`doGet` ber-HMAC-SHA256 (`app/` Phase 1) |
| `src/Menu.gs` | Menu `⚡ WPL` terkunci integritas + seluruh fungsi zero-arg tombol gambar |
| `src/Tests.gs` | Runner tes non-destruktif di dalam Google Sheets (`wplRunTests()`) |
| `src/Styles.html` + `ReportDialog.html` + `RekapDialog.html` + `MasterSyncDialog.html` | UI modal *Warm Stone & Ivory* (`2×`, teks `#000000`) |

---

## 6. Hasil Verifikasi

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| Sinkronisasi segel integritas | `node scripts/seal_integrity.mjs` | `META SEAL: 97e9f7759f553b611f20ef2908f8b4cb1670565f0a1cb066ebfefa4024d6b97f` tersinkron ke `src/About.gs` |
| Suite tes lokal penuh | `node tests/run_tests.js` | **PASSED: 147 · FAILED: 0** (0 fungsi/var duplikat di 17 file `.gs`, 5 template `.html` valid, segel tamper-lock, sync Master eksternal, `svcSubmitReport`, SHA-256 foto, `WI-xxxx` lanjutan, `onEdit`, `wplFind`, `DummyData`, `wplRunTests`, serta kontrak `Webhook.gs`) |
| Push ke Apps Script | `clasp push --force` | **Pushed 23 files** ke `1siIruRfNeCskJer3x0AC9Rq6RAaiVSmpXPS7IfUE2bQjh3DcUEtUURIh` |

### Langkah Verifikasi Manual di Google Sheets (`WaBot`)
1. Buka `WaBot` dan muat ulang tab hingga menu **`⚡ WPL`** muncul.
2. Klik **`⚡ WPL ▸ ⚙️ Sistem ▸ ✅ Setup / Validasi Sheet`** lalu setujui izin Google Sheets & Drive (*Allow*) sekali saja.
3. Klik **`⚡ WPL ▸ 📚 Master Data ▸ 🔗 Hubungkan & Sync Master`** (atau **`📄 Buat Template Sheet Master`**) untuk mengisi tab `Master` dan menyegarkan dropdown.
4. Uji **`📝 Lapor Progres`**, **`🔄 Lanjutkan Pekerjaan`**, **`🔎 Cari Laporan (FIND)`**, **`📊 Rekap & Riwayat`**, **`ℹ️ Tentang Sistem & Developer`**, dan **`🧪 Jalankan Tes`**.
