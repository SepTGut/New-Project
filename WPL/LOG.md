# LOG — Riwayat Investigasi WPL

Catatan kronologis: apa yang diperiksa, apa yang ditemukan, bagaimana diverifikasi.
Ditulis supaya pekerjaan tidak perlu diulang dan klaim bisa dicek ulang.

**Rentang:** 2026-12-04 → 2026-12-05
**Konteks:** investigasi sistem lama sebelum menulis kode WPL baru.

---

## 2026-12-04 — Sesi 1: Orientasi & Provenance

### Yang dilakukan

1. Baca `README.md` workspace → tiga aplikasi terpisah (`Opname/`, `WPL/`, `app/`), semuanya kosong.
2. Verifikasi klaim README: ketiga folder benar-benar kosong (`0 item`).
3. Petakan `OLD/` → `_misc`, `_rewrite-backup-v1`, `data`, `docs`, `GAS`, `graphify-out`, `ppo`, `releases`, `wabot`, `web`.
4. Baca `BLUEPRINT.md` §1 (provenance) dan §4 (arsitektur as-built).

### Temuan: sistem lama = tiga proyek yang ditempel

| # | Proyek asal | Bukti |
|---|---|---|
| 1 | Stock Opname (Streamlit `app.py`), pemilik `bimasakti192` | branch `main` isinya hanya `app.py` + `requirements.txt` |
| 2 | **ServerWAbotPPO** — bot laporan progres, **repo terpisah**, pemilik `SepTGut` | `.gitignore:27` masih meng-ignore `ServerWAbotPPO/`; `change.md:515` menyebut *"the standalone PPO Job Progress Reporting bot"* |
| 3 | KPMscript — proyek ketiga di luar repo | 14 referensi, pola cetak + logo REKAINDO |

`wabot/` **tidak pernah ada** sebelum commit `7495ddf` ("add unified WhatsApp bot with PPO reporting", 2026-09-21). Commit itu menambahkan `ppoService.js` 386 baris, `server.js` 468, `messageHandler.js` 803, dan `laporan-progress.xlsx` 4,8 MB sekaligus.

**Kesimpulan:** ini bukan penambahan fitur — ini penyerapan repo lain. Defect arsitektur terbesar bukan bug di kode, tapi keputusan merge itu.

---

## 2026-12-04 — Sesi 2: Membaca Kode Bot

### File yang dibaca

| File | Baris | Isi |
|---|---|---|
| `OLD/wabot/src/bot.js` | 340 | socket Baileys, QR/pairing, auto-reconnect, LID resolution |
| `OLD/wabot/src/handlers/messageHandler.js` | 1.608 | router + wizard + session store |
| `OLD/wabot/src/ppoService.js` | 465 | master lookup, tulis Excel, embed foto, "cloud sync", FAQ |
| `OLD/wabot/src/server.js` | 751 | Express `:3001`, dashboard, `/api/reports/*`, `/api/simulate`, `/metrics` |
| `OLD/wabot/src/dataService.js` | 858 | jalur gudang → GAS + CSV fallback |
| `OLD/GAS/Code.js` | 1.083 | `action: opname` dengan `LockService` |
| `OLD/GAS/Config.js` | 111 | `SPREADSHEET_ID`, `DRIVE_FOLDER_ID`, kolom |

### Temuan: alur wizard 7 langkah

Pemicu `!lapor` → state machine per-JID, persist ke `sesi-aktif.json`.

| # | `step` | Menyimpan |
|---|---|---|
| 1 | `pilih_gedung` | `gedung`, **`tanggalMulai`, `jamSelesai`** |
| 2 | `pilih_sub_pekerjaan` | `subPekerjaan`, `daftarTitik` |
| 3 | `pilih_titik_lokasi` | `titikLokasi` |
| 4 | `input_progres` | `progres` (teks bebas) |
| 5 | `pilih_status` | `status` |
| 6 | `input_kendala` | `kendala` |
| 7 | `kirim_foto` | `namaFileFoto` → commit |

### Temuan: wizard menelan seluruh bot

Blok `if (ppoSession)` di baris 700 mencegat hampir semua input. Di langkah `input_progres`, mengetik `!opname ITEM-1 5` akan tersimpan sebagai deskripsi progres. Hanya `batal`, `!menu`, `!faq`, `link`, dan foto yang lolos.

---

## 2026-12-04 — Sesi 3: Verifikasi Data Nyata

Bukan inferensi — file dibuka langsung dengan `openpyxl`.

### `laporan-progress.xlsx` — 33 laporan

**`Progres` tidak bisa dipakai sebagai data.** 22 nilai berbeda:

