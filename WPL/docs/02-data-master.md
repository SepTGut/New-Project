# 02 — Data Master: Titik Lokasi

> **Status (2026-12-11 — Arsip Referensi):** Pada rilis `v1.0.0`, WPL tidak lagi menanamkan data master dari `data-titik-lokasi.xlsx` / `titik-lokasi.json` ke dalam kode (`MasterData.gs` sudah dihapus). Master Data kini diambil dinamis dari **link Google Sheet eksternal** melalui `MasterSync.gs` — lihat [`08-v1-sheet-native.md`](08-v1-sheet-native.md). File `data/master/` di bawah tetap disimpan sebagai referensi proyek Sekolah Rakyat.

Dokumen ini menjelaskan isi `data/master/`, cara membacanya, dan jebakan yang harus dihindari.

---

## 1. Apa ini

Daftar **titik pekerjaan** untuk proyek "Sekolah Rakyat". Setiap titik adalah satu unit pekerjaan yang bisa dilaporkan progresnya — misalnya *"Lighting Dan Stop Kontak Lantai 1 (Ruang Direktur)"*.

Hirarkinya tiga tingkat:

```
Gedung  →  Sub Pekerjaan  →  Titik Lokasi
```

Contoh:

```
G.GSG
├── Mekanikal
│   ├── Pekerjaan Tata Udara Lantai 1 (Gudang Alat)
│   ├── Pekerjaan Tata Udara Lantai 1 (Area Persiapan)
│   └── ... (9 titik)
└── Elektrikal
    ├── Lighting Dan Stop Kontak Lantai 1 (Ruang Direktur)
    └── ... (20 titik)
```

---

## 2. Angka kunci

| Fakta | Nilai |
|---|---|
| Total titik lokasi | **1.050** |
| Gedung | **36** |
| Sub pekerjaan | **2** |
| Kombinasi gedung × sub | **72** |
| Gedung terbesar | `Kawasan` — 190 titik |
| Sheet | `Data Titik Lokasi` |

Distribusi per sub:

| Sub pekerjaan | Titik |
|---|---|
| `Mekanikal` | 554 |
| `Elektrikal` | 496 |

Semua 36 gedung punya **kedua** sub pekerjaan. Jadi langkah "pilih sub pekerjaan" tidak pernah bisa dilewati.

---

## 3. Daftar 36 gedung (urutan asli file)

Urutan ini penting: bot lama menampilkan menu berdasarkan urutan kemunculan pertama, jadi nomor menu bergantung pada urutan ini.

| # | Gedung | Titik |
|---|---|---|
| 1 | G.GSG | 29 |
| 2 | Rumah Pompa | 3 |
| 3 | Power House | 13 |
| 4 | Gedung Dapur dan Gudang | 32 |
| 5 | Rusun Guru 1 Lt. 1 | 12 |
| 6 | Rusun Guru 1 Lt. 2 | 20 |
| 7 | Rusun Guru 2 Lt. 1 | 13 |
| 8 | Rusun Guru 2 Lt. 2 | 12 |
| 9 | G.SMP Lt.1 | 60 |
| 10 | G.SMP Lt.2 | 23 |
| 11 | G.Asrama Putri SD1 Lt.1 | 29 |
| 12 | G.Asrama Putri SD1 Lt.2 | 28 |
| 13 | G.Asrama Putra SD1 Lt.1 | 28 |
| 14 | G.Asrama Putra SD1 Lt.2 | 28 |
| 15 | G.Asrama Putri SD2 Lt.1 | 28 |
| 16 | G.Asrama Putri SD2 Lt.2 | 28 |
| 17 | G.Asrama Putra SD2 Lt.1 | 27 |
| 18 | G.Asrama Putra SD2 Lt.2 | 28 |
| 19 | Kantin SD | 11 |
| 20 | Kantin SMP | 11 |
| 21 | Kantin SMA | 11 |
| 22 | G.Asrama Putra SMP Lt.1 | 28 |
| 23 | G.Asrama Putra SMP Lt.2 | 28 |
| 24 | G.Asrama Putri SMP Lt.1 | 29 |
| 25 | G.Asrama Putri SMP Lt.2 | 28 |
| 26 | Kawasan | 190 |
| 27 | G. SD Lt.1 | 60 |
| 28 | G. SD Lt.2 | 25 |
| 29 | Gedung Masjid | 20 |
| 30 | Gedung Ibadah | 8 |
| 31 | Gedung Guesthouse Lt.1 | 25 |
| 32 | Gedung Guesthouse Lt.2 | 22 |
| 33 | G.Asrama Putra SMA Lt.1 | 28 |
| 34 | G.Asrama Putra SMA Lt.2 | 28 |
| 35 | G.Asrama Putri SMA Lt.1 | 28 |
| 36 | G.Asrama Putri SMA Lt.2 | 29 |

