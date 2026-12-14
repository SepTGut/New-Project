# BLUEPRINT REWRITE — Smart Warehouse & PPO

> Dokumen ini adalah hasil deep-scan menyeluruh atas seluruh kode lama (237 MB di `old file/`),
> ditulis sebagai dasar rewrite from scratch. Semua temuan di sini **diverifikasi langsung**
> terhadap kode/artefak, bukan asumsi.

---

## 0. RINGKASAN EKSEKUTIF

**Sistem ini punya dua wajah yang tidak sepadan.**

Yang *diklaim* (README, nama folder, judul UI): "Stock Opname" — sistem penghitungan fisik stok gudang.

Yang *benar-benar berjalan*: **katalog pencarian material + editor master data**, ditambah **bot WhatsApp yang menulis laporan progres proyek ke file Excel lokal**. Fitur "opname" — inti dari nama sistemnya — **tidak ada di UI web sama sekali**. Endpoint `action:'opname'` sudah ditulis lengkap di backend (delta, absolut, foto-saja, clamp, akumulasi Masuk/Keluar, audit log) tapi **tidak pernah dipanggil oleh frontend**. Hanya bot WhatsApp yang memakainya.

**Lima temuan yang menentukan arah rewrite:**

| # | Temuan | Dampak |
|---|---|---|
| 1 | **Tiga proyek ditempelkan jadi satu.** `main` = Streamlit milik `bimasakti192`; `ServerWAbotPPO` (repo terpisah) dilebur ke `wabot/` di commit `7495ddf`; pola cetak dipinjam dari proyek ketiga `KPMscript`. | Semua bug terburuk berada di jalur jahitan antara dua modul: race Excel, event-loop blocking, otorisasi bolong, session dobel. Lihat §1 |
| 2 | `docker compose up` **tidak menjalankan bot**. `docker-compose.yml` hanya punya `stock-opname-web` + `cloudflared`. | README & `start.bat` menjanjikan `:3001/dashboard`; yang jalan hanya web |
| 3 | 4 action Apps Script yang dipanggil bot **tidak ada implementasinya** (`get_all_phone_users`, `get_user_by_phone`, `add_phone`, `remove_phone`). Grep di `GAS/*.js` = 0 match. | Auto-login via nomor WA adalah fitur hantu. Lebih buruk: action tak dikenal jatuh ke default `sync` → `fixFormat() + syncNoAndLinks() + setupUsersSheet()` — operasi tulis berat ke spreadsheet |
| 4 | `setupUsersSheet()` **menghapus setiap kolom bernama phone/nomor/hp/telepon**, sementara bot menyimpan nomor justru di sheet itu. | Sistem kontradiksi dengan dirinya sendiri. Fitur auto-login menulis ke kolom yang backend-nya sendiri hapus tiap sync |
| 5 | Backdoor plaintext aktif: `LOCAL_ACCOUNTS` (`admin/admin123`, `iit_lead/iit2026!`) dipakai setiap GAS timeout, plus nomor hardcoded `6282139540559` → role `Admin` karena `ADMIN_NOTIFY_NUMBER=` kosong di `.env`. | Saat Google down, siapa pun jadi Admin. Nomor pribadi tertulis di source |

**Rekomendasi: rewrite penuh, jangan refactor.** Bukan karena ukuran (≈5.800 baris JS masih wajar), tapi karena:
- lapisan kontraknya runtuh — 4 action backend tidak ada, 1 webhook cloud tanpa penerima, 1 sheet tulang punggung dihapus backend sendiri
- batas antara dua aplikasi berbeda sudah hilang — dilebur dalam satu commit, berbagi socket, event loop, dan dashboard

Tidak ada struktur yang layak dipertahankan; yang layak dipertahankan adalah **pengetahuan domainnya**.

---

## 1. PROVENANCE — SISTEM INI ADALAH TIGA PROYEK YANG DITEMPEKAN

Sebelum membahas purpose, ini fakta historis yang menentukan seluruh keputusan arsitektur:
**bukan satu sistem yang tumbuh, tapi tiga proyek berbeda yang disatukan paksa.**

| # | Proyek asal | Pemilik | Bukti | Nasib |
|---|---|---|---|---|
| 1 | **Stock Opname** (Streamlit `app.py`) | `bimasakti192` | Branch `main` isinya **hanya** `app.py` + `requirements.txt` + `.devcontainer`. Nol GAS, nol web, nol wabot | Ditulis ulang total oleh `SepTGut` → GAS + Vue 3 |
| 2 | **ServerWAbotPPO** — bot laporan progres lapangan, **repo terpisah** | `SepTGut` | `.gitignore:27` → `ServerWAbotPPO/` masih di-ignore. `docs/change.md:515` menyebutnya *"the standalone PPO Job Progress Reporting bot"* | **Dilebur** ke `wabot/` di commit `7495ddf` |
| 3 | **KPMscript** — proyek ketiga, di luar repo | pihak lain | 14 referensi: `Code.js` ×1, `Config.js` ×1, `PrintCardService.js` ×3, `change.md` ×9. Pola cetak, logo REKAINDO, *"KPMscript pattern"* | Hanya polanya dipinjam |

**Bukti merge PPO** — commit `7495ddf` ("add unified WhatsApp bot with PPO reporting"):

```
wabot/src/ppoService.js                 | 386 +++   ← lahir di sini
wabot/src/server.js                     | 468 +++   ← lahir di sini
wabot/src/handlers/messageHandler.js    | 803 +++   ← tumbuh dari 0
data/ppo/data-titik-lokasi.xlsx         | Bin 0 -> 39083
data/ppo/faq.xlsx                       | Bin 0 -> 97056
data/ppo/laporan-progress.xlsx          | Bin 0 -> 4808731   ← 4.8 MB
```

`wabot/` **tidak pernah ada** sebelum commit itu. Ini bukan penambahan fitur — ini penyerapan repo lain.

**Dua modul mengakui dirinya terpisah** — `messageHandler.js` punya dua menu, bukan satu:
- `📦 MODUL GUDANG & STOCK OPNAME` (`:518`)
- `📋 MODUL PROGRESS PEKERJAAN (PPO)` (`:551`)