```
40% ×4 · 10 ×3 · 30% ×2 · 10% ×2 · 90% ×2 · 20% ×1 · 80% · 60% · 100% · 1 · cek
pemasangan titik lampu (0/10)
Pemasangan titik lampu (2/10) titik
- pemasangan bracket kipas ceiling
Penarikan kabel MDP-2.1 ke SDP-8 (50%)
Pemasangan ducting AC selesai 15 meter
Pemasangan pipa chiller 15m
```

Empat tipe data dalam satu kolom: persentase, jumlah mentah, rasio, catatan bebas.

**Foto tidak pernah tersemat.**

| Pemeriksaan | Hasil |
|---|---|
| `namaFileFoto` terisi | 10 / 33 |
| kolom `Foto` terisi | **0 / 33** |
| `xl/media/` di dalam zip | **tidak ada** |
| `xl/drawings/` di dalam zip | **tidak ada** |
| `foto-laporan/` | hanya `.gitkeep` |

Bot tetap membalas *"Foto Bukti: Tersimpan & Tersemat"*.

**`Jam Selesai` bukan jam selesai.** Diisi di langkah 1, bukan saat submit:

```
input 10:23:55  jamSelesai 16:13  → 6 jam SEBELUM submit
input 16:09:00  jamSelesai 15:00  → 69 menit lebih awal
input 11:04:25  jamSelesai 10:27  → 37 menit lebih awal
```

**10 / 33** laporan punya "jam selesai" lebih awal dari waktu input.

**Status hampir tidak bermakna:** 30 `Open`, 3 `Close`.

**Identitas lemah:** hanya 3/33 dari login sungguhan. Sisanya nama profil WhatsApp (`fathurrozi` ×15, `Setyo Guntur S.` ×5, `Prasetya` ×5), plus 3 × `Petugas Lapangan` dan 3 × `Web Simulator User`. Satu baris `Nomor Pengirim` = `11459258007709@lid` (LID mentah, resolusi gagal di jalur ini).

### `data-titik-lokasi.xlsx` — struktur jebakan

| Pemeriksaan | Hasil |
|---|---|
| Sheet | `Data Titik Lokasi`, 1.231 × 9 |
| Merged cell | **214** |
| Baris 1 | legenda (bukan header) |
| Baris 2 | header: `No \| Nama Gedung \| Sub Pekerjaan \| Titik Lokasi` |
| Baris data | 1.229 |
| Baris dengan Gedung/Sub kosong | **1.157** (fill-down) |
| Baris ekor kosong | 179 |
| **Titik valid** | **1.050** = 1.229 − 179 |

Parse naif → hanya **36** titik terbaca, bukan 1.050.

Distribusi: **36 gedung · 2 sub · 72 kombinasi · Mekanikal 554 / Elektrikal 496**. Semua gedung punya kedua sub. Terbesar `Kawasan` 190 titik.

---

## 2026-12-04 — Sesi 4: Di Mana Data Tinggal

### Path data rusak

Kelima cabang `resolveDataDir()` (`ppoService.js:15`) diuji — **semuanya gagal**:

```
DATA_DIR ../data/ppo (cwd=wabot)  → OLD\data\ppo         missing
__dirname/../../data/ppo          → OLD\data\ppo         missing
__dirname/../data/ppo             → OLD\wabot\data\ppo   missing
__dirname/../data                 → OLD\wabot\data       missing
cwd/data/ppo                      → OLD\wabot\data\ppo   missing
```

Data nyata ada di `OLD/ppo/` karena folder direstrukturisasi manual (`data/ppo` → `ppo`). Git masih melacaknya sebagai `data/ppo/`:

```
data/ppo/data-titik-lokasi.xlsx
data/ppo/laporan-progress.xlsx
data/ppo/foto-laporan/.gitkeep
data/ppo/faq.xlsx
```

Menjalankan bot hari ini → `fs.mkdirSync` membuat folder kosong baru, bot jalan tanpa gedung/laporan, lalu menulis laporan ke lokasi yang salah. Dua salinan divergen.

### Webhook PPO adalah teater

`PPO_APPS_SCRIPT_URL` di-ping → menjawab:

```json
{"status":"online","service":"WhatsApp Reporting Bot Webhook"}
```

Tapi hanya **ping stub**. Grep `token|fotoBase64|waktuInput|gedung` di seluruh `OLD/GAS/*.js` = **0 hasil**. Tidak ada sheet "Laporan". `catch` menelan error, `res.data.ok` dibuang.

### Google Sheets — masih hidup

