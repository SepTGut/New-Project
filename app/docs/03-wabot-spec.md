# 03 — Spesifikasi Bot Multi-Channel (`waha` + Telegram Bot + `apps/bot`)

> **Cakupan:** Integrasi **WAHA (`devlikeapro/waha`, `2026.6.1+` unified free image, engine `GOWS`)** (opsional via `COMPOSE_PROFILES=waha`) dan **Telegram Bot (`@BotFather`)** (*polling* lokal atau HTTPS *webhook* + *inline keyboard*), abstraksi `BotTransport`, resolusi LID ↔ telepon, manajemen *binding* identitas operator (WA & Telegram), *non-trapping command router* (`!cmd` & `/cmd`), alur lengkap Stock Opname & WPL, pipeline foto barcode→OCR, dan pemetaan perbaikan seluruh bug sistem lama.  
> **Rujukan Utama:** [`../../BLUEPRINT.md`](../../BLUEPRINT.md) §2.3, §6.1–6.4, §6.6, dan [`02-gas-integration-contract.md`](02-gas-integration-contract.md).

---

## 1. Tujuan & Posisi di Arsitektur

Worker **`apps/bot`** melayani petugas gudang dan teknisi lapangan secara simultan melalui **WhatsApp** (`waha`, bila `WA_ENABLED=true`) dan/atau **Telegram Bot** (`@BotFather`, bila `TELEGRAM_ENABLED=true`):
- **Pemisahan Gateway vs Logika Bisnis:** Protokol pesan ditangani adapter transport masing-masing (`WahaTransport` via kontainer `waha` atau `TelegramTransport` via Bot API HTTPS), sementara **`apps/bot`** berbagi satu *engine* logika bisnis murni (`CommandRouter`, `wizardStore`, `barcodePipeline`, `views`).
- **Transport Agnostik (`BotTransport`):** Semua modul (`stock`, `wpl`, `faq`) berbicara lewat antarmuka `BotTransport` (dengan alias `WhatsAppTransport` untuk kompatibilitas balik). Minimal satu dari `WA_ENABLED` atau `TELEGRAM_ENABLED` wajib aktif.
- **Bot tidak menyimpan data bisnis secara permanen:** Mutasi stok langsung menuju Google Sheet `OpName` (`Opname/`), dan laporan progres menuju Google Sheet `WaBot` (`WPL/`) dengan `source: 'whatsapp' | 'telegram'`.

---

## 2. Gateway WAHA (`GOWS`) & Keamanan Operasional

Sejak **WAHA `2026.6.1`**, *WAHA Plus* telah dilebur ke image gratis terpadu **`devlikeapro/waha`** — sehingga dukungan penuh **media gambar, sesi jamak, webhook bertanda tangan HMAC, dan multi-engine** tersedia gratis tanpa kunci donasi.