Dan komentarnya sendiri (`:2-3`): *"Integrates Warehouse Stock Opname and PPO Field Job Progress Reporting into 1 WhatsApp contact."*

### Mengapa provenance ini krusial

**Defect arsitektur terbesar sistem ini bukan bug di kode — tapi keputusan merge itu.** Dua aplikasi dengan lifecycle berbeda dipaksa berbagi:

| Dimensi | Modul Gudang | Modul PPO |
|---|---|---|
| Pengguna | Petugas gudang | Teknisi lapangan |
| Source of truth | Google Sheets | File Excel lokal |
| Otorisasi | Butuh login | **Tidak ada sama sekali** |
| Volume tulis | per transaksi, jarang | per laporan, 5–30 menit/orang |
| Kebutuhan concurrency | LockService (sudah ada) | **tidak ada lock** → race |

Semua bug terburuk berada **di jalur jahitan** antara keduanya:
race Excel (D1), event-loop blocking (`XLSX.readFile` memblokir penerimaan pesan WA), otorisasi bolong (`!lapor` tanpa login → XSS), session dobel hitung (U2), dan `docker-compose` yang tidak memuat service bot sama sekali (B2).

**Konsekuensi untuk rewrite:** pertanyaan "PPO tetap satu proses dengan bot?" sudah dijawab oleh sejarahnya sendiri — keduanya **memang** terpisah sampai ditempelkan. Kembalikan batas itu.

### Koreksi terhadap analisis awal (B1) — dan apa artinya

Laporan pertama menyebut `DATA_DIR` menunjuk folder kosong sebagai bug desain. **Itu tidak akurat.** Faktanya:

- `.env` → `DATA_DIR=../data/ppo`
- git HEAD → `data/ppo/data-titik-lokasi.xlsx` ada
- Relatif terhadap `old file/wabot/`, path itu **benar** → `old file/data/ppo`

Path hanya putus karena **restrukturisasi folder manual** (`data/ppo` → `old file/ppo`), bukan karena desain salah. Git masih melacaknya di `data/ppo/`.

**Rekomendasi berubah:** jangan "perbaiki `DATA_DIR`" — **pertahankan `data/ppo/` sesuai git** dan jangan dipindahkan lagi. Sebelum rewrite, pulihkan dulu strukturnya:

```powershell
git checkout HEAD -- data/
```

**Pelajaran metodologis:** dua kesalahan analisis pertama saya (B1 dan asumsi "satu sistem") berasal dari sumber yang sama — **membaca working tree, bukan git history**. Working tree sudah direstrukturisasi manual; history belum. Untuk rewrite, `git ls-tree HEAD` adalah ground truth struktur folder, bukan `Get-ChildItem`.

---

## 2. APA SEBENARNYA SISTEM INI (PURPOSE)

### 2.1 Konteks nyata

Dari data di `faq.xlsx` dan `data-titik-lokasi.xlsx`:

- **Proyek:** "Sekolah Rakyat" — pembangunan sekolah
- **No BOM:** `BM-203-03E-REKA-IV-2026`, **No WBS:** `R1-26406`
- **Organisasi:** PT REKAINDO GLOBAL JASA (REKA INKA Group)
- **Unit:** Perencanaan dan Pengendalian Operasi (PPO)
- **Skala:** 36 gedung (`G.GSG`, `Power House`, `Rumah Pompa`, `G.Asrama Putri SMA Lt.1`, `Kantin SD`, `Kawasan`, …), **1.050 titik kerja**, 72 kombinasi (gedung × sub pekerjaan), 615 baris material pengadaan listrik

### 2.2 Dua modul, dua pekerjaan berbeda

| | **Modul A — Stock Opname Gudang** | **Modul B — Laporan Progres PPO** |
|---|---|---|
| Pertanyaan | "Barang ini apa, ada berapa, di rak mana, fotonya?" | "Pekerjaan di titik X sudah berapa persen, kendalanya apa?" |
| Pengguna | Petugas gudang | Petugas lapangan / teknisi |
| Source of truth | Google Sheets tab `Opname` (10 kolom) + Google Drive (foto) | File Excel lokal `laporan-progress.xlsx` |
| Data master | `Opname` sheet, header baris 5, data baris 6+ | `data-titik-lokasi.xlsx` (1.050 titik) |
| Operasi tulis | `!opname` (absolut / delta / foto), `!tambah`, edit via web | `!lapor` → wizard 7 langkah → append 1 baris Excel |
| Otorisasi | Butuh login; `!tambah` butuh Admin | **Tidak ada otorisasi sama sekali** |
| Audit | Sheet `Log` (timestamp, tipe MASUK/KELUAR, stok sebelum/sesudah, petugas) | Tidak ada |

### 2.3 Workflow nyata di lapangan (direkonstruksi dari kode + data)

**A — Opname di rak:**
1. Petugas memotret kartu material / barcode rak → kirim ke WhatsApp
2. `barcodeService` decode via ZXing (QR/Code128/Code39/EAN13), fallback OCR Tesseract bila blur
3. Kode hasil decode → cari di cache CSV 25 detik → render kartu teks, atau kirim foto Drive bila user menambah `G`
4. `!opname ITEM-04 +1` → GAS update `[Masuk, Keluar, Qty]` atomik (LockService) + append sheet `Log`
5. Balasan konfirmasi: old/new qty, badge MASUK/KELUAR, slot foto terisi

**B — Lapor progres:**
1. `!lapor` → daftar 36 gedung bernomor
2. Pilih gedung → **timestamp dicatat di sini** (bukan saat selesai — lihat §6.3)
3. Pilih sub (1=Mekanikal / 2=Elektrikal) → 1.050 titik difilter jadi daftar titik
4. Pilih titik → tulis progres → status (Open/Close) → kendala
5. Kirim 1 foto → simpan ke `foto-laporan/`, append baris Excel, embed gambar kolom M
6. Koordinator buka `:3001/dashboard` → 8 laporan terbaru, atau unduh `.xlsx`

### 2.4 Kenyataan lapangan yang terbaca dari data — dan artinya