| Sheet | Baris | Isi |
|---|---|---|
| `Opname` | 64 | Lokasi Rak, Kode Material, Nama, Masuk, Keluar, Qty, UoM, Deskripsi, Link Foto |
| `User` | 2 | `admin`, `user1` — **password plaintext** |
| `Log` | 4 | audit transaksi |
| `Tcard` | — | template cetak |

Sheet `Opname` dan `User` **dipublikasikan sebagai CSV tanpa auth** — siapa pun dengan URL bisa membaca seluruh inventaris dan password.

### Deployment GAS gudang rusak

```
GET .../exec?action=ping  →  "Fungsi skrip tidak ditemukan: doGet"
```

`action=inventory`, `action=search`, `action=check` — semuanya gagal dengan error yang sama. Jalur `doPost` (dipakai `!opname`) belum diuji karena butuh payload lengkap.

### Sesi WhatsApp aktif

`OLD/wabot/auth_info_baileys/` — 40 file, `creds.json`:

```
me.id      : 6285792102131:23@s.whatsapp.net
registered : True
platform   : android
```

Sesi **hidup dan terpasang**. `.gitignore` sudah mengecualikan `**/auth_info_baileys/` dan `.env` — keduanya tidak masuk git.

---

## 2026-12-05 — Sesi 5: Asal-usul Master & Handoff

### Provenance file master

Dibaca dari `docProps/core.xml` di dalam xlsx:

```
dc:creator        : openpyxl
cp:lastModifiedBy : muhammad fathur
dcterms:created   : 2026-08-20T06:51:34Z
dcterms:modified  : 2026-08-24T02:10:41Z
Application       : Microsoft Excel
```

**Kesimpulan:**

1. File **dibuat oleh skrip Python** (`openpyxl` = library penulis xlsx), bukan diekspor dari sistem.
2. Dibuat **2026-08-20**, diedit Excel oleh **"muhammad fathur"** **2026-08-24**.
3. **Skrip generatornya tidak ada di repo ini.** Satu-satunya `.py` yang pernah di-commit adalah `app.py` (Streamlit lama, 2026-09-01).
4. Masuk git di `7495ddf` (2026-09-21) — dibawa bersama `ServerWAbotPPO`.

### Sumber kontennya: dokumen BOM proyek

`faq.xlsx` menyebut asalnya eksplisit:

```
ELEKTRIK SEKOLAH RAKYAT
Proyek : Sekolah Rakyat
No BOM : BM-203-03E-REKA-IV-2026
No WBS : R1-26406
```

Kosakata master (`LVMDP`, `MDP-2.1`, `SDP-8`, `NYFGBY 4 X 240 mmsq`, `PC.Jockey Pump`) berasal dari BOM/WBS pekerjaan elektrikal-mekanikal proyek tersebut.

### Inkonsistensi kosakata gedung

Hanya **4 dari 36** gedung master yang muncul di kolom `Bangunan` faq:

| Sumber | Kosakata |
|---|---|
| `faq.xlsx` (13 nilai) | `Kawasan`, `Asrama PA/PI`, `Rusun PA`, `Rusun PI`, `Gedung SMP`, `Gedung SMA`, `GuestHouse`, `Serbaguna`, `MBG & Gudang`, `Kantin SD/SMP/SMA`, `Genset` |
| `data-titik-lokasi.xlsx` (36 nilai) | `G.GSG`, `G.SMP Lt.1`, `G.Asrama Putri SD1 Lt.1`, `Gedung Dapur dan Gudang`, … |

faq mengelompok per **tipe gedung**, master per **gedung + lantai**. Dibuat orang berbeda untuk tujuan berbeda.

### Koreksi asumsi penting

Asumsi "yang ditanyakan bot semuanya dari master" **hanya sebagian benar**:

| Langkah wizard | Dari master? |
|---|---|
| Gedung, Sub Pekerjaan, Titik Lokasi | ✅ ya |
| **Progres, Status, Kendala, Foto** | ❌ **tidak** — diketik pengguna |

Master hanya menyediakan **pohon lokasi**. Isi progres adalah yang diketik teknisi — itulah sebabnya berantakan.

### Artefak yang dibuat

Folder `WPL/` diisi:

```
WPL/
├── README.md                        indeks + ringkasan
├── LOG.md                           file ini
├── data/master/
│   ├── data-titik-lokasi.xlsx       salinan byte-identik (SHA256 cocok)
│   ├── titik-lokasi.json            turunan fill-down, siap pakai
│   └── titik-lokasi.csv            turunan datar
└── docs/
    ├── 01-sistem-lama.md            cara kerja bot WA lama
    ├── 02-data-master.md            struktur & jebakan master
    ├── 03-keputusan.md              4 keputusan + rekomendasi
    └── 04-handoff.md                ringkasan untuk sesi baru
```