| Aspek | Ketentuan Implementasi (`waha` + `apps/bot`) | Masalah Lama yang Ditutup |
|---|---|---|
| **Engine Pilihan (`GOWS`)** | Set `WHATSAPP_DEFAULT_ENGINE=GOWS` (engine berbasis Go tanpa Chromium/Puppeteer, RAM ~50–120 MB). Dapat diubah ke `NOWEB` atau `WEBJS` lewat `.env` bila dibutuhkan. | Ringan di mesin self-hosted Podman dan bebas dari freeze event-loop Node (`B2`). |
| **Jaringan Internal Podman** | Kontainer `waha` (`:3000`) dan `bot` (`:4100`) memiliki **`0` port publik** ke host/internet. Hanya `bot` dan `api` pada network internal Podman yang memanggil WAHA REST API. | Menutup akses bebas ke `/api/reset-session` & pairing tanpa login (`S4`, `S9`). |
| **Autentikasi REST & Webhook** | Setiap panggilan ke WAHA wajib membawa header `X-Api-Key: <WAHA_API_KEY>`. Setiap event masuk ke `/webhook/waha` di `apps/bot` diverifikasi tanda tangan **`X-Webhook-Hmac` (SHA-512 / HMAC)** dengan secret `WHATSAPP_HOOK_HMAC_KEY`. | Mencegah spoofing webhook maupun kontrol bot liar dari dalam/luar jaringan. |
| **Pairing via Web Admin Proxy** | Set `WAHA_DASHBOARD_ENABLED=false` di produksi. Permintaan QR (`GET /api/{session}/auth/qr`) atau 8-digit Pairing Code (`POST /api/{session}/auth/request-code`) hanya dilakukan `apps/api` setelah memeriksa JWT role `admin`. | Menjaga satu pintu kendali di Web Admin (`S4`, `S9`). |
| **Proteksi Sesi (`waha_sessions/`)** | Volume persisten WAHA dipasang di luar repositori kode sumber, masuk `.gitignore` dan `.containerignore`, serta ditolak oleh skrip bundle rilis. | Menutup kebocoran sesi WA aktif ke git/zip rilis (`S10`). |
| **IPv4-First & Ketahanan Jaringan** | `apps/bot` memanggil `dns.setDefaultResultOrder('ipv4first')` di baris paling awal `main.ts` untuk kestabilan networking container rootless Podman (`pasta`/`slirp4netns`). | Mencegah *stall* koneksi jaringan Linux/WSL2 (`BLUEPRINT.md` §6.6 #10). |
| **Filter Chat Bawaan WAHA** | Abaikan pesan `fromMe === true`, broadcast `status@broadcast`, dan pesan grup (`@g.us`) kecuali allowlist grup diaktifkan eksplisit (`WA_ALLOW_GROUPS=false`). | Mencegah feedback loop bot membalas pesannya sendiri. |

### 2.1 Kontrak Antarmuka `BotTransport` & `TelegramTransport`

```ts
// apps/bot/src/transport/interface.ts
export interface InlineButton {
  text: string;
  data?: string | undefined;
  webAppUrl?: string | undefined;
}

export interface SendTextOptions {
  buttons?: InlineButton[][] | undefined;
}

export interface BotTransport {
  sendText(chatId: string, text: string, options?: SendTextOptions): Promise<void>;
  sendImage(chatId: string, buffer: Buffer, mime: string, caption?: string): Promise<void>;
  downloadMedia(envelope: InboundEnvelope): Promise<{ buffer: Buffer; mime: string }>;
  resolvePhoneFromLid(lid: string): Promise<string | null>;
  answerCallback?(callbackQueryId: string, text?: string): Promise<void>;
}

export type WhatsAppTransport = BotTransport;
```
- **`WahaTransport` (WhatsApp, `WA_ENABLED=true`):**
  - Inbound: Fastify endpoint `POST /webhook/waha` menerima event `message` (hanya memproses `payload.from` bukan `fromMe`), memvalidasi `X-Webhook-Hmac`, lalu memetakan payload WAHA ke `InboundEnvelope` (`txnId` berawalan `WA_`).
  - Outbound: memanggil `POST http://waha:3000/api/sendText` dan `POST http://waha:3000/api/sendImage` dengan header `X-Api-Key`.
  - Media: jika `payload.hasMedia === true`, mengambil `payload.media.url` melalui HTTP internal WAHA (`X-Api-Key`) ke buffer memori (maks 10 MB sebelum dikompresi `sharp`).
- **`TelegramTransport` (Telegram Bot API, `TELEGRAM_ENABLED=true`):**
  - **Dua Mode Operasi (`TELEGRAM_MODE`):**
    1. **`polling` (Default / Lokal Windows tanpa domain):** `TelegramPoller` memanggil `deleteWebhook` sekali saat start agar tidak bentrok, lalu melakukan *long polling* `getUpdates` outbound (aman tanpa domain & tanpa port masuk).
    2. **`webhook` (Produksi HTTPS):** `main.ts` memanggil `setWebhook(TELEGRAM_WEBHOOK_URL, TELEGRAM_WEBHOOK_SECRET)` dan mendaftarkan endpoint `POST /webhook/telegram` (diteruskan oleh `nginx.conf`). Setiap request memverifikasi header `X-Telegram-Bot-Api-Secret-Token` dengan perbandingan *constant-time* SHA-256 (`verifyTelegramSecretToken`) dan disensor di log Pino.
  - **Parsing, Sub-Menu Bertingkat, Admin Control Center & Mini App (`transport/telegram/parser.ts`, `runtimeManager.ts`, `views/keyboards.ts`):**
    - Mendukung pesan teks, foto (`pickBestPhoto()` batas 8 MB -> `getFile` download), serta `callback_query` tombol *inline keyboard* (`answerCallback` menjawab toast dan memicu perintah).
    - **Hot-Reload Token & Mini App Live (`TelegramRuntimeManager`):** Bot worker menarik konfigurasi terenkripsi dari `GET /internal/bot/telegram/config` saat startup dan setiap dipanggil `POST /internal/telegram/reload` (dari Web `/admin`), mengganti token bot tanpa restart kontainer dan menyetel tombol menu chat (`setChatMenuButton` → **Buka App** atau `commands`).
    - **Sub-Menu Interaktif:**
      - Stock Opname (`menu:stock`): `stock:low` (stok menipis 1-ketuk ke `/opname <id>`), `stock:bad`, `stock:logs`/`/logs`, `stock:scan`.
      - WPL (`menu:wpl`): `wpl:rekap_pick` (per gedung), `wpl:jobs_all`, `wpl:recent`.
      - FAQ & Pengadaan (`menu:faq`): shortcut SOP + `faq:proc`.
    - **Admin Control Center (`/admin` / `menu:admin`, khusus `role=admin`):** Ringkasan eksekutif (`admin:summary`), health & masked token (`admin:health`), antrean pending Telegram 1-ketuk (`admin:pending`: setujui Teknisi/Gudang/Admin atau tolak), kelola operator Telegram/WA (`admin:tg_users`, `admin:wa_users`), dan 15 audit log terbaru (`admin:audit`) — divalidasi ulang di backend `/internal/bot/admin/*` + proteksi *anti self-lockout*.
    - **Telegram Mini Apps (`/app`, opsional):** Bila **Mini App URL HTTPS** diisi di `/admin`, tombol deep-link `web_app` otomatis muncul di menu utama, sub-menu, panel admin, dan tombol **Buka App** (`/`, `/opname`, `/opname/print`, `/wpl/lapor`, `/wpl/rekap`, `/faq`, `/admin`).
    - Memfilter chat grup kecuali `TELEGRAM_ALLOW_GROUPS=true`, otomatis menghapus akhiran `@BotUsername`, dan `buildBotTxnId('telegram', messageId)` menghasilkan `txnId` idempoten berawalan `TG_`.

---

## 3. Identitas, Resolusi LID & Otorisasi Ganda

### 3.1 Pemisahan Transport (`rawFrom`) vs Identitas (`phoneE164`)
Baik protokol WhatsApp Web (`GOWS`/`NOWEB`) maupun WhatsApp modern kerap mengirim pengenal `@lid` (*Linked Identity Device*) alih-alih `@c.us` / `@s.whatsapp.net`. Jika salah ditangani, balasan bot nyasar atau pengecekan nomor operator gagal.

Setiap event WAHA dinormalisasi ke `InboundEnvelope`:

```ts
export interface InboundEnvelope {
  messageId: string;            // payload.id -> basis txnId (`WA_${messageId}`)
  rawFrom: string;              // pengirim asli untuk membalas ("11459258007709@lid" atau "62812...@c.us")
  fromLid: string | null;       // terisi bila rawFrom berakhiran @lid
  resolvedPhone: string | null; // nomor E.164 tanpa '+' ("6281234567890") atau null
  pushName: string;             // display name WA (hanya petunjuk, BUKAN otorisasi!)
  timestampSec: number;
  text: string;
  hasMedia: boolean;
  mediaUrl?: string;
  mediaMime?: string;
}
```

**Aturan Baku:**
- **Selalu balas ke `rawFrom`** (kolom `chatId` di `/api/sendText` WAHA), jangan pernah merangkai ulang `@c.us` dari `resolvedPhone`.
- **Resolusi LID (`waha/lidResolver.ts`)**:
  1. Jika `rawFrom` berakhiran `@c.us` atau `@s.whatsapp.net` → ekstrak digit E.164.
  2. Jika berakhiran `@lid`: cek cache SQLite `lid_mappings` di `apps/api`; bila belum ada, panggil API resmi WAHA **`GET /api/{session}/lids/{lid}`** (atau `payload._data` bila membawa nomor) dan simpan hasilnya ke `lid_mappings`.
  3. Jika tetap belum ter-resolve → tolak akses tulis dengan sopan dan catat di audit log untuk di-bind Admin (**zero hardcoded LID/nomor admin di kode**, menutup `S2`, `S3`).

### 3.2 Tabel Otorisasi `phone_bindings` & `telegram_bindings` (Menggantikan `setupUsersSheet()`)
Untuk setiap pesan yang meminta aksi Opname atau WPL, bot menanyakan identitas ke `apps/api` (`POST /internal/bot/identity/resolve` dengan `channel: 'whatsapp' | 'telegram'`):

- **WhatsApp (`phone_bindings`):** `phone_e164` (`628...`), `operator_name`, `role`, `allow_opname`, `allow_wpl`, `active`.
- **Telegram (`telegram_bindings` + `telegram_pending_users`):**
  - Jika user Telegram belum terdaftar dan mengirim `/start` atau pesan pertama, `apps/api` otomatis mencatat `telegram_user_id`, `chat_id`, `username`, dan `display_name` ke tabel `telegram_pending_users`.
  - Admin cukup membuka Web Admin (`/admin`) -> **Telegram Bot & Binding Operator Telegram** lalu klik **Setujui** 1-klik (atau memasukkan `telegramUserId` manual).

| Kolom Binding (`phone_bindings` / `telegram_bindings`) | Arti & Penggunaan |
|---|---|
| `phone_e164` / `telegram_user_id` | Pengenal akun WA (`6281234567890`) atau ID numerik Telegram (4–20 digit). |
| `operator_name` | Nama resmi operator (misal `"Ahmad Fauzi"`); dikirim sebagai `by` (Opname) dan `user` (WPL). |
| `role` | `admin \| gudang \| teknisi \| viewer`. |
| `allow_opname` | `boolean` — izin menjalankan `!opname`/`/opname`, `!cari`/`/cari`, `!tambah`/`/tambah`, foto barcode. |
| `allow_wpl` | `boolean` — izin menjalankan `!lapor`/`/lapor`, `!lanjut`/`/lanjut`, `!rekap`/`/rekap`. |
| `active` | `boolean` — mudah dinonaktifkan admin bila petugas selesai tugas tanpa menghapus jejak laporan lama. |

**Prinsip Keras (`S5`):**
- Jika pengirim tidak terdaftar atau `active === false`: bot membalas sopan bahwa akun belum diotorisasi (menampilkan nomor/`@lid` WA atau Telegram User ID agar Admin mudah menyetujui di `/admin`).
- **Baik Opname maupun WPL sama-sama membutuhkan otorisasi** (menutup kesenjangan sistem lama di mana jalur laporan lapangan bisa ditembak siapa saja).

---

## 4. Non-Trapping Command Router & State Machine

Salah satu bug paling menyebalkan di sistem lama (`BLUEPRINT.md` `U1`) adalah operator **terperangkap** di tengah wizard WPL/PPO: saat mengetik `!menu`, `!status`, atau `!opname`, wizard menelannya sebagai jawaban langkah aktif (misalnya menganggap `!menu` adalah input persentase atau nama kendala).

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> OPNAME_SEARCH : "!cari / !opname / foto"
    IDLE --> OPNAME_ADD_WIZARD : "!tambah"
    IDLE --> WPL_NEW_WIZARD : "!lapor"
    IDLE --> WPL_CONT_WIZARD : "!lanjut"

    OPNAME_SEARCH --> IDLE : "selesai / timeout 15m"
    OPNAME_ADD_WIZARD --> IDLE : "selesai / timeout 15m"
    WPL_NEW_WIZARD --> IDLE : "selesai / timeout 15m"
    WPL_CONT_WIZARD --> IDLE : "selesai / timeout 15m"

    state "Global Escape Interceptor" as ESC
    OPNAME_SEARCH --> IDLE : "!batal / !menu / !status"
    OPNAME_ADD_WIZARD --> IDLE : "!batal / !menu / !status"
    WPL_NEW_WIZARD --> IDLE : "!batal / !menu / !status"
    WPL_CONT_WIZARD --> IDLE : "!batal / !menu / !status"
```

### Aturan Evaluasi Router (`commandRouter.ts`)
`splitCommand()` menormalisasi perintah WhatsApp (`!...`) maupun perintah slash Telegram (`/...`, termasuk `/menu@Bot`) ke format kanonik yang sama, dan mengevaluasinya sesuai urutan prioritas ketat berikut:
1. **Perintah Global Darurat (Selalu Menang di Langkah Mana Pun):**
   - `!menu` / `/menu` / `!start` / `/start` / `menu` → batalkan draft wizard aktif (jika ada), tampilkan menu utama sesuai hak modul & peran (`admin` melihat baris Panel Admin) + inline keyboard di Telegram.
   - `!app` / `/app` → tampilkan peluncur Mini App `web_app` (bila URL HTTPS terkonfigurasi) atau petunjuk pengisian di `/admin`.
   - `!batal` / `/batal` / `batal` / `!cancel` → hentikan wizard aktif dan kembali ke `IDLE`.
   - `!help` / `/help` → tampilkan panduan singkat perintah.
   - `!status` / `/status` → tampilkan identitas akun terikat (`operator_name`, `role`), status koneksi GAS Opname & WPL, serta informasi sesi aktif bila ada.
2. **Lookup Non-Destruktif (`!faq` / `/faq`):**
   - Menjawab pencarian SOP & Pengadaan tanpa menghapus draft wizard yang sedang berjalan.
3. **Sub-Menu Interaktif & Admin Control Center (`menu:*`, `stock:*`, `wpl:*`, `faq:*`, `/logs`, `/admin`, `admin:*`, `adm:*`):**
   - Keluar bersih dari wizard aktif lalu menampilkan hub Opname/WPL/FAQ atau operasi Admin ber-RBAC (`/internal/bot/admin/*`).
4. **Perintah Pindah Modul Eksplisit (`!opname`/`/opname`, `!cari`/`/cari`, `!tambah`/`/tambah`, `!lapor`/`/lapor`, `!lanjut`/`/lanjut`, `!rekap`/`/rekap`):**
   - Jika sedang berada di wizard lain, tutup draft lama dan beritahu ringkas (`"Sesi sebelumnya dibatalkan. Membuka modul baru..."`), lalu masuk ke perintah yang diminta.
5. **Handler Langkah Wizard Aktif:**
   - Hanya dijalankan jika pengguna sedang dalam sesi `session !== null` dan pesan bukan perintah global.
   - Setiap sesi menyimpan `updatedAt`, `expiresAt` (`+15 menit`), dan `step` di store persisten SQLite sehingga jika kontainer bot restart, posisi wizard tidak hilang begitu saja (`D2`), sementara jika sudah lewat 15 menit akan direset otomatis ke `IDLE`.
6. **Input Bebas di `IDLE`:**
   - Foto tanpa caption di `IDLE` → otomatis masuk **Pipeline Scan Barcode / OCR Opname** *(atau bertanya singkat jika user hanya punya akses WPL)*.
   - Teks angka/kode di `IDLE` → tidak memicu aksi merusak; diarahkan ke `!cari <teks>` (jika punya akses Opname) atau menayangkan menu singkat.

---

## 5. Alur Percakapan Modul Stock Opname

### 5.1 Perintah & Shortcut yang Didukung

| Perintah | Akses | Deskripsi |
|---|---|---|
| `!cari <kata kunci / id / angka>` | `allow_opname` | Mencari lewat `opname.search` (`Search.gs` 3 lapis, termasuk kode numerik murni — menutup `U5`). Mengembalikan maksimal 10 hasil bernomor (`1`–`10`). |
| `!opname` | `allow_opname` | Memulai mode opname interaktif: cari item → pilih nomor → ketik `+N`, `-N`, `=N` (koreksi fisik), atau `rusak`/`baik` → opsional foto → konfirmasi. |
| `!opname <id/query> <+N\|-N\|N>` | `allow_opname` | Jalur cepat satu baris (contoh: `!opname 00042 +5` atau `!opname 00042 =12`). Jika query cocok 1 item, tampilkan ringkasan item & minta ketik **`YA`** (atau langsung kirim dengan foto sebagai konfirmasi) untuk menghindari salah target. |
| `!tambah` | `allow_opname` (`gudang`/`admin`) | Wizard langkah-demi-langkah: `1. Lokasi (Rak)` → `2. Spesifikasi / Nama Barang` → `3. Kode Material (- jika kosong)` → `4. Qty Awal (angka >= 0 tervalidasi, menutup U11)` → `5. Satuan/UoM (default Pcs)` → `6. Catatan/Foto opsional` → Konfirmasi `YA`. |
| **Kirim Foto Barang / Rak** | `allow_opname` | Menjalankan pipeline **Sharp → ZXing Barcode → Tesseract OCR**, mencocokkan hasil decode ke `opname.search`, dan menampilkan kartu item bernomor untuk langsung di-opname. |

### 5.2 Pipeline Foto Barcode → OCR (`modules/stock/barcodePipeline.ts`)
Mempertahankan arsitektur terbaik sistem lama (`BLUEPRINT.md` §6.6 #5) dengan implementasi rapi:
1. Unduh buffer gambar melalui `transport.downloadMedia(envelope)` (WAHA media endpoint dengan `X-Api-Key`).
2. Normalisasi orientasi & ukuran memakai `sharp`:
   ```ts
   const normalized = await sharp(rawBuffer)
     .rotate()
     .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
     .grayscale()
     .jpeg({ quality: 80 })
     .toBuffer();
   ```
   *(Ukuran kecil ~150–350 KB juga langsung siap dipakai bila operator melanjutkan dengan simpan foto bukti ke GAS).*
3. **Jalur Cepat (< 50 ms):** Decode via `@zxing/library` (QR, Code128, Code39, EAN-13). Bila terdecode kode `00042` atau kode material, langsung panggil `opname.search`.
4. **Jalur Fallback (~1–3 detik):** Bila ZXing gagal (foto miring/kabur/tanpa barcode, hanya tulisan label rak/stiker), jalankan worker `tesseract.js` (`ind+eng`), ekstrak token alfanumerik potensial (mis. `MCB`, `6204`, `Wago`, ID 5 digit), lalu tampilkan kandidat hasil pencarian `opname.search` agar operator cukup membalas angka `1`, `2`, dst.

### 5.3 Contoh Transkrip Chat `!opname`
```text
Petugas: !opname MCB ABB
Bot    : 🔎 Ditemukan 2 barang untuk "MCB ABB":
         1. [00042] MCB ABB S201 MT C6
            Rak: R-A2 · Stok: 12 Pcs (Tersedia)
         2. [00058] MCB ABB S201 MT C10
            Rak: R-A2 · Stok: 4 Pcs (Menipis)

         Balas angka (1-2) atau !batal.

Petugas: 1
Bot    : 📦 [00042] MCB ABB S201 MT C6
         Rak: R-A2 · Stok saat ini: 12 Pcs

         Ketik perubahan stok:
         • "+5" untuk tambah 5 masuk
         • "-2" untuk kurang 2 keluar
         • "10" untuk set stok fisik menjadi 10
         • "rusak" / "normal" untuk ubah status
         (Bisa disertai keterangan setelah koma, mis. "+5, Kiriman vendor")

Petugas: +5, Restock panel GSG
Bot    : 📝 Konfirmasi Mutasi Stok:
         Item     : [00042] MCB ABB S201 MT C6
         Aksi     : Tambah (+5)
         Stok Skr : 12 Pcs → Perkiraan 17 Pcs
         Catatan  : Restock panel GSG
         Petugas  : Budi Santoso

         Kirim foto bukti (opsional) atau balas *YA* untuk simpan, *!batal* untuk batal.

Petugas: YA
Bot    : ✅ Tersimpan ke OpName Sheet!
         Item   : [00042] MCB ABB S201 MT C6
         Sebelum: 12 Pcs → Sesudah: 17 Pcs (+5)
         Status : Tersedia
         Txn ID : WA_3EB09A2F...
```

---

## 6. Alur Percakapan Modul WPL (`!lapor`, `!lanjut`, `!rekap`)

### 6.1 Perintah Modul WPL

| Perintah | Akses | Deskripsi |
|---|---|---|
| `!lapor` | `allow_wpl` | Wizard pelaporan pekerjaan baru (`idPekerjaan: ""`) — mencatat `startedAt` nyata saat mulai kerja atau membiarkan teknisi mengisi/mengonfirmasi jam mulai. |
| `!lanjut` | `allow_wpl` | Mengambil daftar pekerjaan terbuka dari `wpl.jobs.list({ onlyOpen: true })` (`_Pekerjaan` `WI-xxxx`) sehingga bug "Daftar Lanjutan Kosong" (`B` lama) tidak pernah terjadi. |
| `!rekap [gedung]` | `allow_wpl` | Memanggil `wpl.rekap` dan mengirim ringkasan rata-rata progres per gedung & total titik yang sudah dilaporkan. |

### 6.2 Langkah Wizard `!lapor` (Navigasi Bernomor untuk Sarung Tangan)
Seluruh daftar pilihan diberi nomor agar teknisi cukup mengetik angka (`U11` §6.6 #11 `BLUEPRINT.md`):
1. **Step 1 — Pilih Gedung / Workshop:** daftar bernomor dari `bootstrap.gedung` (pencarian teks juga diterima, mis. ketik `pompa` untuk menyaring `Rumah Pompa`). Catat `startedAt` sebagai default jam mulai, dapat diubah.
2. **Step 2 — Pilih Sub Pekerjaan:** mis. `1. Mekanikal`, `2. Elektrikal`, atau sub custom dari Master.
3. **Step 3 — Pilih Titik Lokasi:** daftar bernomor hasil `wpl.master.list(gedung, sub)` lengkap dengan info `Target` & `Satuan` jika tersedia (mis. `1. Panel MDP (Target: 4 unit)`).
4. **Step 4 — Uraian Pekerjaan:** default mengikuti nama titik (`Enter`/`lanjut` memakai default) atau ketik teks spesifik pekerjaan hari itu.
5. **Step 5 — Input Progres (Ketat Numerik 0–100):**
   - Ketik angka persen langsung (`60` atau `60%`), **ATAU**
   - Ketik volume selesai bila titik memiliki `Target` (mis. ketik `3` untuk titik `Target 4` → bot memanggil `wpl.volume.calc` → otomatis menjadi `75% (3/4)`!).
   - Free-text non-numerik tidak boleh mengotori kolom `Progres` sheet `Laporan`: keterangan teks dipindah ke kolom `Keterangan` sambil meminta angka `0–100` (`Progres` selalu numerik di WPL `v1.0.0`).
6. **Step 6 — Status Harian & Status Pekerjaan:**
   - Ringkas cepat dengan pilihan bernomor:
     `1. Open / InProgress` · `2. Closed / InProgress` · `3. Closed / Selesai (100%)` · `4. Closed / Ditunda`
7. **Step 7 — Kendala / Keterangan:** ketik catatan lapangan atau `-` bila aman.
8. **Step 8 — Foto Mulai & Foto Selesai (Kompresi Sharp → Data URL):**
   - Kirim 1–2 foto berturut-turut, atau ketik `lewati` / `selesai`.
   - Setiap foto dikompresi `sharp` ke JPEG `<= 500 KB` sehingga **pasti** lolos batas `PHOTO_MAX_BYTES` WPL dan tersimpan dengan hash SHA-256 di Google Drive (`WPL-Foto-Laporan`), **menutup bug klaim palsu foto tersimpan (`B5`)**.
9. **Step 9 — Ringkasan & Konfirmasi `YA`:**
   - Jam selesai dihitung **pada momen submit nyata (`new Date()`)**, bukan jam saat memilih gedung (`D7`).
   - Dikirim dengan `txnId = "WA_" + envelope.messageId` dan `source = "whatsapp"`.
   - Hanya mengatakan *"Laporan tersimpan!"* setelah menerima `ok === true` dari GAS (`B6`), lengkap dengan `IdLaporan`, `IdPekerjaan` (`WI-xxxx`), dan status foto Drive.

---

## 7. Pure View Layer & Pengujian Tanpa WhatsApp Live

Seluruh formatting teks balasan dipisahkan ke fungsi murni di `src/views/`:
- `views/menuView.ts`: menu utama & bantuan dinamis sesuai izin `allow_opname` / `allow_wpl`.
- `views/opnameView.ts`: render hasil pencarian, pratinjau konfirmasi, hasil mutasi, dan kartu detail.
- `views/wplView.ts`: render daftar bernomor gedung/sub/titik, pekerjaan terbuka `WI-xxxx`, konfirmasi submit, dan rekap gedung.
- `views/faqView.ts`: render hasil Dual-Engine FAQ (`SOP` & `Pengadaan BOM/PR/PO`).
- `views/keyboards.ts`: pembentuk tombol `InlineButton[][]` untuk interaksi satu ketuk pada Telegram.

Karena fungsi view adalah `(data) => string`, pengujian Vitest dapat memverifikasi:
1. Snapshot seluruh format pesan balasan tanpa menyentuh jaringan atau akun bot live.
2. *Webhook Simulator / Harness Tests* (`tests/simulator.test.ts` & `tests/telegram-transport.test.ts`): mengirim payload event webhook WAHA dan Telegram tiruan dengan signature `X-Webhook-Hmac` / `X-Telegram-Bot-Api-Secret-Token` valid (termasuk kasus `@lid`, `callback_query`, routing simultan WA + Telegram, retry `id` pesan sama, serta ketik `!menu`/`/menu` di tengah wizard) ke router + mock API server.

---

## 8. Matriks Traceability Bug `BLUEPRINT.md` → Solusi di `waha` + `apps/bot`

| ID Lama | Masalah Sistem Lama | Perbaikan Struktural di `waha` + `apps/bot` |
|---|---|---|
| **B1–B2** | Bot hilang dari `docker-compose` & path Excel putus | Kontainer `waha` (`GOWS`) + `bot` terdaftar resmi di `infra/compose.yaml` (Podman); data WPL via GAS API (zero file Excel lokal). |
| **B3–B4** | 4 action phone tidak ada di GAS & terhapus tiap sync | Daftar nomor operator disimpan permanen di `phone_bindings` SQLite `apps/api`. |
| **B5** | Foto laporan tidak tersemat meski bot bilang sukses | Foto diunduh dari WAHA media API, dikompresi `sharp`, lalu diunggah ke Drive via `svcSubmitReport` + verifikasi SHA-256 read-back. |
| **B6** | Gagal simpan laporan dilaporkan sukses ke user | Balasan sukses **hanya** muncul jika `ApiEnvelope.ok === true` dari GAS. |
| **S2–S3** | Nomor & LID admin hardcoded | Nol hardcoded JID/phone; resolusi LID lewat API WAHA + DB `phone_bindings`. |
| **S4, S9** | Endpoint reset/pairing/simulasi terbuka publik | `waha` (`:3000`) dan `bot` (`:4100`) punya **0 port publik**; pairing hanya lewat Web Admin ber-JWT + WAHA webhook diverifikasi `X-Webhook-Hmac`. |
| **S5** | Jalur `!lapor` tanpa login | Semua perintah Opname & WPL mewajibkan `phone_bindings.active === true` dan izin modul masing-masing. |
| **D1–D2** | Excel race condition & crash kehilangan draft | Semua write lewat GAS `LockService`; draft wizard disimpan persisten dengan TTL. |
| **D3** | Timeout retry menghitung stok 2× | Setiap aksi membawa `txnId = WA_${envelope.messageId}` (idempoten). |
| **D7** | "Jam selesai" berisi jam mulai | `tanggalMulai` & `tanggalSelesai` dicatat jujur sesuai waktu kerja / submit nyata. |
| **U1–U5** | Terjebak di wizard, double session, silent error, kode angka gagal | Escape global `!menu`/`!batal` selalu menang; 1 sesi wizard per `rawFrom`; pencarian angka & error selalu dibalas jelas. |
| **U11–U12** | Delimiter `\|` rapuh di `!tambah`; `!faq` baca XLSX sinkron | `!tambah` pakai wizard tervalidasi ketat; bot bebas dari I/O XLSX sinkron. |