| Fakta dari data | Implikasi desain |
|---|---|
| `Progres` berisi `"30%"`, `"10"`, `"cek"`, `"pemasangan titik lampu (0/10)"` | Kolom ini **tidak bisa diagregasi**. Modul PPO tidak menghasilkan angka — padahal itu seluruh alasan modul ini ada. Rewrite wajib membuat progres **tipeda** dengan fallback free-text |
| `Nomor Pengirim` berisi `11459258007709@lid`, `49422289367056@lid` | LID WhatsApp tidak ter-resolve ke nomor telepon. Tidak bisa ditelepon, tidak bisa di-join ke sheet User |
| `Nama Pengirim = "Web Simulator User"`, `+628123456789` | Simulator dashboard menulis ke file produksi tanpa dry-run |
| `Jam Selesai` = `16:13` tapi `Waktu Input` = `10.23` | Nama kolom menipu: itu jam **mulai**, dicatat di langkah 2 |
| 33 baris data, kolom `Foto` (M) **semua kosong**, `len(ws._images) == 0`, tidak ada `xl/media` di zip | Klaim bot `📷 Foto Bukti: Tersimpan & Tersemat` adalah **false positive**. Foto tidak pernah tersemat |
| 10 baris merujuk `1787714547729_...jpg` (tanpa prefix `foto_`), `foto-laporan/` hanya berisi `.gitkeep` | Skema penamaan berubah tanpa migrasi; semua referensi menunjuk file yang tidak ada |
| Laporan masuk tiap 5–30 menit per orang | Race condition pada Excel read-modify-write sangat mungkin |

---

## 3. KONDISI SEKARANG

```
D:\MyCode\PKL\Opname\
├── .devcontainer/devcontainer.json   ← masih Streamlit (Python 3.11, port 8501) — usang total
├── .github/workflows/ci.yml          ← build web + docker, TAPI me-lint GAS/Config.js dkk yang sudah tidak ada
├── .gitignore                        ← 'old file/' di-ignore
├── GAS/                              ← SKELETON
│   ├── Code.js                       ← 62 byte, "// Blank Google Apps Script"
│   ├── .clasp.json                   ← scriptId 1NZBn5MFU...WS4
│   └── appsscript.json               ← V8, Asia/Jakarta, ANYONE_ANONYMOUS
├── old file/                         ← 237 MB, seluruh sistem lama
└── graphify-out/cache/stat-index.json
```

**Status git:**
- Branch aktif: `alpha` @ `a34d81d` ("feat(wabot): add phone number pairing code login without QR scanning")
- `beta` = `alpha` minus 3 file terakhir (`docker-compose`, `bot.js`, `server.js`)
- `main` = **history berbeda sama sekali** — semua commit "Update app.py" (era Streamlit)
- Working tree: **semua file terhapus** (status `D`), tapi masih ada di HEAD → `git checkout .` bisa memulihkan
- Remote: `origin` = SepTGut/New-Project, `upstream` = bimasakti192/New-Project

**Yang ada di `old file/` (yang akan jadi sumber rewrite):**

| Path | Isi | Baris |
|---|---|---|
| `GAS/Code.js` | Dispatcher API + menu + audit log | 1.083 |
| `GAS/Config.js` | CONFIG getters, kolom, Script Properties | 111 |
| `GAS/Automation.js` | `onEdit`: auto No, auto hyperlink, gap-healing, safeguard qty | 343 |
| `GAS/FixFormat.js` | Standardisasi sheet + `setupLogSheet` | 221 |
| `GAS/UserService.js` | User sheet, verifyUser (plain+SHA256), cleanAllSheets | 365 |
| `GAS/PrintCardService.js` | Builder data kartu, logo chain, parseNumericRange | 337 |
| `GAS/PrintCardModal.html` | Template kartu A4 (server-rendered) | 498 |
| `GAS/PrintUserQR.html` | Template badge QR (mixed RPC) | 318 |
| `web/src/**` | Vue 3 SPA | ~1.900 |
| `wabot/src/**` | Bot WA + PPO engine + Express | ~4.200 |
| `docs/change.md` | Changelog 596 baris, 40+ versi deploy | 596 |
| `ppo/*.xlsx` | Data kerja nyata | 3 file |

---

## 4. ARSITEKTUR AS-BUILT

```
┌─────────────────┐   ┌──────────────────┐   ┌────────────────────┐
│  Vue 3 SPA      │   │  WhatsApp Bot    │   │  GAS Print Layer   │
│  3000 (nginx)   │   │  3001 (express)  │   │  (Sheets menu only)│
└────────┬────────┘   └────────┬─────────┘   └─────────┬──────────┘
         │                     │                        │
         │ POST text/plain     │ GET CSV 25s cache      │ HtmlService
         │ GET ?action=…       │ POST (7 actions)       │ showModalDialog
         ▼                     ▼                        ▼
    ┌──────────────────────────────────────────────────────────┐
    │        Google Apps Script Web App (ANYONE_ANONYMOUS)     │
    │  ping login search check opname inventory add update     │
    │  clean_sheets setup_user_sheet setup_log_sheet sync      │
    └───────────┬──────────────────────────┬───────────────────┘
                ▼                          ▼
         Google Sheets                Google Drive
         Opname / User / Log          foto material
                ▲
                │ (jalur terpisah, read-only)
         Published CSV (gviz)

    ┌──────────────────────────────────────────────────────────┐
    │  PPO Module (di dalam proses bot yang sama)              │
    │  data-titik-lokasi.xlsx → wizard → laporan-progress.xlsx │
    │  + webhook PPO_APPS_SCRIPT_URL (TIDAK ADA PENERIMANYA)   │
    └──────────────────────────────────────────────────────────┘
```

**Tiga hal yang membuat arsitektur ini rapuh:**

1. **Satu proses Node menjalankan dua sistem.** Express `:3001` dan Baileys socket berbagi event loop. Setiap `XLSX.readFile` sinkron (dipanggil tiap 8 detik oleh dashboard, tiap `!faq`, tiap laporan) **memblokir penerimaan pesan WhatsApp**.
2. **Tidak ada satu pun batas transport↔domain.** `messageHandler.js` 1.608 baris = router + view + controller + session store sekaligus.
3. **GAS adalah satu-satunya backend, tanpa autentikasi.** `access: ANYONE_ANONYMOUS` + action `clean_sheets` tanpa cek kredensial. Trust boundary = "punya URL publiknya".

