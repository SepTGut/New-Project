# 04 — Spesifikasi Web & Mobile PWA Companion (`apps/web`)

> **Cakupan:** Arsitektur frontend Vue 3 + TypeScript + PWA offline-first, sistem desain *Warm Stone & Ivory*, modul Stock Opname (termasuk barcode scanner & Cetak Kartu 4/A4), modul WPL (baru/lanjut, kalkulator volume→%, foto Before/After, rekap), Dual-Engine FAQ (`/faq`), *Offline Outbox* IndexedDB, **Telegram Mini App SDK (`initData` auto-login)**, panel Admin WhatsApp/Telegram (termasuk penggantian token & Mini App URL live), dan proteksi XSS/CSV injection.  
> **Rujukan Visual:** Konsisten dengan modal sheet-native [`OpnameDialog.html`](../../Opname/src/OpnameDialog.html) dan [`WPL Styles.html`](../../WPL/apps-script/src/Styles.html).

---

## 1. Peran & Kelebihan Dibanding Membuka Google Sheets di HP

Mengisi langsung spreadsheet Google Sheets di layar smartphone lapangan berisiko salah tap baris, lambat memuat 1.050 titik `Master`, dan gagal total saat sinyal di basement/gedung baru hilang. `apps/web` mengatasi hal tersebut sebagai **Progressive Web App (PWA)** ringan:

1. **Bisa di-install ke Layar Utama HP Android/iOS** (*Add to Home Screen*) dan memuat antarmuka penuh secara **offline** via Service Worker (`vite-plugin-pwa`, menutup `BLUEPRINT.md` `U10`).
2. **Antarmuka Sentuh Lapangan (Mobile-First):** tombol aksi besar (`>= 44×44 px`), pemilih berjenjang yang nyaman dipakai satu tangan, dan pemindai kamera barcode/QR bawaan.
3. **Antrean Tulis Offline (IndexedDB Outbox):** transaksi opname maupun laporan WPL yang dikirim saat sinyal putus tidak hilang; UI menyimpannya di IndexedDB lokal dengan `txnId` ULID unik lalu memutar ulang otomatis saat online.
4. **Tetap Menyajikan Panel Admin Terpusat:** halaman pairing QR / Pairing Code WhatsApp Bot (`WAHA`), persetujuan 1-klik user Telegram (`/start`) & binding Telegram User ID, manajemen *binding* nomor operator WA, manajemen FAQ/impor pengadaan, serta pemantauan kesehatan kedua backend GAS.

---

## 2. Stack Teknologi Frontend

| Komponen | Pilihan | Alasan |
|---|---|---|
| **Framework & Bahasa** | Vue 3 (`<script setup lang="ts">`) + TypeScript strict | Konsisten dengan preferensi ekosistem workspace & memaksimalkan *type safety* dari `@app/shared`. |
| **State & Routing** | Pinia + Vue Router 4 | Terstruktur untuk pemisahan store auth, outbox, cache Opname, dan cache Master WPL. |
| **Build & PWA** | Vite + `vite-plugin-pwa` (Workbox `generateSW`) | *Precache* App Shell agar aplikasi tetap terbuka tanpa koneksi internet (`U10`). |
| **Offline Storage** | `idb` (wrapper IndexedDB) | Menyimpan antrean outbox + blob foto terkompresi dengan aman tanpa batas kecil `localStorage` 5MB. |
| **Camera Scanner** | `@zxing/browser` / `html5-qrcode` | Mendukung QR, Code 128, Code 39, EAN-13 langsung dari kamera belakang HP melalui HTTPS. |
| **ID Generator** | `ulid` | Menghasilkan `txnId` unik kronologis (`WEB_01JF...`) sebelum dikirim ke jaringan. |

---

## 3. Sistem Desain (*Warm Stone & Ivory* — High Sunlight Contrast)

Untuk menjaga kesinambungan visual antara [`Opname/`](../../Opname/README.md), [`WPL/`](../../WPL/apps-script/README.md), dan `app/`, semua komponen UI mengikuti palet warna terpusat di `src/styles/tokens.css` (tanpa inline style berulang):

