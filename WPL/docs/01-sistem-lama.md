# 01 — Sistem Lama: `bot laporan progres`

> **Arsip Historis (2026-12-11):** Dokumen ini mendokumentasikan bot WhatsApp lama yang sudah dipensiunkan; untuk arsitektur terbaru lihat [`08-v1-sheet-native.md`](08-v1-sheet-native.md). *Koreksi catatan foto:* pada investigasi lanjutan ditemukan bahwa 18 gambar (11 unik) sempat tersemat di `laporan-progress.xlsx` pada commit `7495ddf` (4,8 MB) sebelum terhapus saat migrasi ulang di commit `ea57625` (menjadi 10 KB).

Dokumen ini menjelaskan **bagaimana sistem lama bekerja**, bukan bagaimana sistem baru seharusnya bekerja. Semua klaim di sini terverifikasi langsung terhadap kode di `../../OLD/wabot/` dan data di `../../OLD/ppo/`.

---

## 1. Apa itu sebenarnya

Bukan form, bukan API, bukan aplikasi web. Ini **state machine percakapan di atas WhatsApp**: bot bertanya satu hal per pesan, menyimpan jawaban sementara berdasarkan nomor pengirim, lalu lanjut ke langkah berikutnya. Tujuh pesan kemudian, satu baris muncul di file Excel.

Tidak ada form web untuk modul ini. Satu-satunya UI web adalah dashboard read-only yang menampilkan 8 laporan terakhir, plus kotak "simulator" yang menyuntikkan pesan palsu ke handler yang sama.

---

## 2. Asal-usul: ini repo lain

| Fakta | Bukti |
|---|---|
| Nama asli | `ServerWAbotPPO` — **repo terpisah**, bukan folder di repo ini |
| Penulis asli | `SepTGut` |
| Dilebur ke `wabot/` pada | commit `7495ddf` — *"add unified WhatsApp bot with PPO reporting"* |
| Commit itu menambahkan | `ppoService.js` 386 baris, `server.js` 468, `messageHandler.js` 803, plus `laporan-progress.xlsx` 4,8 MB |
| Bukti masih dianggap eksternal | `.gitignore:27` masih meng-ignore `ServerWAbotPPO/`; `change.md:515` menyebutnya *"the standalone PPO Job Progress Reporting bot"* |

`wabot/` **tidak pernah ada** sebelum commit itu. Ini bukan penambahan fitur — ini penyerapan repo lain.

---

## 3. Arsitektur

```
WhatsApp ──► bot.js (Baileys, auth_info_baileys/)
             │  membuang fromMe + @g.us, auto-reconnect
             ▼
          messageHandler.js  (1.608 baris: router + wizard + session store)
             │
             ├── ppoSessions: Map<phone, wizardState>  ──► sesi-aktif.json
             │
             ▼
          ppoService.js
             ├── baca   data-titik-lokasi.xlsx   (master, di-cache di memori)
             ├── tulis  laporan-progress.xlsx    (ExcelJS read-modify-write)
             ├── tulis  foto-laporan/*.jpg
             └── POST ke PPO_APPS_SCRIPT_URL     (tidak ada penerimanya)
```

Berjalan di **proses Node yang sama** dengan bot gudang, berbagi satu event loop dengan Express di `:3001`.

| File | Tugas |
|---|---|
| `bot.js` | siklus hidup socket Baileys — QR/pairing, auto-reconnect |
| `messageHandler.js` | router **dan** wizard **dan** session store (1.608 baris) |
| `ppoService.js` | lookup master, tulis Excel, sematkan foto, "cloud sync", FAQ |
| `server.js` | Express `:3001` — dashboard, `/api/reports/recent`, `/api/simulate`, `/metrics` |
| `logger.js` | log terminal verbose, termasuk `PPO-FLOW` per langkah |

---

## 4. Alur — 7 langkah

**Pemicu:** `!lapor` / `lapor` / `progress` / `progres`, dan hanya jalan jika belum ada sesi aktif.