---

## 5. KONTRAK DATA — AKAR DARI KACAUNYA

### 5.1 Satu item, empat bentuk berbeda

| Produsen | Bentuk field |
|---|---|
| GAS `action:inventory` | **DUA set sekaligus**: `'No','Lokasi Rak','Kode Material',…` **dan** `no, lokasiRak, kodeMaterial,…` + `fileId, imageUrl` |
| GAS `action:search` | camelCase saja (bentuk keempat, tidak dipakai web) |
| Published CSV (gviz→Papa) | Display-case saja: `No, Lokasi Rak, Kode Material, …` |
| `exported_source_inventory.json` | snake_case: `no, lokasi_rak, kode_material, nama_barang, link_foto, all_photo_links[]` |

**Pembaca** (`ItemCard.getVal`) mencocokkan key dengan **equality persis**, sehingga:
- `lokasiRak` **tidak** match — hanya `lokasi rak`, `lokasi`, `rak`
- `namaBarang` **tidak** match — hanya `nama barang`, `nama`

→ UI hanya bekerja **secara kebetulan** karena GAS mengirim duplikat display-case. Refactor backend satu baris bisa mematikan UI tanpa error.

`exportUtils.js` mengambil **union semua key** → CSV audit punya kolom ganda (`Kode Material` **dan** `kodeMaterial`).

### 5.2 Action yang dipanggil tapi tidak ada

| Action | Pemanggil | Implementasi di GAS |
|---|---|---|
| `get_all_phone_users` | `dataService.js:452` | ❌ **tidak ada** |
| `get_user_by_phone` | `dataService.js:581` | ❌ **tidak ada** |
| `add_phone` | `dataService.js:612` | ❌ **tidak ada** |
| `remove_phone` | `dataService.js:645` | ❌ **tidak ada** |

`Code.js:157` → `const action = (params.action || 'sync')` dan default branch (`:912-922`) menjalankan `fixFormat() + syncNoAndLinks() + UserService.setupUsersSheet()`. Jadi `!phone add` **memicu resync seluruh spreadsheet**, lalu `setupUsersSheet()` menghapus kolom phone.

### 5.3 Webhook PPO tanpa penerima

`ppoService.js:231-251` POST `{token, waktuInput, pengirim, gedung, …}` ke `PPO_APPS_SCRIPT_URL`. Grep `token|fotoBase64` di `GAS/*.js` = **0 match**. `handleApiRequest` tidak mengenal field `waktuInput`/`gedung`. Error ditelan (`catch`), jadi sinkronisasi cloud adalah **no-op yang tidak pernah dilaporkan gagal** — padahal bot membalas `_Laporan otomatis tersimpan ke file Excel dan dicadangkan ke cloud._`

---

## 6. TEMUAN KRITIS TERVERIFIKASI

### 6.1 Blocker (harus diputuskan sebelum menulis kode)

| ID | Temuan | Bukti |
|---|---|---|
| **B1** | **BUKAN BUG DESAIN — artefak restrukturisasi.** `DATA_DIR=../data/ppo` benar relatif terhadap `wabot/`. Git HEAD punya `data/ppo/`. Path putus karena folder dipindah manual (`data/ppo` → `old file/ppo`) | `git ls-tree HEAD` → `data/ppo/data-titik-lokasi.xlsx` ada; `Test-Path old file/data/ppo` → `False`. Lihat §1.3 |
| **B2** | Tidak ada service `wabot` di `docker-compose.yml` | grep `^  [a-z].*:` → hanya `stock-opname-web`, `cloudflared` |
| **B3** | 4 action phone tidak ada di GAS | grep = 0 match |
| **B4** | `setupUsersSheet()` menghapus kolom phone, bot menyimpan nomor di sana | `UserService.js:23-33` vs `dataService.js:428` |
| **B5** | Foto **tidak pernah** tersemat ke Excel meski bot bilang "Tersemat" | `laporan-progress.xlsx`: 33 baris, `len(ws._images)==0`, tidak ada `xl/media`, kolom M semua `''` |
| **B6** | Simpan laporan gagal tapi user diberi tahu sukses | `ppoService.js:312` return `{berhasil}`, `messageHandler.js:881-915` tidak pernah membacanya |

### 6.2 Keamanan

| ID | Temuan | Lokasi |
|---|---|---|
| **S1** | Backdoor plaintext `admin/admin123`, `user1/user123`, `staff/staff123`, `iit_lead/iit2026!` dipakai saat GAS timeout | `dataService.js:41-46`, `web/src/services/auth.js:7-23` |
| **S2** | Nomor admin hardcoded `6282139540559` → role Admin otomatis, karena `ADMIN_NOTIFY_NUMBER=` kosong | `dataService.js:529-539`; `.env` terverifikasi kosong |
| **S3** | LID hardcoded `43284831453184` di-seed ke nomor admin | `lidService.js:239-247` |
| **S4** | Stored XSS → takeover bot: `!lapor` tanpa login, `kendala` masuk `innerHTML`, `/api/request-pairing-code` tanpa auth | `server.js:625`, `:116` |
| **S5** | **QR badge mencetak password plaintext** ke `api.qrserver.com` (pihak ketiga), lalu ke badge fisik yang bisa difoto | `UserService.js:183-184` payload `{"u":…,"p":<plaintext>,"role":…}` |
| **S6** | Password plaintext dikirim di body POST dan dibandingkan plaintext | `api.js:189-197` → `UserService.js:238` |
| **S7** | `role:'IIT'` dinormalisasi jadi `'staff'` di web → akun tersembunyi dapat hak tulis | `auth.js:48-49` |
| **S8** | CSV injection: `deskripsi`/`namaBarang` tanpa guard `=+-@` | `exportUtils.js:30-36` |
| **S9** | `/api/reset-session`, `/api/simulate`, `/api/request-pairing-code` tanpa auth, listen `0.0.0.0` | `server.js:108,116,132,748` |
| **S10** | Kredensial sesi WA aktif di-commit, dan `bundle.ps1` **memasukkan** `auth_info_baileys` + `.env` asli ke zip rilis | `bundle.ps1:66,70-74` |
| **S11** | `.env.example` berisi ID produksi asli + hash password default | `.env.example:9,13,16,17` |