| Token | Hex / Nilai | Pemakaian |
|---|---|---|
| `--bg-canvas` | `#F6F3EC` | Latar halaman hangat *Warm Stone*, nyaman dilihat di bawah sinar matahari. |
| `--bg-surface` | `#FFFFFF` | Kartu item, panel form, dan modal dialog. |
| `--brand-primary` | `#1B3A4B` | *Header banner*, tab aktif, dan tombol aksi utama. |
| `--brand-accent` | `#B45F06` | Penanda kotak pencarian *FIND* / sorotan penting. |
| `--text-primary` | `#000000` | Teks isi utama kontras tinggi (`#000000` di atas `#FFFFFF`/`#F6F3EC`). |
| `--text-muted` | `#4A4A45` | Label sekunder dan metadata waktu. |
| `--status-good` | `#166534` / bg `#DCFCE7` | Stok *Available* / pekerjaan *Selesai*. |
| `--status-low` | `#92400E` / bg `#FEF3C7` | Stok *Low* (< 10) / status `InProgress` / `Ditunda`. |
| `--status-bad` | `#991B1B` / bg `#FEE2E2` | Stok *Empty* / flag *Bad* / error validasi. |
| `--border-hairline` | `#D6D1C7` | Pemisah kartu dan tabel yang bersih. |

**Aturan Render Aman (Anti-XSS `S10`, `P8`):**
- Dilarang menggunakan `v-html` atau `innerHTML` pada seluruh data sheet/pengguna (`spesification`, `description`, `keterangan`, `pekerjaan`, `user`). Semua output menggunakan interpolasi teks Vue `{{ ... }}`.
- Setiap daftar `v-for` wajib memakai `:key` identitas unik stabil (`item.id`, `pt.id`, `job.idPekerjaan`, `entry.txnId`), **bukan indeks array** (`:key="idx"` dilarang keras karena membocorkan state form saat filter berubah — menutup `U7`).

---

## 4. Peta Layar & Fitur Utama

```text
/login                    ← Halaman Login (tanpa demo credential; auto-login jika dibuka dari Telegram Mini App)
/                         ← Dashboard Beranda (Status Opname + WPL + Bot + Outbox Badge)
├── /opname               ← Daftar & Pencarian Fuzzy Stock Opname + Scanner Kamera
│   ├── /opname/new       ← Form Registrasi Item Baru
│   ├── /opname/print     ← Cetak Kartu Material 4/A4 (Code128B SVG Offline)
│   └── /opname/log       ← Riwayat Log Terbaru
├── /wpl                  ← Daftar Pekerjaan Terbuka (_Pekerjaan) & Laporan Terbaru
│   ├── /wpl/lapor        ← Form Laporan Progres (Baru / Lanjutkan + Kalkulator Volume)
│   └── /wpl/rekap        ← Ringkasan Progres per Gedung / Workshop
├── /faq                  ← Dual-Engine FAQ (SOP + Pengadaan BOM/PR/PO)
├── /outbox               ← Antrean Sinkronisasi Offline (IndexedDB)
└── /admin                ← Panel Khusus Admin: Pairing WAHA, Binding WA & Telegram (/start 1-klik), Sync Master WPL, FAQ/CSV Import
```

### 4.1 Dashboard Terpadu (`/`)
- Kartu kesehatan real-time (`opname.health`, `wpl.health`, status socket `apps/bot`).
- Status antrean *Offline Outbox*: menampilkan jumlah item tertunda + tombol `"Kirim Sekarang"` saat online kembali.
- Pintasan satu ketuk (*Quick Actions*): **Scan Barcode Stok**, **Hitung Opname**, **Lapor Progres Baru**, dan **Lanjutkan Pekerjaan**.

### 4.2 Modul Stock Opname (`/opname`)
1. **Pencarian Fuzzy 3 Lapis Client + Server:**
   - Memilah URL foto dari teks pencarian agar query seperti `http` **tidak** mencocokkan semua item yang punya link foto Drive (`U6`).
   - Memperlihatkan status koneksi jelas: tombol *"Coba Lagi"* langsung memicu fetch ulang & menampilkan error spesifik jika server gagal (menutup *dead retry button* `U8`).
