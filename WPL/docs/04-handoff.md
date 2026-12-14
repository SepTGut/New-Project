# 04 — Handoff: Ringkasan Status Terbaru

**Baca dokumen ini bersama [`08-v1-sheet-native.md`](08-v1-sheet-native.md) untuk konteks paling mutakhir.**

**Status terakhir:** `2026-12-14` · **WPL `v1.0.0` + `Webhook.gs` (Phase 1) selesai, lulus `147/147` tes lokal & `6/6` live probe (`/exec`), segel integritas aktif, 23 file sudah di-push via `clasp`, dan sistem pendamping [`../../app/`](../../app/README.md) (Phase 0–6) sudah selesai dibangun.**

---

## 1. Di mana posisi kita sekarang

| Komponen | Status | Catatan |
|---|---|---|
| **Implementasi sheet-native (`apps-script/`)** | ✅ Selesai & di-push | 23 file di-push ke `ProgressLogger` (`1siIruRfNeCskJer3x0AC9Rq6RAaiVSmpXPS7IfUE2bQjh3DcUEtUURIh`) terikat pada spreadsheet `WaBot` |
| **Tes otomatis lokal (`node tests/run_tests.js`)** | ✅ **147/147 lulus** | Memverifikasi 17 file `.gs` sekaligus tanpa duplikasi global, 5 template `.html`, kunci integritas, sync Master eksternal, submit, foto SHA-256, `onEdit`, `wplFind`, `DummyData`, dan kontrak `Webhook.gs` |
| **Kunci About Me & Segel Integritas** | ✅ Aktif | `Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L · 2026` dengan `verifyAppSignature()` mengunci seluruh entri & layanan |
| **Master Data berbasis link Google Sheet** | ✅ Siap pakai | Tidak lagi memakai `MasterData.gs` statis; terhubung via `SpreadsheetApp.openByUrl()` + generator template |
| **Bridge HTTP `Webhook.gs` & Live `/exec`** | ✅ **Terverifikasi Live (6/6)** | `verify-gas-webhooks.mjs` lulus 6/6 terhadap Web App `/exec` (`WEBHOOK_HMAC_SECRET` wajib dirotasi sebelum produksi) |
| **WhatsApp Bot (`wabot`) + PWA (`../../app/`)** | ✅ **Phase 0–6 Selesai** | Siap dijalankan di host Windows/Linux & pairing QR via `/admin` — ikuti [`../../app/set-up.md`](../../app/set-up.md) atau [`../../app/docs/06-runbook.md`](../../app/docs/06-runbook.md) |

---

## 2. Perubahan besar dibanding catatan investigasi awal (`01`–`07`)

Keputusan di [`03-keputusan.md`](03-keputusan.md) (SQLite + filesystem) dan prototipe Web App + password login di [`07-fase2-selesai.md`](07-fase2-selesai.md) telah **digantikan** pada rilis `v1.0.0`:

- **Fresh start:** 33 laporan lama dari `OLD/ppo/laporan-progress.xlsx` **tidak** dimigrasikan.
- **Sheet-native dulu:** tidak memakai Web App standalone maupun login username/password (`Auth.gs`, `Deploy.gs`, `WebApp.gs`, `Index.html`, `AppJs.html`, `Api.gs` dihapus). Operator memilih/mengetik nama dengan bantuan riwayat & tab `Operator`.
- **Master Data via link Google Sheet:** `MasterData.gs` dan `tools/gen_master.py` dihapus dan diganti `MasterSync.gs` + `MasterSyncDialog.html`.
- **Header `Laporan` dirapikan:** `"Taggal Selesai"` diperbaiki menjadi `"Tanggal Selesai"` dan spasi ekor di `"Keterangan"` dibersihkan.
- **Lima aturan anti-regresi tetap dipertahankan:** lock per transaksi (`LockService`), *append-only* dengan read-back verification, progres persen `0–100`, waktu selesai diisi saat lapor, foto diverifikasi SHA-256, dan HTML escaping penuh.

---

## 3. Yang harus dilakukan berikutnya (di dalam Google Sheets)

1. Buka spreadsheet [`WaBot`](https://docs.google.com/spreadsheets/d/1IUY3Y-LN5ht2gtwJOlBJq_YUiBaFcfR2ehTsRaCpbWw/edit) dan refresh tab → pastikan menu **`⚡ WPL`** tampil.
2. Klik **`⚡ WPL ▸ ⚙️ Sistem ▸ ✅ Setup / Validasi Sheet`** → setujui izin Google Sheets + Drive (*Allow*) sekali saja.
3. Hubungkan Master Data lewat **`⚡ WPL ▸ 📚 Master Data ▸ 🔗 Hubungkan & Sync Master`** (tempel link Google Sheet Master dengan header `ID Titik | Gedung | Sub Pekerjaan | Titik Lokasi | Target | Satuan | Aktif`) **atau** klik **`📄 Buat Template Sheet Master`** untuk membuat spreadsheet baru otomatis.
4. Uji coba **`📝 Lapor Progres`**, **`🔄 Lanjutkan Pekerjaan`**, **`🔎 Cari Laporan (FIND)`**, **`📊 Rekap & Riwayat`**, ketik langsung di baris 7+, **`ℹ️ Tentang Sistem & Developer`**, dan **`🧪 Jalankan Tes`**.

---

## 4. Peringatan lama yang masih relevan

- **Kredensial lama Opname:** bila Google Sheet Opname versi lama masih mempublikasikan tab `User` (`admin`/`user1` plaintext) sebagai CSV publik, cabut akses publiknya.
- **Perintah sinkronisasi lokal sebelum push ulang di masa depan:**

```powershell
cd D:\MyCode\PKL\Opname\WPL\apps-script
node scripts/seal_integrity.mjs
node tests/run_tests.js
clasp push --force
```