### 6.3 Integritas data

| ID | Temuan | Lokasi |
|---|---|---|
| **D1** | Excel read-modify-write penuh per laporan, tanpa lock, tanpa atomic rename → dua laporan bersamaan saling menghapus | `ppoService.js:160-223` |
| **D2** | `sesi-aktif.json` ditulis `writeFileSync` non-atomik tiap transisi wizard → crash = semua draft hilang diam-diam | `ppoService.js:446-451` |
| **D3** | `!opname` tanpa idempotency: timeout 25s setelah GAS **berhasil** → petugas ulangi → **stok terhitung dua kali** | `dataService.js:741-744` |
| **D4** | `parseCsv` memperlakukan `'` setara `"` → deskripsi `Kabel don't touch` menggeser semua kolom setelahnya | `dataService.js:195` |
| **D5** | Cache tidak di-refresh bila hasil parse 0 item → setiap pesan berikutnya unduh ulang CSV penuh (8s) sambil sajikan data basi | `dataService.js:269-289` |
| **D6** | Foto selalu disimpan `.jpg` apa pun format aslinya, lalu di-embed `extension:'jpeg'` → PNG/WebP gagal render di Excel diam-diam | `messageHandler.js:869`, `ppoService.js:209` |
| **D7** | `Tanggal Pengerjaan` & `Jam Selesai` dicatat saat **pilih gedung**, bukan saat selesai. Data membuktikan: input `10.23`, "jam selesai" `16:13` | `messageHandler.js:714` |
| **D8** | `!simulate` menulis ke Excel produksi tanpa dry-run — terbukti 3 baris "Web Simulator User" | `server.js:676` |

### 6.4 UX / correctness

| ID | Temuan | Lokasi |
|---|---|---|
| **U1** | User **terperangkap** di wizard PPO: `!menu`, `!login`, `!faq`, `!status` semua di-gate `&& !ppoSession`. Hanya `batal` yang lolos | `messageHandler.js:700-918` vs `:512,642,453` |
| **U2** | `activeSessionsCount` dihitung dobel (2 key Map untuk 1 orang LID) | `messageHandler.js:200-203` + `:67-69` |
| **U3** | Error apa pun → hanya `console.error`, user tidak dibalas. Plain-search 0 hasil juga diam | `messageHandler.js:1403-1405`, `:1395` |
| **U4** | `!input_progres` menolak foto tanpa caption dengan pesan menyesatkan "Deskripsi terlalu singkat" | `messageHandler.js:796` |
| **U5** | Kode material numerik murni (`12345`) tidak bisa dicari plain-text | `messageHandler.js:1394` |
| **U6** | `searchQuery` mencakup semua value termasuk URL → query `http` match semua baris | `App.vue:196-198` |
| **U7** | `v-for :key="idx"` → state edit (`isEditing`, `editData`) bocor ke item lain saat filter berubah | `App.vue:117` |
| **U8** | "Coba Lagi" di UI **dead** — `fetchInventory` tidak pernah throw, selalu resolve `[]` | `api.js:48-50,142-147` |
| **U9** | `URL.createObjectURL` tidak pernah di-revoke → leak memori di HP | `AddItemForm.vue:185`, `ItemCard.vue:251` |
| **U10** | Tanpa service worker, tapi ada badge "⚡ Offline" → app shell tidak bisa load offline sama sekali | grep `serviceWorker` = 0 |
| **U11** | `!tambah` delimiter `\|` tanpa escape; `qty` tidak divalidasi numerik → `!tambah r\|k\|n\|abc` sukses dengan qty 0 | `messageHandler.js:1178,1199` |
| **U12** | `!faq` baca XLSX 97 KB **sinkron** tiap panggilan | `ppoService.js:371-377` |

### 6.5 Print layer

| ID | Temuan | Lokasi |
|---|---|---|
| **P1** | **Bom waktu**: literal `'<?'` di dalam `<script>`. Bertahan hanya karena tidak ada `?>` setelahnya. Begitu ada scriptlet lain di bawahnya → seluruh fungsi render ditelan parser → modal blank | `PrintUserQR.html:239` |
| **P2** | 40.311 karakter data-URI PNG (~30 KB, 600×212) yang **tidak pernah bisa render** — 78% byte file | `PrintUserQR.html:232` |
| **P3** | Badge akan **terpotong lintas halaman**: grid 190mm = tepat lebar printable, tanpa `break-inside: avoid` | `PrintUserQR.html:87-90` |
| **P4** | `@page margin: 0` + padding 4mm → border luar & tanda potong masuk zona mati printer | `PrintCardModal.html:320-323` |
| **P5** | `.barcode-svg { width:100% }` menimpa geometri JsBarcode → CODE128 ter-clip, **tetap terlihat wajar tapi tidak terbaca scanner** | `PrintCardModal.html:247` |
| **P6** | Logo layer 1 (`LOGO_ID` dari Drive) **dead**: `.env` tidak punya `LOGO_ID`, `initializeScriptProperties` menulis `''` → `getLogoSafe()` throw tiap panggilan | `Config.js:28-30,104` |
| **P7** | `getPrintModalInitialData` & `getItemCardData` dead; yang kedua menarget fungsi **yang tidak ada** | `Code.js:1049-1076` |
| **P8** | XSS di badge: `innerHTML` dengan `${u.name}`, `${u.username}` dari sheet tanpa sanitasi | `PrintUserQR.html:296-309` |

### 6.6 Yang benar dan harus dipertahankan

Bukan semua hal buruk. Ini yang layak dibawa:

1. **Semantik `!opname` tiga mode** — absolut / delta (`+1`, `-2`) / foto-saja, dengan clamp negatif dan akumulasi Masuk/Keluar. Ini desain domain yang bagus dan cocok lapangan.
2. **`LockService.getScriptLock()` + tulis kontigu `[Masuk, Keluar, Qty]`** di GAS — atomik dan benar.
3. **Audit log `appendLogEntry`** — timestamp, tipe, jumlah, stok sebelum/sesudah, petugas. Struktur yang tepat.
4. **Kartu fisik Tcard 96×138mm, 4/A4** — spesifikasi fisik dari referensi nyata (lubang gantung Ø6mm, chamfer 45°, ledger 15 baris). Ini aset, jangan diubah.
5. **Pipeline barcode→OCR** — urutan *barcode dulu (<50ms), OCR fallback* benar. `sharp().rotate().resize(1200, inside)` tepat untuk foto 48MP.
6. **Pemisahan identitas (`from`) dari transport (`rawFrom`)** di wrapper `sendMessage` — konsep yang benar untuk LID, jarang orang benar.
7. **Fill-down rule** di `data-titik-lokasi.xlsx` — baris Excel mengosongkan gedung/sub agar terbaca manusia, kode mewarisi dari atas. Jangan ubah file, adaptasi kode.
8. **Tiga-tier read** (live GAS → CSV → cache) — strategi benar, implementasi salah.
9. **Kompresi gambar client-side** 1600px q0.75 — budget yang wajar untuk Sheets+Drive.
10. **`dns.setDefaultResultOrder('ipv4first')` + `family:4`** — mitigasi WSL2/Docker yang nyata dibutuhkan.
11. **Wizard bernomor** — untuk pengguna bersarung tangan, memilih `1`/`2` jauh lebih baik daripada mengetik nama gedung.

---

## 7. KEPUTUSAN ARSITEKTUR UNTUK REWRITE

### 7.1 Pertanyaan fundamental yang harus dijawab dulu

**Apakah sistem ini mencatat opname atau tidak?**

Hari ini: **tidak** (di web). Backend `action:'opname'` sudah siap tapi idle. Ini menentukan seluruh bentuk frontend:

- **Opsi A — Ya, ini alat opname.** Butuh: form hitung fisik, sesi/period opname, antrian submit offline, laporan selisih, kunci periode.
- **Opsi B — Tidak, ini katalog.** Ganti nama, hapus `action:'opname'` dari GAS, jangan pura-pura.

Rekomendasi: **Opsi A**, karena nama, sheet (kolom Masuk/Keluar/Log), dan endpoint backend semuanya sudah menunjuk ke sana. Yang hilang hanya UI-nya.

### 7.2 Target arsitektur

```
┌────────────────────────────────────────────────────────────┐
│  apps/web — Vue 3 + TS + Vite + PWA (service worker)       │
│  apps/web: login · search · add · EDIT · COUNT OPNAME      │
└─────────────────────┬──────────────────────────────────────┘
                      │ JSON, typed, ApiEnvelope
┌─────────────────────▼──────────────────────────────────────┐
│  backend GAS (serverless) — /exec                          │
│  pintu tunggal ber-token · validasi · LockService · audit  │
│  actions: session.login · inventory.list · inventory.get   │
│           opname.apply · item.create · item.update         │
│           user.phone.* (JIKA auto-login dipertahankan)     │
└─────────────────────┬──────────────────────────────────────┘
                      │
        ┌─────────────┴─────────────┐
        ▼                           ▼
  Google Sheets              Google Drive
  Opname · User · Log        foto material

┌────────────────────────────────────────────────────────────┐
│  apps/bot — Node + TS (proses TERPISAH dari web)           │
│  transport/whatsapp (Baileys) · transport/http (dashboard) │
│  modules/stock · modules/ppo                               │
│  journal NDJSON = source of truth → Excel = derived view   │
└────────────────────────────────────────────────────────────┘
```

**Enam keputusan yang tidak bisa ditawar:**

| # | Keputusan | Alasan |
|---|---|---|
| 1 | **Satu bentuk data kanonik** — satu adapter `toItem()`, komponen tidak boleh lagi melakukan "key archaeology" | Empat bentuk item hari ini adalah akar semua bug UI |
| 2 | **GAS ber-token wajib** — semua action butuh token; `clean_sheets`/`setup_*` hanya dari menu Sheets, tidak lewat HTTP | Hari ini `ANYONE_ANONYMOUS` + `clean_sheets` tanpa cek = siapa pun bisa hapus sheet |
| 3 | **Idempotency key di semua tulisan** (`msg.key.id` / client op id) | Tanpa ini, retry = stok terhitung dua kali (D3). Bukan hipotetis |
| 4 | **Excel bukan store** — journal NDJSON append-only sebagai sumber kebenaran, Excel diregenerasi | Menghapus seluruh kelas bug race (D1) dan write non-atomik (D2) sekaligus |
| 5 | **Bot proses terpisah dari web** — jangan berbagi event loop dengan `XLSX.readFile` | Hari ini satu parse Excel memblokir penerimaan pesan WA |
| 6 | **Tidak ada kredensial di source** — config fail-fast, bot menolak boot tanpa `.env` lengkap | `LOCAL_ACCOUNTS` + nomor hardcoded = backdoor aktif (S1, S2) |

### 7.3 Keputusan yang perlu persetujuan Anda

1. **Auto-login via nomor WhatsApp** — pertahankan atau hapus?
   - Pertahankan → nomor pindah ke sheet terpisah `UserPhone` yang **tidak pernah** disentuh `setupUsersSheet()`, dan 4 action GAS harus diimplementasikan
   - Hapus → pakai magic-link token; jauh lebih aman, tapi petugas harus login manual

2. **PPO module** — tetap di dalam bot yang sama, atau repo/service terpisah?
   - Modul B melayani pengguna berbeda (teknisi lapangan vs petugas gudang), data berbeda (Excel vs Sheets), otorisasi berbeda (tidak ada vs login)
   - **Sejarah sudah menjawab:** `ServerWAbotPPO` adalah repo terpisah sampai dilebur di commit `7495ddf`. Memisahkan kembali = mengembalikan batas yang pernah ada, bukan ide baru. Lihat §1