2. **Scanner Barcode Kamera (`BarcodeScannerModal.vue`):**
   - Membuka kamera belakang HP, mendeteksi QR/Barcode → otomatis mengisi kolom cari atau langsung membuka lembar **Hitung Opname** bila cocok 1 item (`00042`).
3. **Aksi Mutasi pada Item (`CountModal.vue`):**
   - Tiga tab mode selaras GAS `Opname.gs`: **Tambah (`+`)**, **Kurang (`-`)**, **Set Fisik (`=`)**, plus toggle **Tandai Rusak (`Bad Flag`)**.
   - Pratinjau perubahan sebelum submit (`Stok sekarang: 12 → Setelah: 17 Pcs`).
   - Unggah foto opsional: otomatis dikompresi di browser (`max 1200px`, JPEG `q0.75`, target `<= 500 KB`); memanggil `URL.revokeObjectURL(...)` di `onBeforeUnmount` dan saat foto diganti (menutup *memory leak* `U9`).
4. **Tambah Item Baru (`/opname/new`) & Ekspor CSV Aman:**
   - Ekspor CSV memakai adapter kanonik tunggal (tidak ada kolom duplikat `Kode Material` + `kodeMaterial` seperti sistem lama) serta melindungi sel berawalan `=`, `+`, `-`, `@`, `\t`, `\r` dengan apostrof `'` (menutup `S8`).

### 4.3 Modul WPL (`/wpl`)
1. **Mode Lapor Ganda (`Pekerjaan Baru` vs `Lanjutkan WI-xxxx`):**
   - Tab *Lanjutkan* langsung memuat pekerjaan aktif dari `_Pekerjaan` (`wpl.jobs.list`) dengan nilai `Gedung`, `Sub`, `Lokasi`, dan progres terakhir sudah terisi otomatis.
2. **Pemilih Berjenjang + Kalkulator Volume → Persen:**
   - Pilih `Gedung` → `Sub Pekerjaan` → `Titik Lokasi` (pencarian cepat mendukung 1.050+ titik).
   - Jika titik punya `Target` & `Satuan` (mis. `Target: 120 meter`), muncul panel pembantu: isi jumlah selesai `60`, sistem menghitung otomatis `50%` (`wpl.volume.calc` / formula identik) dan menawarkannya ke kolom `Progres`.
3. **Waktu Nyata & Foto Before/After Terverifikasi:**
   - `Tanggal & Jam Mulai` serta `Tanggal & Jam Selesai` divalidasi `tanggalSelesai >= tanggalMulai` sebelum submit.
   - Upload `Foto Mulai` & `Foto Selesai` dikompresi masing-masing `<= 500 KB`; setelah terkirim, UI menampilkan tautan Drive + hash verifikasi yang dikonfirmasi GAS.
4. **Rekap Gedung (`/wpl/rekap`):**
   - Tabel per gedung menampilkan `Total Titik Master`, `Titik Dilaporkan`, `Total Laporan`, `Rata-Rata Progres (%)`, dan `Latest Progres Avg (%)` dari `svcGetRekapGedung()`.

### 4.4 Offline Outbox (`idbOutbox.ts`)
- Setiap transaksi offline disimpan di IndexedDB dengan struktur:
  ```ts
  export interface OutboxEntry {
    txnId: string;           // ULID unik, tidak pernah berubah saat retry!
    module: 'opname' | 'wpl';
    action: 'opname.apply' | 'opname.add' | 'wpl.report.submit';
    payload: Record<string, unknown>;
    createdAt: string;       // ISO timestamp asli saat operator menekan Simpan
    status: 'pending' | 'syncing' | 'failed';
    attempts: number;
    lastError: string | null;
  }
  ```
- **Rekonsiliasi Duplikat Aman:** saat sinyal pulih dan browser mengirim ulang `txnId` yang sebelumnya terputus tepat setelah server GAS berhasil menulis, GAS membalas `DUPLICATE_TXN` / `DUPLICATE_SUBMIT`. Outbox mengenali kode tersebut sebagai **"Sudah tercatat di server"** lalu menghapus item dari antrean pending alih-alih melaporkannya sebagai error abadi.

