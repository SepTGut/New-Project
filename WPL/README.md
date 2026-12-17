# WPL — Work Progress Log (`v1.0.0`, Sheet-Native + `wabot`-Ready)

Aplikasi untuk **teknisi dan operator mencatat progres pekerjaan lapangan** langsung di dalam Google Sheets (dengan modal dialog terpandu *Warm Stone & Ivory*, ketik langsung via `onEdit`, pencarian `FIND :`, foto bukti terverifikasi SHA-256 di Google Drive, serta *Master Data* berbasis **link Google Sheet eksternal**).

- **Status:** **v1.0.0 + bridge `Webhook.gs` dibangun, terverifikasi 147/147 tes lokal & 6/6 live probe, sudah di-push via `clasp` (23 file), dan terhubung ke [`../app/`](../app/README.md) (Phase 0–6 selesai)**
- **Spreadsheet:** `WaBot` ([buka spreadsheet](https://docs.google.com/spreadsheets/d/1IUY3Y-LN5ht2gtwJOlBJq_YUiBaFcfR2ehTsRaCpbWw/edit))
- **Apps Script ID:** `1siIruRfNeCskJer3x0AC9Rq6RAaiVSmpXPS7IfUE2bQjh3DcUEtUURIh` (`ProgressLogger`)
- **Dokumentasi terkini:** [`docs/08-v1-sheet-native.md`](docs/08-v1-sheet-native.md) · **Diagram Alur (Obsidian/Mermaid):** [`docs/09-flow-diagrams.md`](docs/09-flow-diagrams.md) · **Handoff:** [`docs/04-handoff.md`](docs/04-handoff.md) · **Rincian kode:** [`apps-script/README.md`](apps-script/README.md)

---

## Ringkasan Arsitektur Baru (`v1.0.0`)

1. **Sheet-Native Terpadu (gaya `Opname/`):**
   - **Guided Modals:** Form `📝 Lapor Progres` (`2240×1520`), `📊 Rekap & Riwayat` (`2200×1440`), `📚 Hubungkan & Sync Master` (`1400×1100`), dan `ℹ️ Tentang Sistem & Developer` (`1120×1200`).
   - **Ketik Langsung (`onEdit`):** Ketik atau pilih `ID Titik` di kolom `F` baris 7+ `Laporan` → otomatis mengisi `No`, `IdLaporan`, `Tanggal`, `Bangunan`, `Job`, `Pekerjaan`, status default, `_Pekerjaan`, dan `_Audit`.
   - **Kotak `FIND :` & Drawing Buttons:** Semua aksi menu adalah fungsi global tanpa argumen (`wplOpenReportDialog`, `wplNewReport`, `wplContinueReport`, `wplFind`, `wplOpenRekap`, `wplOpenMasterSync`, `wplFormat`, `wplAbout`) yang bisa dipasang langsung ke tombol gambar (*Insert → Drawing → Assign script*).
2. **Master Data via Link Google Sheet Eksternal (`MasterSync.gs`):**
   - Tidak ada lagi daftar titik yang di-hardcode di kode (`MasterData.gs` dihapus).
   - Operator cukup menempel URL Google Sheet Master lewat **`⚡ WPL ▸ 📚 Master Data ▸ 🔗 Hubungkan & Sync Master`**, atau membuat spreadsheet template otomatis lewat **`📄 Buat Template Sheet Master`**.
   - Mendukung sheet pribadi/internal (`SpreadsheetApp.openByUrl`), auto-generate `ID Titik` bila kosong, toleran terhadap baris BOM kosong (*fill-down*), normalisasi typo `Mekanikal`/`Elektrikal` sekaligus fleksibel menerima disiplin lain (mis. `Sipil`), serta kolom opsional `Target` & `Satuan` untuk kalkulator `%` otomatis.
3. **Terintegrasi WhatsApp Bot & Web PWA ([`../app/`](../app/README.md) via `Service.gs` + `Webhook.gs`):**
   - Seluruh logika bisnis berada di `Service.gs` tanpa ketergantungan UI (`{ ok, data, code, message }`), diekspos aman melalui `Webhook.gs` ber-HMAC-SHA256 dan dikonsumsi oleh [`../app/`](../app/README.md) (bot WhatsApp `wabot` + PWA `apps/web`). Untuk deploy host/Windows lihat [`../app/set-up.md`](../app/set-up.md).
4. **About Me Terkunci & Segel Integritas (`About.gs` + `scripts/seal_integrity.mjs`):**
   - Identitas pengembang (`Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L · 2026`) dilindungi hash SHA-256 deterministik (`_SYSTEM_SEAL`) yang mengunci seluruh fungsi aplikasi bila metadata atau `AboutDialog.html` dimodifikasi.

---

## Format Sheet Master Data Eksternal (Untuk Operator)

Buat Google Sheet (baris 1 = header, baris 2+ = data, 1 baris = 1 titik):

| Header | Wajib? | Aturan & Nilai | Contoh |
|---|---|---|---|
| `ID Titik` | Opsional | Kode unik stabil. Dipertahankan jika diisi; **otomatis dibuat** (`GSG-ELE-001`) bila kosong | `GSG-ELE-001` |
| `Gedung` | **Wajib** | Nama gedung / lantai (sel kosong setelahnya otomatis fill-down) | `G.GSG` |
| `Sub Pekerjaan` | **Wajib** | `Mekanikal`, `Elektrikal` (typo dinormalisasi), atau disiplin lain (`Sipil`, `Plumbing`) | `Elektrikal` |
| `Titik Lokasi` | **Wajib** | Nama ruangan / unit titik pekerjaan | `Lighting Lantai 1 (Ruang Direktur)` |
| `Target` | Opsional | Angka target volume untuk kalkulator `%` di dialog | `10` |
| `Satuan` | Opsional | Satuan volume (`titik`, `meter`, `unit`, `set`, `m2`, `kg`) | `titik` |
| `Aktif` | Opsional | `Ya` / `Tidak` (kosong = `Ya`) | `Ya` |

---

## Struktur Folder

```text
WPL/
├── README.md                     ← ringkasan utama (file ini)
├── LOG.md                        ← catatan investigasi sistem lama (arsip)
├── data/
│   ├── master/                   ← arsip master titik lokasi Proyek Sekolah Rakyat (1.050 titik)
│   └── *.xlsx                    ← analisis & desain referensi tema
├── docs/                         ← dokumentasi proyek (lihat tabel di bawah)
└── apps-script/
    ├── .clasp.json               ← terhubung ke ProgressLogger
    ├── .claspignore
    ├── .env.example              ← daftar Script Properties
    ├── README.md                 ← dokumentasi teknis Apps Script v1.0.0
    ├── scripts/seal_integrity.mjs ← generator segel SHA-256 About.gs
    ├── tests/run_tests.js        ← 147 tes lokal (Node)
    └── src/                      ← seluruh modul .gs dan dialog .html
```

---

## Indeks Dokumentasi (`docs/`)

| Dokumen | Status | Isi |
|---|---|---|
| [`docs/09-flow-diagrams.md`](docs/09-flow-diagrams.md) | ✅ **Terkini** | **10 diagram alur Mermaid (Obsidian-ready)** arsitektur, `svcSubmitReport`, SHA-256 foto, Master Sync, `onEdit`, `Webhook.gs`, dan segel integritas |
| [`docs/08-v1-sheet-native.md`](docs/08-v1-sheet-native.md) | ✅ **Terkini** | Spesifikasi lengkap `v1.0.0` sheet-native, format Master Link, kontrak `Service.gs`, dan hasil verifikasi |
| [`docs/04-handoff.md`](docs/04-handoff.md) | ✅ **Terkini** | Ringkasan posisi proyek saat ini & langkah verifikasi manual di Google Sheets |
| [`docs/01-sistem-lama.md`](docs/01-sistem-lama.md) | Arsip | Cara kerja & temuan bug pada bot WhatsApp lama (`OLD/wabot/`) |
| [`docs/02-data-master.md`](docs/02-data-master.md) | Arsip | Struktur referensi data master Proyek Sekolah Rakyat (`data/master/`) |
| [`docs/03-keputusan.md`](docs/03-keputusan.md) | Superseded | Catatan tradeoff awal (digantikan `08-v1-sheet-native.md`; 5 aturan anti-regresi tetap berlaku) |
| [`docs/05-referensi-tema.md`](docs/05-referensi-tema.md) | Arsip | Riset tema & struktur dari 3 sheet referensi |
| [`docs/06-fase1-selesai.md`](docs/06-fase1-selesai.md) | Arsip | Laporan Fase 1 awal (formatter & master awal) |
| [`docs/07-fase2-selesai.md`](docs/07-fase2-selesai.md) | Superseded | Prototipe backend + Web App awal (digantikan arsitektur sheet-native `v1.0.0`) |