---

## 4. Tiga file, satu sumber

```
data/master/
├── data-titik-lokasi.xlsx   ← SUMBER ASLI. Jangan diubah.
├── titik-lokasi.json        ← turunan ternormalisasi (untuk aplikasi)
└── titik-lokasi.csv         ← turunan datar (untuk inspeksi)
```

`data-titik-lokasi.xlsx` adalah **salinan byte-identik** (SHA256 `91B5BE1F…7DE05B`) dari `OLD/ppo/data-titik-lokasi.xlsx`. File asli tidak disentuh.

Dua file turunan dibuat supaya aplikasi tidak perlu mem-parse Excel dan tidak perlu mengulang logika fill-down.

---

## 5. ⚠️ Jebakan struktur file Excel

File ini **tidak** berbentuk tabel biasa. Kalau di-parse naif, hasilnya salah.

### Baris 1 adalah legenda, bukan header

```
Legenda: isi baris di bawah header. Baris kuning adalah CONTOH — boleh dihapus
atau ditimpa. Sub Pekerjaan HARUS diisi persis "Mekanikal" atau "Elektrikal".
```

### Baris 2 adalah header sebenarnya

| Kolom | Isi |
|---|---|
| A | `No` |
| B | `Nama Gedung` |
| C | `Sub Pekerjaan` |
| D | `Titik Lokasi` |

Header berwarna biru (`FF4472C4`), bold.

### Baris 3 ke atas adalah data — dengan merged cell

Ada **214 merged cell**. Gedung dan Sub Pekerjaan hanya ditulis **sekali** di baris pertama kelompoknya, lalu baris-baris berikutnya **kosong** dan berarti "sama seperti di atas".

```
baris 3:  No=1, Gedung=G.GSG, Sub=Mekanikal, Titik=Pekerjaan Tata Udara Lantai 1 (Gudang Alat)
baris 4:  No=  , Gedung=     , Sub=        , Titik=Pekerjaan Tata Udara Lantai 1 (Area Persiapan)
baris 5:  No=  , Gedung=     , Sub=        , Titik=Pekerjaan Tata Udara Lantai 1 (Ruang Serbaguna)
```

Dari 1.229 baris data, **1.157 baris punya sel Gedung dan Sub kosong**. Naif parsing → hanya 36 titik terbaca, bukan 1.050.

**Solusi: fill-down.** Simpan nilai terakhir yang tidak kosong, pakai untuk baris berikutnya. Ini yang dilakukan bot lama di `ppoService.js:94`:

```js
if (baris['Nama Gedung']) gedungTerakhir = ...;
if (baris['Sub Pekerjaan']) subTerakhir = ...;
return { ...baris,
         'Nama Gedung': baris['Nama Gedung'] || gedungTerakhir,
         'Sub Pekerjaan': baris['Sub Pekerjaan'] || subTerakhir };
```

### 179 baris kosong di ekor

Setelah baris 1052 ada 179 baris yang hanya punya nomor urut tapi Titik Lokasi kosong. Baris-baris ini **dibuang** — bukan data.

Kalau semua jebakan di atas ditangani: `1229 − 179 = 1050` titik. Angka itu yang benar.

---

## 6. Format `titik-lokasi.json`

Sudah fill-down, siap dipakai. Struktur:

```json
{
  "metadata": {
    "sumber": "data-titik-lokasi.xlsx",
    "sheet": "Data Titik Lokasi",
    "proyek": "Sekolah Rakyat",
    "catatan": "...",
    "aturan_layout": { ... },
    "sub_pekerjaan_valid": ["Mekanikal", "Elektrikal"]
  },
  "ringkasan": {
    "jumlah_gedung": 36,
    "jumlah_titik": 1050,
    "jumlah_kombinasi_gedung_sub": 72,
    "per_sub": { "Mekanikal": 554, "Elektrikal": 496 },
    "baris_dilewati": 179
  },
  "gedung": [
    {
      "nama": "G.GSG",
      "total_titik": 29,
      "sub": [
        { "nama": "Mekanikal", "jumlah": 9,  "titik": ["...", "..."] },
        { "nama": "Elektrikal","jumlah": 20, "titik": ["...", "..."] }
      ]
    }
  ],
  "titik": [
    {
      "no_sumber": 1,
      "baris_sumber": 3,
      "gedung": "G.GSG",
      "sub_pekerjaan": "Mekanikal",
      "titik_lokasi": "Pekerjaan Tata Udara Lantai 1 (Gudang Alat)"
    }
  ]
}
```

Dua bentuk sekaligus:

- `gedung[]` — bersarang, untuk membangun menu bertingkat
- `titik[]` — datar, untuk pencarian dan pembuatan ID

`baris_sumber` menyimpan nomor baris di file Excel asli, supaya setiap entri bisa dilacak balik ke sumbernya. **Pertahankan field ini** — itu satu-satunya jejak audit ke file asli.

---

## 7. Format `titik-lokasi.csv`

Satu baris = satu titik, 1.050 baris + header:

```csv
no_sumber,baris_sumber,gedung,sub_pekerjaan,titik_lokasi
1,3,G.GSG,Mekanikal,Pekerjaan Tata Udara Lantai 1 (Gudang Alat)
,4,G.GSG,Mekanikal,Pekerjaan Tata Udara Lantai 1 (Area Persiapan)
```

`no_sumber` kosong bila sel `No` di file asli kosong — ini normal, bukan error.

---

## 8. Masalah kualitas data di sumber

Saat menulis aplikasi baru, hal-hal ini akan muncul:

**Nama titik nyaris duplikat.** Perbedaan hanya pada spasi dan tanda kurung:

```
Lighting Dan Stop Kontak Lantai 1 (Ruang Direktur)
Lighting Dan Stop Kontak Lantai 1 (Ruang Server)
Lighting Dan Stop Kontak Lantai 1 (Ruang Guru)
Instalasi Air Bersih Lantai 1 (Titik A/Barat)
Instalasi Air Bersih Lantai 1 (Titik A/ Barat)
Instalasi Air Bersih Lantai 1 (Titik A)(Barat)
Instalasi Air Bersih Lantai 1 (Titik A) (Barat)
```

Empat varian untuk titik yang secara fisik mungkin sama. **Jangan** deduplikasi otomatis — bisa jadi memang titik berbeda. Tapi jangan juga memakai nama sebagai identifier.

**Nama sangat panjang.** Beberapa mencapai 133 karakter:

```
Pekerjaan Instalasi SDP Asrama Putri SD-1 ke LP & PP LT-2 Gedung Asrama Putri SD-1 Menggunakan Kabel NYY 4 X 10 mmsq
```

Tidak muat di satu baris chat WhatsApp. Ini salah satu alasan menu bernomor dipakai.

**Karakter non-ASCII.** Ada `—` (em dash) dan `"` (kurung kurawal) di beberapa nama. Enkod harus UTF-8 di semua lapisan.

**Nama mengandung karakter teknis.** Contoh: `Koneksi ke Panel`, `Instalasi LVMDP ke MDP-1.1 Gedung SMA (Kabel NYFGBY 4 X 240 mmsq)`. Ada titik, tanda kurung, koma, dan `&`.

---

## 9. Rekomendasi untuk aplikasi baru

1. **Jangan pakai nama sebagai kunci.** Buat ID stabil per titik (misal `GSG-MEK-001`) yang tidak berubah walau nama diedit.
2. **Jangan parse Excel di runtime.** Pakai `titik-lokasi.json`, atau impor sekali ke database saat seeding.
3. **Pertahankan `baris_sumber`.** Itu jejak audit ke file asli.
4. **Anggap file Excel sebagai read-only.** Kalau perlu edit master, lakukan di sumber lalu regenerasi turunan — jangan bolak-balik.
5. **Validasi `sub_pekerjaan`.** Hanya `Mekanikal` dan `Elektrikal` yang sah — legenda file sendiri menegaskan ini.
6. **Pisahkan gedung "Kawasan".** 190 titik (18% dari total) ada di satu entri ini. Mungkin perlu sub-kategori, tapi itu keputusan bisnis, bukan teknis.