```
User: !lapor
Bot:  "Selamat datang di Layanan Lapor Progress PPO 👋
       🏢 PILIH GEDUNG PEKERJAAN:
       1. G.GSG
       2. Rumah Pompa
       ... (36 gedung)
       Ketik nomor gedung (contoh: 1), atau batal."
```

| # | nilai `step` | Bot bertanya | Menerima | Disimpan |
|---|---|---|---|---|
| 1 | `pilih_gedung` | daftar 36 gedung bernomor | angka | `gedung`, **`tanggalMulai`, `jamSelesai`** |
| 2 | `pilih_sub_pekerjaan` | `1` Mekanikal / `2` Elektrikal | `1`/`2` atau katanya | `subPekerjaan`, `daftarTitik` |
| 3 | `pilih_titik_lokasi` | daftar titik untuk kombinasi itu | angka | `titikLokasi` |
| 4 | `input_progres` | *"jelaskan pekerjaan + volumenya (titik/meter/persen)"* | **teks bebas ≥3 karakter** | `progres` |
| 5 | `pilih_status` | `1` Open / `2` Close | `1`/`2` | `status` |
| 6 | `input_kendala` | kendala, atau `-` | teks / `-` | `kendala` |
| 7 | `kirim_foto` | kirim 1 foto, atau `-` | gambar / `-` | `namaFileFoto` → **simpan** |

Setiap transisi memanggil `simpanSesiAktif()`, yang menulis ulang seluruh `sesi-aktif.json`. Jadi container restart di tengah wizard tidak menghilangkan jawaban.

**Langkah 7 adalah titik commit.** Foto diunduh, dinamai `foto_<epoch>_<nomor>.jpg`, ditulis ke `foto-laporan/`, lalu `simpanLaporan()` dipanggil.

---

## 5. Yang ditulis

`simpanLaporan()` membangun dua objek lalu menulis **13 kolom** lewat ExcelJS:

```
Waktu Input | Nomor Pengirim | Nama Pengirim | Gedung | Tanggal Pengerjaan
Jam Selesai | Sub Pekerjaan | Titik Lokasi | Progres | Status | Kendala
Nama File Foto | Foto
```

Lalu **mencoba** POST ke `PPO_APPS_SCRIPT_URL` — fire-and-forget, nilai balik tidak pernah dicek.

---

## 6. Yang dibuktikan data nyata

Isi `laporan-progress.xlsx`: **33 laporan**.

### `Progres` benar-benar tidak bisa dipakai sebagai data

22 nilai berbeda untuk 33 baris:

```
40%  ×4      10      ×3     30%   ×2      10%   ×2     90%   ×2
pemasangan titik lampu (0/10)
Pemasangan titik lampu (2/10) titik
- pemasangan bracket kipas ceiling
Penarikan kabel MDP-2.1 ke SDP-8 (50%)
Pemasangan ducting AC selesai 15 meter
Pemasangan pipa chiller 15m
cek         1           20
```

`'cek'`, `'1'`, `'10'`, dan `'- pemasangan bracket...'` duduk di kolom yang sama. Tidak bisa dirata-rata, dijumlah, atau difilter. Persentase, rasio, jumlah mentah, dan catatan bebas adalah empat tipe data berbeda dalam satu sel.

### Foto tidak pernah masuk

- `namaFileFoto` terisi hanya di **10 dari 33** baris
- kolom `Foto` kosong di **semua 33** baris
- di dalam zip xlsx: `xl/media/` dan `xl/drawings/` **tidak ada**
- `foto-laporan/` hanya berisi `.gitkeep` — semua nama file yang dirujuk menunjuk file yang tidak ada

Tetap saja bot membalas *"Foto Bukti: Tersimpan & Tersemat"*.

### "Jam Selesai" bukan jam selesai

Diisi di langkah 1 (memilih gedung), bukan saat submit. Dibandingkan dengan `Waktu Input`:

```
input 10:23:55  "Jam Selesai" 16:13   → 6 jam SEBELUM laporan dikirim
input 16:09:00  "Jam Selesai" 15:00   → 69 menit lebih awal
input 11:04:25  "Jam Selesai" 10:27   → 37 menit lebih awal
```