Verifikasi: SHA256 `91B5BE1F8BA2A485E6A4E57397A35D91E4FFEC609369B55FABE971E7337DE05B` identik antara `OLD/ppo/` dan `WPL/data/master/`. File asli tidak disentuh (timestamp tetap `2026-10-05 20:30:49`).

---

## Ringkasan temuan per tingkat keparahan

| # | Temuan | Bukti | Dampak |
|---|---|---|---|
| 1 | Foto tidak pernah tersimpan | 0/33 tersemat, `xl/media` absen | Bukti pekerjaan hilang, klaim palsu |
| 2 | `Progres` free-text | 22 nilai/33 baris | Tidak bisa diagregasi — alasan modul ini ada |
| 3 | Tanpa lock | `tulisSatuLaporanKeExcel` read-modify-write | Laporan bersamaan saling menghapus |
| 4 | Tanpa auth di `!lapor` | tidak cek `session` | Stored XSS via `kendala` → ambil alih bot |
| 5 | `Jam Selesai` = jam mulai | 10/33 lebih awal dari input | Data waktu tidak bisa dipercaya |
| 6 | Cloud sync no-op | 0 match di GAS | Tidak ada backup, tidak pernah dilaporkan |
| 7 | Path data rusak | 5/5 cabang gagal | Bot jalan dengan dataset kosong |
| 8 | Password plaintext terpublikasi | sheet `User` CSV publik | Kredensial bocor |
| 9 | GAS gudang `doGet` hilang | "Fungsi skrip tidak ditemukan" | Jalur baca gudang mati |
| 10 | Wizard menelan bot | blok baris 700 | Perintah lain tidak terjangkau |

---

## Cara memverifikasi ulang

Semua klaim di atas bisa dicek dengan perintah berikut. Python yang dipakai:

```
C:\Users\user\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe
```

```python
# 1. Foto tidak tersemat
import zipfile
z = zipfile.ZipFile(r'OLD/ppo/laporan-progress.xlsx')
print([n for n in z.namelist() if 'media' in n or 'drawing' in n])   # -> []

# 2. Progres berantakan
import openpyxl, collections
ws = openpyxl.load_workbook(r'OLD/ppo/laporan-progress.xlsx').worksheets[0]
rows = [r for r in ws.iter_rows(min_row=2, values_only=True)]
print(collections.Counter(str(r[8]) for r in rows))

# 3. Master 1.050 titik
ws2 = openpyxl.load_workbook(r'WPL/data/master/data-titik-lokasi.xlsx').worksheets[0]
n = 0; g = s = None
for r in ws2.iter_rows(min_row=3, values_only=True):
    if r[1]: g = str(r[1]).strip()
    if r[2]: s = str(r[2]).strip()
    if g and s and r[3]: n += 1
print(n)   # -> 1050

# 4. Path data rusak
import os
print(os.path.exists(r'OLD/data/ppo'))   # -> False
print(os.path.exists(r'OLD/ppo'))        # -> True
```

```powershell
# 5. Webhook PPO hanya ping stub
Invoke-WebRequest 'https://script.google.com/macros/s/AKfycbxQtwgSTXFNIdXcBk5B4SqErtIzP9NFKw7_JJUUlV4wZUMiy1ESw8hLmIWRG6AlirNm7g/exec?action=ping' -UseBasicParsing | Select-Object -ExpandProperty Content

# 6. GAS gudang rusak
Invoke-WebRequest 'https://script.google.com/macros/s/AKfycbyLDBXj86JNfidv5tgnryVygaEsbsuPePuOtVN7O2iYA4DE8dR2In5j2xfuuWU3AGOK/exec?action=ping' -UseBasicParsing | Select-Object -ExpandProperty Content
# -> "Fungsi skrip tidak ditemukan: doGet"
```

---

## Yang belum diperiksa

Jujur soal batas investigasi ini:

- `doPost` GAS gudang — jalur `!opname` sebenarnya belum diuji end-to-end
- `barcodeService.js`, `lidService.js`, `logger.js` — belum dibaca detail
- `OLD/web/` (Vue 3) — hanya dipastikan tidak ada fitur progres di dalamnya
- `OLD/_rewrite-backup-v1/` — hanya `WPL/README.md` yang dibaca
- `OLD/releases/*.zip` — belum dibuka
- `OLD/docs/change.md` — dibaca sebagian (596 baris, 40+ versi)
