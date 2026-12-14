# Referensi Tema — 3 Sheet

> **Status (2026-12-11 — Arsip Riset Tema):** Tata letak final `Laporan` memakai **header di baris 6 dan data di baris 7** (banner `#1B3A4B` di baris 1–2, FIND box di baris 3–4, group header di baris 5), sedangkan modal dialog menggunakan tema *Warm Stone & Ivory* (`2×`) — lihat [`08-v1-sheet-native.md`](08-v1-sheet-native.md).

Diperiksa 2026-12-05. Semua bisa dibaca lewat CSV publik (gviz), tapi **tidak bisa
di-export xlsx** karena token clasp hanya punya `drive.file` (bukan `drive.readonly`).

---

## 1. Line Feeding Distribution

`1dLHOZvubbBgT0mxv_ZS-Bjzd_9m6bs2VjirHkfAv5fU`

```
Short ID | Nomor KPM              | Dibuat Pada
k024     | 024/PPO/LF/IX/2026     | 2026-09-08T02:20:26.116Z
k025     | 025/PPO/LF/IX/2026     | 2026-09-08T03:14:21.916Z
...
s161     | 161/PPO/LF/XII/2026    | 2026-12-04T06:30:22.373Z
```

| Aspek | Nilai |
|---|---|
| Baris | 266 |
| Kolom | **3** (semua baris persis 3) |
| Header | baris 1 |
| Format | **flat table, tanpa banner, tanpa FIND box** |

**Pola:** paling minimal dari ketiganya. Satu baris = satu dokumen. Ada dua
prefiks ID: `k` dan `s`.

---

## 2. STTPP

`18B5MjT31htcunJTU2uVZmCN-LYdQBPmLsKvxD9ow3Fg`

```
SURAT TANDA TERIMA PENYERAHAN PRODUK PENGENDALIAN 2026
SISTEM | No (Oto) | TANGGAL (Oto) | \ (Oto) | NO URUT TAHUN | NO URUT BULAN |
KODE PEJABAT | KODE TYPE | UNIT | BETA TEST ... | TAHUN | PROYEK | ITEM |
KODE MATERIAL | DESKRIPSI BARANG | PIC KPM | ...
```

| Aspek | Nilai |
|---|---|
| Baris | **2** |
| Kolom | **20** |
| Header | baris 1, **multi-baris** (`\n` di dalam sel) |
| Baris 2 | hanya angka `1..20` (penomoran kolom) |

**Pola:** template **surat/dokumen**, bukan database. Header sangat deskriptif
dengan anotasi tipe input: `(Oto)`, `(SemiOto)`, `SISTEM/ADMIN`.

Ini yang paling beda dari dua lainnya — ini **formulir cetak**, bukan tabel data.

---

## 3. OpName

`1eBnKw6JZKfa9UbncITRow1vn6qcAYsPzeamFezDrU6s`

```
row 1-2  : banner  "OPNAME MARKETPLACE PERENCANAAN & PENGENDALIAN OPERASIONAL"  (merged)
row 3-4  : FIND box  "FIND :"  (merged C3:D4)
row 5    : header   No | Id | Lokasi | Kode Material | Spesification | Status |
                    Qty | UoM | Description | Latest Update | By | Foto
row 6+   : data
```

| Aspek | Nilai |
|---|---|
| Baris | 51 (1 header + 50 data) |
| Kolom | **12** (A..L) |
| Frozen rows | 5 |
| AutoFilter | `A5:L5` |
| Merged | banner `A1:K2`, FIND `A3:K4` |

**Pola:** ini yang paling matang — **banner + search box + header + data**.
Kolom audit di akhir: `Latest Update`, `By`, `Foto`.

---

## Pola tema yang muncul

| Elemen | LineFeeding | STTPP | OpName | → WPL |
|---|---|---|---|---|
| Banner judul (merged 2 baris) | ❌ | ✅ (inline) | ✅ | ✅ **pakai** |
| Kotak FIND / search | ❌ | ❌ | ✅ | ✅ **pakai** |
| Header row terpisah | ✅ | ✅ | ✅ | ✅ |
| Penomoran kolom (1..N) | ❌ | ✅ | ❌ | ❌ tidak perlu |
| Kolom audit di kanan | ❌ | ❌ | ✅ | ✅ **pakai** |
| Flat table minimal | ✅ | ❌ | ❌ | — |

**Kesimpulan tema:** OpName adalah referensi paling lengkap. Tiga elemen yang
layak dibawa ke WPL:

1. **Banner 2 baris** — judul + subjudul, merged, tidak pernah ditulis script
2. **Kotak FIND** — pencarian langsung di sheet
3. **Kolom audit di kanan** — `Latest Update`, `By`, plus `Foto`

---

## Yang perlu diputuskan

Kalau WPL ikut tema OpName, maka **bukan** 17 kolom di baris 1, tapi:

```
row 1-2 : banner "WPL — WORK PROGRESS LOG"        (merged A1:Q2)
row 3-4 : FIND box                                 (merged A3:Q4)
row 5   : header  17 kolom Anda
row 6+  : data
```

**Konsekuensi:** semua script harus pakai `HEADER_ROW = 5` dan `DATA_START_ROW = 6`,
bukan 1 dan 2. Kode yang sudah saya tulis masih pakai 1/2 — perlu diubah.

---

## Catatan teknis

| Hal | Status |
|---|---|
| Baca CSV | ✅ ketiga sheet bisa |
| Baca metadata (nama, owner) | ✅ ketiga sheet bisa |
| **Export xlsx** | ❌ **403** — token tidak punya `drive.readonly` |
| Warna / font / border | ❌ tidak terbaca dari CSV — perlu export xlsx atau screenshot |

Jadi saya **belum bisa** melihat warna, font, atau border aslinya. Yang terbaca
baru struktur dan teks. Kalau warna penting, saya perlu salah satu dari:
- screenshot sheet-nya, atau
- Anda export manual ke xlsx lalu taruh di folder WPL

---

## Temuan sampingan

Sheet **OpName** isinya sekarang **data dummy** — semua 50 baris berlabel
`[DUMMY-1BF459F2]` dengan `By = Dummy Data`, timestamp `2026-12-05 23:33:27`
(semalam). Artinya sheet itu baru di-seed ulang, bukan data produksi.