**10 dari 33** laporan punya "jam selesai" lebih awal dari waktu input. Kolom ini sebenarnya adalah "jam user memilih gedung".

### Status hampir tidak bermakna

30 `Open`, 3 `Close`. `Open` juga merupakan default di dashboard.

### Identitas pengirim lemah

Hanya 3 dari 33 berasal dari login sungguhan. `Nama Pengirim` berisi nama profil WhatsApp: `fathurrozi` ×15, `Setyo Guntur S.` ×5, `Prasetya` ×5, plus 3 × `Petugas Lapangan` (fallback) dan 3 × `Web Simulator User` (dashboard). Satu baris `Nomor Pengirim` berisi `11459258007709@lid` — LID mentah, resolusi tidak berlaku di jalur ini.

---

## 7. Mengapa rusak secara struktural

Tiga hal ini struktural, bukan kosmetik:

**a. Wizard menelan seluruh bot.** Blok `if (ppoSession)` ada di baris 700 dan mencegat hampir semua input. Kalau Anda di langkah `input_progres` lalu mengetik `!opname ITEM-1 5`, teks itu tersimpan sebagai deskripsi progres. Hanya `batal`, `!menu`, `!faq`, `link`, dan foto yang lolos.

**b. Excel adalah database, tanpa lock.** `tulisSatuLaporanKeExcel()` melakukan read-modify-write penuh via ExcelJS setiap submit. Dua laporan bersamaan → satu baris hilang diam-diam. Jalur gudang punya `LockService` di GAS; jalur ini tidak punya apa pun.

**c. Cloud sync adalah teater.** `PPO_APPS_SCRIPT_URL` menunjuk deployment GAS yang tidak punya handler untuk `waktuInput`, `gedung`, `token`, atau `fotoBase64` — grep = 0 hasil. `catch` menelan error, nilai balik dibuang. Klaim *"dicadangkan ke cloud"* salah, dan tidak ada yang pernah tahu.

Ditambah: `kendala` adalah teks bebas yang dirender ke `innerHTML` di dashboard tanpa escaping, dan `!lapor` tidak butuh auth. Stored XSS yang bisa dipakai mengambil alih sesi WhatsApp bot.

---

## 8. Di mana datanya tinggal

| Data | Lokasi | Status |
|---|---|---|
| Laporan | `OLD/ppo/laporan-progress.xlsx` | 33 baris, 10 KB — **satu-satunya salinan** |
| Foto | `OLD/ppo/foto-laporan/` | **kosong**, 0 dari 33 foto ada |
| Sesi berjalan | `OLD/ppo/sesi-aktif.json` | `{}` |
| Master | `OLD/ppo/data-titik-lokasi.xlsx` | 1.050 titik |
| FAQ / pengadaan | `OLD/ppo/faq.xlsx` | 615 baris |
| Sesi WhatsApp | `OLD/wabot/auth_info_baileys/` | 40 file, sesi **aktif** (tidak masuk git) |

**Tidak ada backup cloud.** Webhook PPO hanya menjawab ping stub. Tidak ada sheet "Laporan" di spreadsheet.

⚠️ **Path data saat ini rusak.** Kelima cabang `resolveDataDir()` gagal karena folder sudah direstrukturisasi manual (`data/ppo` → `ppo`), sementara git masih melacaknya sebagai `data/ppo/`. Menjalankan bot hari ini akan membuat folder kosong baru dan berjalan tanpa gedung maupun laporan.

---

## 9. Satu kalimat

> Wizard tujuh pertanyaan di WhatsApp menulis progres teks-bebas ke satu file Excel lokal tanpa lock, tanpa auth, tanpa backup cloud yang berfungsi, dan dengan "jam selesai" yang dicap berjam-jam sebelum pekerjaan dilaporkan — di dalam proses yang sama dengan aplikasi gudang yang tidak berhubungan, karena dua repo dilebur dalam satu commit.