3. **Sumber kebenaran PPO** — journal NDJSON + Excel turunan (rekomendasi), atau tetap Excel sebagai store?
   - Journal: hilangkan race, bisa replay, bisa migrasi data lama
   - Excel: koordinator bisa langsung buka file — perlu tetap ada sebagai *output*, bukan *input*

4. **Skala target** — berapa user & berapa laporan/hari? Menentukan apakah Google Sheets masih layak atau perlu pindah ke SQLite/Postgres.

5. **Branch strategy** — ini lebih rumit dari sekadar "buat branch baru":
   - `main` = Streamlit milik `bimasakti192`, **history berbeda total** (50+ commit "Update app.py")
   - `alpha` = rewrite SepTGut, berisi semua kode yang kita scan
   - `beta` = `alpha` minus 3 commit terakhir
   - Pilih: branch baru dari `alpha`, reset `alpha`, atau pisahkan jadi dua repo (`opname` + `ppo`)?

---

## 8. STRUKTUR FOLDER TARGET

```
Opname/
├── apps/
│   ├── web/                        # Vue 3 + TS + Vite
│   │   ├── src/
│   │   │   ├── core/
│   │   │   │   ├── types.ts        # Item, OpnameOp, ApiEnvelope, Session
│   │   │   │   ├── config.ts       # env + validasi, fail fast
│   │   │   │   └── result.ts       # Ok/Err, tidak ada silent []
│   │   │   ├── data/
│   │   │   │   ├── http.ts         # AbortController, timeout, retry+jitter
│   │   │   │   ├── inventory.repo.ts
│   │   │   │   ├── adapters/toItem.ts   # SATU normalizer
│   │   │   │   ├── cache.ts        # localStorage versioned
│   │   │   │   └── outbox.ts       # IndexedDB write queue
│   │   │   ├── domain/
│   │   │   │   ├── search.ts       # buildSearchKey + worker
│   │   │   │   ├── opname.ts       # mirror semantik GAS
│   │   │   │   └── photos.ts       # compress/merge + revoke
│   │   │   ├── components/
│   │   │   │   ├── ui/             # Button Field Alert Modal Spinner Photo
│   │   │   │   ├── item/           # ItemCard ItemList ItemPhoto
│   │   │   │   ├── forms/          # AddItemForm EditItemForm CountForm
│   │   │   │   └── scanner/        # BarcodeScannerModal
│   │   │   ├── views/              # Login Search Add Count
│   │   │   └── styles/             # tokens.css base.css — nol inline style
│   │   └── tests/
│   │
│   └── bot/                        # Node + TS
│       ├── src/
│       │   ├── config.ts           # zod, tanpa default untuk secret
│       │   ├── transport/
│       │   │   ├── whatsapp/       # socket · auth · lid · inbound
│       │   │   └── http/           # express + helmet + jwt + public/
│       │   ├── core/
│       │   │   ├── router/         # CommandRouter + commands/*.ts
│       │   │   ├── session/        # store + sqlite
│       │   │   └── auth/           # principal · policy
│       │   ├── modules/
│       │   │   ├── stock/          # inventory.repo · opname.service · barcode
│       │   │   └── ppo/            # flow · master.repo · report · writer · sync
│       │   ├── infra/              # logger · http.client · db/migrations
│       │   └── views/              # fungsi murni: state → string
│       └── tests/
│
├── gas/                            # Apps Script, clasp
│   ├── appsscript.json
│   ├── .clasp.json
│   └── src/
│       ├── Config.js
│       ├── Router.js               # dispatcher + token guard
│       ├── SheetService.js         # baca/tulis + LockService
│       ├── DriveService.js         # upload foto
│       ├── UserService.js          # verify + user mgmt
│       ├── OpnameService.js        # absolut/delta/foto
│       ├── Automation.js           # onEdit
│       ├── Format.js               # fixFormat + setupLogSheet
│       ├── PrintCardService.js
│       └── templates/
│           ├── PrintStyles.html    # CSS bersama (mm vocabulary)
│           ├── PrintCard.html
│           └── PrintUserQR.html
│
├── data/                           # DATA KERJA — jangan di-gitignore
│   └── ppo/
│       ├── data-titik-lokasi.xlsx  # master 1.050 titik (READ ONLY)
│       ├── faq.xlsx                # 615 baris material
│       ├── journal/                # NDJSON append-only = source of truth
│       ├── foto-laporan/           # sha256.jpg, bukan Date.now()
│       └── laporan-progress.xlsx   # DERIVED, boleh dihapus kapan saja
│
├── docs/
│   ├── BLUEPRINT.md                # dokumen ini
│   ├── ARCHITECTURE.md
│   ├── API.md                      # kontrak GAS + bot
│   └── CHANGELOG.md
│
├── docker-compose.yml              # 3 service: web · bot · tunnel
├── package.json                    # pnpm workspaces
├── .env.example                    # TANPA nilai produksi
└── .gitignore
```

**Prinsip folder:**
- `views/` adalah fungsi murni `(data) => string` → seluruh format balasan WhatsApp bisa snapshot-test tanpa socket
- `core/session/store.ts` satu-satunya tempat yang boleh menulis state persisten
- `adapters/toItem.ts` satu-satunya tempat yang boleh menyentuh bentuk wire mentah
- `gas/src/templates/PrintStyles.html` satu sumber CSS print, dipakai kedua template

---

## 9. MODEL DATA TARGET

