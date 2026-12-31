# WPL — Work Progress Log (`apps-script` v1.0.0)

Implementasi **sheet-native Google Apps Script** untuk mencatat progres pekerjaan lapangan di dalam spreadsheet [`WaBot`](https://docs.google.com/spreadsheets/d/1IUY3Y-LN5ht2gtwJOlBJq_YUiBaFcfR2ehTsRaCpbWw/edit) — dirancang mengikuti pola [`Opname/`](../../Opname/README.md), dengan arsitektur siap sambung ke WhatsApp Bot (`wabot`) melalui `Service.gs`.

- **Script ID:** `1siIruRfNeCskJer3x0AC9Rq6RAaiVSmpXPS7IfUE2bQjh3DcUEtUURIh` (`ProgressLogger`)
- **Versi:** `1.0.0`

---

## Fitur & Alur Kerja

### 1. Dua Cara Mencatat Progres di Sheet
1. **Guided Modals (`⚡ WPL ▸ 📝 Lapor Progres` / `🆕 Pekerjaan Baru` / `🔄 Lanjutkan Pekerjaan`):**
   - Form dua panel (*Warm Stone & Ivory*, teks `#000000`, `2240×1520`): pilih gedung → sub pekerjaan → cari titik lokasi, atau pilih pekerjaan berjalan (`WI-xxxx`).
   - Progres **persen 0–100%** dengan slider + input angka + tombol cepat (`0/25/50/75/100`), ditambah **Kalkulator Target → %** otomatis saat titik Master memiliki kolom `Target` & `Satuan`.
   - Upload **Foto Mulai** & **Foto Selesai** (kompresi klien `≤500 KB`), disimpan ke Drive folder `WPL-Foto-Laporan` dan **diverifikasi ulang byte-by-byte** dengan SHA-256 di `_Audit`. Link Drive yang dapat diklik ditulis langsung ke kolom P & Q.
   - Proteksi double-tap (`txnId` via `CacheService`) dan `LockService`.
2. **Ketik Langsung di Sheet (`onEdit` via `ManualEdit.gs`):**
   - Pilih atau ketik `ID Titik` di kolom `F` (`Laporan` baris 7+) → otomatis mengisi `No`, `IdLaporan`, `Tanggal`, `Bangunan`, `Job`, `Pekerjaan`, status default, serta membuat entri `_Pekerjaan` & `_Audit` (`Source = 'manual'`).
   - Ketik nama di kolom `User` → bila terdaftar aktif di tab `Operator`, kolom `Astatus` otomatis ditandai `✅`.

### 2. Master Data Berbasis Link Google Sheet (`MasterSync.gs`)
Tidak ada master statis di dalam kode:
- Paste URL Google Sheet Master di **`⚡ WPL ▸ 📚 Master Data ▸ 🔗 Hubungkan & Sync Master`**.
- Dibaca lewat `SpreadsheetApp.openByUrl()` (mendukung sheet privat/internal yang dibagikan ke akun Anda) lalu disimpan ke cache tab lokal `Master` (8 kolom) dan menyegarkan dropdown `Lokasi` + `Job` di `Laporan`.
- **`📄 Buat Template Sheet Master`** membuatkan spreadsheet template siap pakai di Drive beserta contoh baris dan menautkannya secara otomatis.

### 3. Struktur Tab di Spreadsheet `WaBot`

| Tab | Visibilitas | Fungsi |
|---|---|---|
| `Laporan` | Terlihat | Jurnal append-only **17 kolom** (`No..Foto Selesai`, header `"Tanggal Selesai"` sudah diperbaiki, FIND box `G3:Q4`, banner `#1B3A4B`) |
| `Master` | Terlihat | Cache lokal 8 kolom (`ID Titik..Aktif`) hasil sinkronisasi dari link Master Sheet |
| `Operator` | Terlihat | Daftar teknisi (`Nama | Role | Aktif`) untuk penandaan otomatis `Astatus = ✅` |
| `Catatan` | Terlihat | Dokumentasi tata letak, format link Master, dan daftar fungsi tombol gambar |
| `_Pekerjaan` | Tersembunyi | Induk work item (`WI-0001..`), tanggal assign, progres terakhir, total laporan |
| `_Audit` | Tersembunyi | `Input At`, hash SHA-256 `Foto Mulai`/`Foto Selesai`, `Verified`, `Txn ID`, `Source` |

### 4. Pencarian, Rekap & Data Dummy
- **Pencarian 3-Lapis (`Search.gs` / `wplFind`):** Exact ID (`IdLaporan` / `ID Titik` / `WI-xxxx`) → token match → compact/fuzzy (Dice + bounded Levenshtein).
- **Rekap (`RekapDialog.html`):** Tabulasi progres per gedung (*latest avg* per titik unik & *overall avg*), riwayat laporan dengan filter & link foto Drive, serta detail kronologi tiap `WI-xxxx`.
- **Dummy Tools (`DummyData.gs`):** Pembuatan laporan dummy aditif (`[DUMMY-XXXXXXXX]`) dan penghapusan aman berbasis penanda tanpa menyentuh laporan asli.

---

## Arsitektur Siap `wabot` & PWA Companion (`Service.gs`)

Seluruh logika inti berada di `Service.gs` dalam fungsi `svc*` yang selalu dibungkus `guarded_()` (`assertAppIntegrity_()` + envelope `{ ok, data, code, message }`):
- `svcGetBootstrap()`, `svcGetMasterPoints(gedung, sub, query)`, `svcGetPekerjaanList(onlyOpen)`
- `svcComputeVolumePercent(done, target)`
- `svcSubmitReport(payload)` (menerima `source: 'dialog' | 'manual' | 'whatsapp' | 'web' | 'dummy'`, serta foto base64 atau URL eksternal)
- `svcGetRecentReports(limit)`, `svcGetPekerjaanDetail(idPekerjaan)`, `svcGetRekapGedung()`, `svcSearchLaporan(query, limit)`
- `svcSyncMaster(urlOrId, tabName)`, `svcCreateMasterTemplate()`, `svcGetMasterConfig()`

### Kesiapan Saat Ini vs Setup Phase 1 (`app/` — WAHA + PWA)

| Komponen | Status Saat Ini | Detail Implementasi |
|---|---|---|
| **Domain API (`Service.gs`)** | ✅ **Selesai & Di-push** | `guarded_()`, `txnId`, `LockService`, Drive SHA-256, `svcListOperators()` (`wpl.operators.list`), dan `source: 'whatsapp'\|'web'` pada `svcSubmitReport`. |
| **Endpoint HTTP (`src/Webhook.gs`)** | ✅ **Selesai & Di-push** | `doPost(e)` + `doGet(e)` ping ringkas, verifikasi HMAC-SHA256 JSON body, ±300s timestamp, nonce `CacheService`, `wpl.health`, blokir `ACTION_FORBIDDEN` untuk setup/format/dummy/tes. |
| **Config & Manifest Web App** | ✅ **Selesai, Di-deploy & Live (`6/6`)** | `PROP_WEBHOOK_SECRET` (`Config.gs`/`.env.example`) & blok `"webapp"` (`USER_DEPLOYING` + `ANYONE_ANONYMOUS`) sudah di-push, dideploy `/exec`, dan teruji live (**6/6**). *(Sebelum produksi penuh, rotasi `WEBHOOK_HMAC_SECRET` via `app/infra/scripts/init-env.ps1`.)* |
| **Tes Kontrak Webhook** | ✅ **Lulus (`147/147` + `6/6` Live)** | Uji HMAC valid/salah, replay nonce, timestamp kedaluwarsa, `wpl.health`, `wpl.operators.list`, `source: 'web'`, tamper lock, `ACTION_FORBIDDEN`, dan probe live `/exec`. |

Panduan setup lengkap `app/` Phase 0–6 (bot WhatsApp WAHA + PWA Companion) tersedia di [`../../app/set-up.md`](../../app/set-up.md) (Windows tanpa domain) dan [`../../app/docs/06-runbook.md`](../../app/docs/06-runbook.md) (produksi), sedangkan kontrak webhook ada di [`../../app/docs/02-gas-integration-contract.md`](../../app/docs/02-gas-integration-contract.md).

---

## Segel Integritas & About Me (`About.gs`)

Mengikuti standar proyek PKL lainnya (`KPM&LineFeeding_scirpt`, `STTP`, `Opname/`):
- Metadata (`Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L · 2026`) diverifikasi oleh `verifyAppSignature()` menggunakan hash SHA-256 (`_SYSTEM_SEAL`) dan pengecekan keberadaan `AboutDialog.html`.
- Jika metadata atau `AboutDialog.html` diubah/dihapus, `guarded_()`, `onOpen()`, dan `onEdit()` otomatis mengunci seluruh operasi (`SIGNATURE_INVALID`).
- Jalankan sinkronisasi segel setiap kali metadata di `About.gs` diperbarui secara sah:

```bash
node scripts/seal_integrity.mjs
```

---

## Daftar Menu & Tombol Gambar (`Menu.gs`)

Semua fungsi publik berikut tanpa argumen sehingga dapat dipasang langsung pada *Insert → Drawing → Assign script*:

| Fungsi | Aksi |
|---|---|
| `wplOpenReportDialog` / `wplNewReport` / `wplContinueReport` | Buka dialog input laporan |
| `wplFind` | Jalankan pencarian kotak `FIND :` (`G3:Q4`) |
| `wplOpenRekap` | Buka dialog Rekap & Riwayat |
| `wplOpenMasterSync` / `wplSyncMaster` / `wplCreateMasterTemplate` | Kelola & sinkronkan link Master Sheet |
| `wplFormat` / `wplSetup` / `wplHealthCheck` | Format ulang, setup 6 tab, atau cek kesehatan workbook |
| `wplToggleManualEdit` | Aktif/nonaktifkan ketik langsung `onEdit` |
| `wplGenerateDummyPrompt` / `wplInspectDummyPrompt` / `wplRemoveDummyPrompt` | Kelola data dummy uji coba |
| `wplRunTests` / `wplAbout` | Jalankan tes langsung di Sheets / buka kartu pengembang |

---

## Verifikasi & Push

```bash
cd D:\MyCode\PKL\Opname\WPL\apps-script
node scripts/seal_integrity.mjs
node tests/run_tests.js
clasp push --force
```

**Hasil tes lokal terakhir:** `PASSED: 147  FAILED: 0` (memuat seluruh 17 file `.gs` bersama-sama dalam satu VM, memvalidasi 5 template `.html`, menguji kunci integritas, sinkronisasi Master eksternal, submit laporan, verifikasi hash foto, `onEdit`, `FIND`, dummy cleanup, serta kontrak `Webhook.gs`).