### 4.5 Panel Admin (`/admin`) & Modal About
Hanya muncul untuk user dengan role `admin`:
1. **Koneksi WhatsApp Bot (`WAHA` via Proxy Aman):** menampilkan status sesi WAHA (`WORKING`, `SCAN_QR_CODE`, `STARTING`, `STOPPED`, atau pesan rapi saat `WA_ENABLED=false`), gambar QR *(diambil terautentikasi dari `apps/api` → WAHA API tanpa mengirim password atau memanggil domain pihak ketiga seperti `api.qrserver.com`!)*, formulir minta 8-digit Pairing Code, dan tombol `Restart / Logout Sesi WA` dengan dialog konfirmasi ganda. Dashboard bawaan WAHA di port `:3000` **tidak** dibuka langsung ke pengguna/internet.
2. **Manajemen Binding Nomor Operator WhatsApp:** daftar petugas (`phone_e164`, `operator_name`, `role`, checkbox `Opname` & `WPL`, toggle `Aktif`) + tombol tambah/ubah/nonaktifkan + daftar LID yang baru terdeteksi menunggu dikaitkan ke nomor operator.
3. **Telegram Bot, Token Live, Mini App URL & Binding Operator Telegram:**
   - Menampilkan status koneksi Telegram (`Aktif`/`Nonaktif`, mode `polling` | `webhook`, `@username`, sumber konfigurasi `Admin Web` vs `.env`, serta *masked token*).
   - Formulir konfigurasi live (`PUT /api/admin/telegram/config`): mengaktifkan/menonaktifkan Telegram, mengizinkan pesan grup, mengganti `TELEGRAM_BOT_TOKEN` dari `@BotFather` (diverifikasi langsung via `getMe`, disimpan terenkripsi AES-256-GCM di `bot_runtime_config`, lalu me-reload `apps/bot` via `/internal/telegram/reload` **tanpa restart kontainer**), mengatur **Mini App URL HTTPS** (otomatis diizinkan oleh CORS/CSRF + `setChatMenuButton`), serta tombol **Reset ke .env** (`DELETE /api/admin/telegram/config`).
   - Antrean **Pengguna Telegram Menunggu Persetujuan** yang baru mengirim `/start` atau membuka Mini App (dengan editor nama operator/role/izin dan tombol 1-klik **Setujui** atau **Abaikan**), formulir tambah manual `Telegram User ID` (angka 4–20 digit), serta tabel `telegram_bindings`.
4. **Telegram Mini App Auto-Login (`apps/web/src/telegramWebApp.ts` + `authStore.ts`):**
   - Memuat SDK resmi `https://telegram.org/js/telegram-web-app.js` di `index.html`, memanggil `WebApp.ready()` & `expand()`, lalu mengirim `window.Telegram.WebApp.initData` ke `POST /api/auth/telegram-webapp` bila sesi web belum login. Server memverifikasi tanda tangan HMAC-SHA256 (`"WebAppData"`) serta kesegaran `auth_date` (300 detik) dan mengecek keaktifan operator pada tabel `telegram_bindings`.
5. **Sinkronisasi Master WPL:** menampilkan tautan & waktu sync terakhir Master Eksternal (`wpl.master.config`) dan tombol `"Jalankan Sync Master Sekarang"` (`wpl.master.sync`).
6. **Kelola FAQ SOP & Impor Pengadaan Material:** tambah/edit/hapus entri SOP (`faq_sop_items`) dan unggah CSV pengadaan untuk memperbarui `procurement_items` (melayani `/faq` dan `!faq`/`/faq`).
7. **Modal About (`AboutModal.vue`):** menampilkan informasi aplikasi `app/`, versi `Opname GAS`, versi `WPL GAS`, serta atribusi PKL:
   `Setyo Guntur Samudro · SMK Negeri 1 Madiun · T.I.T.L (Teknik Instalasi Tenaga Listrik) · 2026`.
