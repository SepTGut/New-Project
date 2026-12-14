# Fase 1 — Selesai & Terverifikasi

> **Status (2026-12-11 — Diperbarui di `v1.0.0`):** Fondasi sheet terformat dari Fase 1 telah berkembang menjadi rilis penuh [`08-v1-sheet-native.md`](08-v1-sheet-native.md): typo `"Taggal Selesai"` diperbaiki menjadi `"Tanggal Selesai"`, `MasterData.gs` digantikan oleh sinkronisasi link Google Sheet eksternal (`MasterSync.gs`), dan fungsi menu/health check telah disatukan di `Menu.gs` & `Setup.gs`.

Tanggal: 2026-12-06
Spreadsheet: [`WaBot`](https://docs.google.com/spreadsheets/d/1IUY3Y-LN5ht2gtwJOlBJq_YUiBaFcfR2ehTsRaCpbWw/edit)
GAS project: `1siIruRfNeCskJer3x0AC9Rq6RAaiVSmpXPS7IfUE2bQjh3DcUEtUURIh` (`ProgressLogger`)

---

## Bug yang diperbaiki

`FormatWaBot.gs` membaca data master dengan indeks salah:

```js
// MasterData.gs menghasilkan 3 elemen
['G.GSG', 'Mekanikal', 'Pekerjaan Tata Udara Lantai 1 (Gudang Alat)']

// FormatWaBot.gs membaca 4 (off by one)
var g = data[i][1];   // 'Mekanikal'   ← salah
var s = data[i][2];   // nama titik    ← salah
data[i][3]            // undefined     ← salah
```

**Akibat terukur:**

| Metrik | Sebelum | Sesudah |
|---|---|---|
| Baris data | 1.049 | 1.050 |
| ID unik | **36** | **1.050** |
| Gedung unik | **2** (`Mekanikal`, `Elektrikal`) | **36** |
| Sel berisi `undefined` | **1.049** | **0** |

---

## Verifikasi (independen, dari luar)

Tidak memakai `healthCheck()` self-report. Dibaca lewat gviz CSV.

### Master — 14/14 OK

```
1050 data rows          ✓
1050 unique IDs         ✓
36 unique buildings     ✓
2 sub jobs              ✓
no empty titik          ✓
no "undefined" cells    ✓
gedung column is not sub-job names   ✓
all IDs match CODE-MEK/ELE-NNN       ✓
Mekanikal 554           ✓
Elektrikal 496          ✓
Kawasan 190             ✓
72 gedung x sub combos  ✓
```

Contoh ID: `GSG-MEK-001` … `ASPISMAL2-ELE-013`

### Format — 22/22 OK

| Elemen | Terverifikasi |
|---|---|
| Merge | 11 range: `A1:Q2`, `A3:C4`, `D3:E4`, `F3:F4`, `G3:Q4`, + 6 group |
| Banner | `#1b3a4b`, bold, 17pt, putih |
| FIND label / input | `#b45f06` / `#fff2cc` |
| Group header | `#a4c2f4` / `#9fc5e8` / `#72ff56` |
| Header 17 kolom | `#351c75`, bold, putih, wrap |
| Border header | SOLID `#000000` |
| Border data | SOLID `#d1d5db` |
| Zebra | `#ffffff` / `#ffe6dd` |
| Freeze | baris 6 |
| Filter | `A6:Q6` |
| Dropdown | Lokasi (range), Job, Status, JobStatus, Astatus, Progres |
| Lebar kolom | 17 kolom |
| Tinggi baris 6 | 42px |

### Header — teks asli dipertahankan

```
No | IdLaporan | Tanggal | User | Astatus(status account pekerja)*opsional |
Lokasi | Bangunan | Job | Pekerjaan | Tanggal Mulai | Taggal Selesai | Progres |
Status(perday) | Keterangan  | Job Status(overall) | Foto Mulai | Foto Selesai
```

`Taggal Selesai` **sengaja tidak dibetulkan** — sesuai keputusan Anda.

---

## Struktur sheet

```
Laporan
  row 1-2  banner      merged A1:Q2          #1b3a4b
  row 3-4  FIND box    A3:C4 label           #b45f06
                       D3:E4 + F3:F4 spacer
                       G3:Q4 input           #fff2cc
  row 5    group hdr   SISTEM / MASTER / MANUAL
  row 6    column hdr  17 kolom              #351c75
  row 7-206 data                             zebra #ffe6dd

Master
  row 1-2  banner
  row 3    header: ID Titik | Gedung | Sub Pekerjaan | Titik Lokasi | Label
  row 4-1053  1.050 titik, ID unik

Catatan
  dokumentasi format, 35 baris
```

---

## GAS project

| File | Isi |
|---|---|
| `Sheet.gs` | `formatLaporan()`, `seedMaster()`, `writeCatatan()`, `healthCheck()` |
| `MasterData.gs` | 1.050 titik (generated, jangan edit manual) |
| `Menu.gs` | menu `WPL` → format / master / catatan / setup / health |
| `Deploy.gs` | web-app entry: `?action=setup\|inspect\|cleanup` |
| `appsscript.json` | scopes `spreadsheets.currentonly` + `script.container.ui` |

### Menu

Buka spreadsheet → refresh → menu **WPL**:

```
1. Format sheet Laporan
2. Bangun sheet Master (1.050 titik)
3. Tulis sheet Catatan
─────────────
4. Setup lengkap
5. Health check
```

---

## Catatan teknis

**`scripts.run` tidak bisa dipakai** untuk project ini — selalu `NOT_FOUND`,
bahkan untuk `function ping(){return "pong"}`. Ini bukan bug kode.

**Cara eksekusi yang dipakai:** deployment web-app sementara
(`ANYONE_ANONYMOUS`, `USER_DEPLOYING`) dibuat → dipanggil sekali → langsung
dihapus dalam skrip yang sama. Semua deployment sementara sudah dihapus;
tinggal 2 deployment (yang asli + `MYSELF`).

**Border tidak terbaca lewat `Range.getBorder()` tingkat sel** — hanya
mengembalikan tepi luar. Yang benar: elemen `getTop()` dst. mengembalikan objek
dengan `getBorderStyle()` dan `getColor()`.

---

## Yang belum dikerjakan (Fase 2-4)

| Fase | Isi |
|---|---|
| 2 | Backend `submitReport()` menulis 17 kolom + `_Audit` untuk hash foto |
| 3 | Web app UI (form bertingkat, kompres foto) |
| 4 | Deploy + uji end-to-end |

**Keputusan yang masih terbuka:**

1. `Progres` — format kanonik `40%` / `2/10 titik` / `15 meter` (opsi A)?
2. `Tanggal` — waktu laporan dikirim, bukan tanggal pekerjaan?
3. `IdLaporan` — sequence global (1,2,3…) supaya unik antar pekerjaan?