```ts
// apps/web/src/core/types.ts

export type Role = 'admin' | 'staff' | 'iit';

export interface Item {
  id: string;               // stable, tahan rename kode
  rowIndex: number;         // baris sheet 1-based (DATA_START_ROW = 6)
  no: number;
  lokasiRak: string;        // '-' bila kosong, tidak pernah null
  kodeMaterial: string;     // sintetis `ITEM-<no>` bila sheet berisi '-'
  kodeMaterialAsli: string; // nilai sel mentah
  namaBarang: string;
  masuk: number;
  keluar: number;
  qty: number;              // float — JANGAN truncate
  uom: string;
  deskripsi: string;
  foto: {
    fileId: string | null;
    sourceLink: string | null;
    imageUrl: string | null;
    allLinks: string[];
  };
}

export interface Session {
  token: string;
  expiresAt: number;        // epoch ms — client WAJIB patuhi
  user: { username: string; name: string; role: Role };
}

export type OpnameOp =
  | { kind: 'absolute'; qty: number }
  | { kind: 'delta'; delta: number }
  | { kind: 'photo'; foto1?: Blob; foto2?: Blob };

export interface OpnameResult {
  item: Item;
  tipe: 'MASUK' | 'KELUAR' | 'TETAP' | 'FOTO_UPDATE';
  changeAmount: number;
  clamped: boolean;
}

// SEMUA endpoint selalu membalas ini
export type ApiEnvelope<T> =
  | { success: true; data: T; meta: { source: 'live'|'csv'|'cache'; fetchedAt: string } }
  | { success: false; error: ApiErrorCode; message: string };

export type ApiErrorCode =
  | 'OFFLINE' | 'TIMEOUT' | 'AUTH_EXPIRED' | 'LOCK_BUSY'
  | 'DUPLICATE_CODE' | 'NOT_FOUND' | 'VALIDATION' | 'SERVER';
```

```ts
// apps/bot/src/modules/ppo/types.ts

// Progres HARUS tipeda — data lapangan hari ini berisi "30%", "10", "cek"
export type Progress =
  | { kind: 'percentage'; value: number }        // 0..100
  | { kind: 'volume'; value: number; uom: string }
  | { kind: 'ratio'; done: number; total: number }
  | { kind: 'freeText'; text: string };          // fallback, tetap disimpan

export interface ReportDraft {
  gedung: string;
  subPekerjaan: 'Mekanikal' | 'Elektrikal';
  titikLokasi: string;
  progress: Progress;
  status: 'Open' | 'Close';
  kendala: string;
  workDate: string;         // tanggal pekerjaan (nama jujur)
  startedAt: string;        // jam MULAI, bukan "jam selesai"
  photoRef: string | null;  // sha256 + ekstensi asli
}

export interface JournalEntry extends ReportDraft {
  id: string;               // ulid
  reporter: { phone: string; name: string; verified: boolean };
  inputAt: string;          // ISO, waktu submit sebenarnya
  idempotencyKey: string;   // msg.key.id — cegah baris ganda
}
```

**Excel `laporan-progress.xlsx` menjadi turunan**, dengan kolom yang diperbaiki:

| Lama | Baru | Alasan |
|---|---|---|
| `Jam Selesai` (isinya jam mulai) | `Jam Mulai` + `Jam Selesai` (dihitung saat submit) | Nama menipu, data membuktikan |
| `Progres` (text) | `Progres (%)` + `Progres (teks)` | Bisa di-`AVG()` tanpa memaksa petugas berubah kebiasaan |
| `Nomor Pengirim` (`…@lid`) | `Nomor Pengirim` + `Terverifikasi (Y/N)` | Jujur soal LID yang belum resolve |
| `Foto` | `Foto` (embed) + `Foto Ref` (sha256) | Embed gagal hari ini tanpa jejak; ref selalu ada |

---

## 10. URUTAN EKSEKUSI

| Fase | Isi | Exit criteria |
|---|---|---|
| **0. Putuskan** | Jawab 5 pertanyaan §7.3 | Semua keputusan tertulis di dokumen ini |
| **1. Fondasi** | Repo layout, `pnpm` workspaces, TS config, `.env.example` bersih (tanpa nilai produksi), logger JSON, CI yang benar | `pnpm build` hijau; CI tidak me-lint file yang tidak ada |
| **2. Kontrak** | Tulis `docs/API.md` dulu — semua action GAS + bot + bentuk error. Tentukan action mana yang diimplementasikan, mana yang dihapus | Tidak ada panggilan ke action yang tidak ada di dokumen |
| **3. GAS dalam** | Config · Router ber-token · SheetService (LockService, tulis kontigu) · OpnameService (3 mode + idempotency) · UserService · Automation · Format | `action:'opname'` menolak replay dengan idempotency key sama |
| **4. Web** | types → adapter → repo → outbox → store → views | Login, cari, tambah, edit, **hitung opname** jalan; offline queue replay tanpa duplikat |
| **5. Bot inti** | Config fail-fast · socket + backoff + single-instance guard · LID keras · router + commands · views murni | `!menu` bisa dipanggil di tengah wizard; tidak ada kredensial di source |
| **6. PPO** | journal NDJSON · flow graph · master cache · writer (queue + lockfile + atomic rename) · Excel derived · migrasi 33 baris lama | Dua laporan bersamaan → 2 baris, 0 hilang, file tidak pernah korup |
| **7. Print** | PrintStyles bersama · dua template server-render · spec fisik Tcard dipertahankan · logo 2 layer · QR opaque token (bukan password) | Scan 4 kartu dari 1 lembar berhasil; badge tidak terpotong lintas halaman |
| **8. Hardening** | Auth JWT di HTTP · CSP · rate limit · hapus simulator write · audit actor di setiap tulisan · service worker | `curl POST /api/reset-session` → 401; CSV audit tidak punya kolom ganda |
| **9. Deploy** | docker-compose 3 service · healthcheck · non-root · bundle tanpa auth/`.env` | `docker compose up` benar-benar menjalankan bot di `:3001` |

---

## 11. CATATAN PENUTUP

**Yang paling penting untuk dipahami sebelum menulis satu baris kode pun:**

Sistem lama punya **pengetahuan domain yang berharga** — spesifikasi fisik kartu Tcard, semantik opname tiga mode, struktur audit log, 1.050 titik kerja PPO, aturan fill-down Excel, 615 baris material pengadaan. Itu semua **aset nyata** hasil kerja lapangan bertahun-tahun.

Yang harus dibuang adalah **implementasinya**: empat bentuk data untuk satu item, empat backdoor kredensial, tiga lapisan logo di mana dua tidak reachable, satu modul PPO yang melaporkan sukses saat gagal, dan satu `docker-compose` yang tidak menjalankan setengah sistemnya.

Rewrite ini bukan tentang menulis ulang 5.800 baris. Ini tentang **memutuskan apa yang benar** — lalu menulis hanya itu.