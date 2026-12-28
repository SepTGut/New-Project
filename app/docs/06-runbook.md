# Runbook Operasional Produksi — `app/` (`wabot` + PWA Companion)

Dokumen ini merangkum langkah deploy, seeding akun, pairing WhatsApp / aktivasi Telegram, impor data FAQ, backup/restore SQLite, rotasi rahasia, dan troubleshooting insiden pada stack **Docker / Rootless Podman** (`waha` opsional via profile `waha`, `api`, `bot`, `web`, `cloudflared`).

> **Setup Windows tanpa domain/Cloudflare?** Ikuti [`../set-up.md`](../set-up.md) atau [`07-windows-beginner-setup.md`](07-windows-beginner-setup.md). Untuk **Docker Compose**, ganti `podman compose` di bawah dengan `docker compose` dan selalu sertakan `--env-file infra/.env`.

---

## 1. Prasyarat Host

### A. Host Linux Produksi (Disarankan: Ubuntu/Debian/Fedora/RHEL/NAT VPS)
1. **Podman Rootless + Compose + SQLite3 CLI:**
   ```bash
   sudo apt-get update && sudo apt-get install -y podman podman-compose sqlite3 ufw
   ```
2. **Persistensi Rootless (`linger`):**
   Wajib dijalankan agar kontainer & unit Quadlet tetap hidup saat sesi SSH ditutup:
   ```bash
   sudo loginctl enable-linger "$USER"
   ```
3. **Firewall (`ufw`):**
   Tutup seluruh port masuk publik (kecuali SSH bila masih diperlukan) karena seluruh trafik web masuk keluar-arah via `cloudflared`:
   ```bash
   sudo ufw default deny incoming
   sudo ufw allow ssh
   sudo ufw enable
   ```
4. **Swap 2 GB (Khusus VPS RAM 1–2 GB):**
   Jika memakai OCR `tesseract.js` atau image processing berulang di VPS RAM kecil, buat file swap 2 GB agar OOM killer tidak mematikan kontainer.
5. **SELinux (Fedora/RHEL):**
   Komposisi baku memakai named volumes (`app_data`, `waha_sessions`). Bila Anda menggantinya dengan bind-mount direktori host, tambahkan akhiran `:Z` pada deklarasi volume.

### B. Host Windows Pengembangan (Podman Desktop + WSL2)
- Jalankan `podman machine init` lalu `podman machine start` dari PowerShell sebelum memanggil `podman compose -f infra/compose.yaml ...`.

---

## 2. Konfigurasi Awal `.env` & Secret

Jangan pernah menyunting nilai rahasia ke dalam `.env.example` atau Git. Buat `.env` khusus host:

```bash
cp infra/.env.example infra/.env
chmod 600 infra/.env
```

Bangkitkan masing-masing token **64 karakter hex** (`openssl rand -hex 32`) untuk:
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `INTERNAL_BOT_SECRET`
- `WAHA_API_KEY` & `WHATSAPP_HOOK_HMAC_KEY` *(wajib bila `WA_ENABLED=true`)*
- `TELEGRAM_WEBHOOK_SECRET` *(wajib bila `TELEGRAM_ENABLED=true` dan `TELEGRAM_MODE=webhook`)*

Atur pilihan channel bot di `.env`:
- **WhatsApp saja:** `COMPOSE_PROFILES=waha`, `WA_ENABLED=true`, `TELEGRAM_ENABLED=false`
- **Telegram saja:** `COMPOSE_PROFILES=` *(kosong — kontainer `waha` tidak dinyalakan)*, `WA_ENABLED=false`, `TELEGRAM_ENABLED=true`, `TELEGRAM_BOT_TOKEN=<dari @BotFather>`, `TELEGRAM_MODE=polling` *(atau `webhook` + `TELEGRAM_WEBHOOK_URL=https://<domain>/webhook/telegram`)*
- **WhatsApp + Telegram simultan:** `COMPOSE_PROFILES=waha`, `WA_ENABLED=true`, `TELEGRAM_ENABLED=true`, plus variabel Telegram di atas.

Isi juga integrasi eksternal:
- `OPNAME_GAS_EXEC_URL` & `OPNAME_WEBHOOK_SECRET` (wajib sama dengan `WEBHOOK_HMAC_SECRET` di Script Properties sheet Opname)
- `WPL_GAS_EXEC_URL` & `WPL_WEBHOOK_SECRET` (wajib sama dengan `WEBHOOK_HMAC_SECRET` di Script Properties sheet WPL)
- `CORS_ORIGIN=https://<subdomain-anda>`
- `CLOUDFLARED_TOKEN=<token dari Cloudflare Zero Trust Tunnel dengan service URL http://web:8080>`

> **Wajib Sebelum Produksi:** Rotasi `WEBHOOK_HMAC_SECRET` yang dipakai saat uji Phase 1 di Script Properties kedua proyek GAS agar nilainya unik untuk host produksi Anda.

---

## 3. Deploy Awal, Seed Admin, dan Pairing WhatsApp

### Opsi A — Menggunakan `podman compose` atau `docker compose`
```bash
podman compose --env-file infra/.env -f infra/compose.yaml up -d --build
podman compose --env-file infra/.env -f infra/compose.yaml ps
```
*(Untuk Docker: ganti `podman compose` menjadi `docker compose`. `COMPOSE_PROFILES=waha` di `infra/.env` mengaktifkan layanan `waha` bila `WA_ENABLED=true`, dan otomatis melewatkannya bila mode Telegram-only. `waha` otomatis menyalakan dan menyambung ulang sesi `default` lewat `WHATSAPP_START_SESSION` dan `WHATSAPP_RESTART_ALL_SESSIONS=true`.)*

### Opsi B — Menggunakan Systemd Quadlet (Linux)
Ikuti langkah di [`infra/quadlet/README.md`](../infra/quadlet/README.md) untuk memasang unit `.network`, `.volume`, dan `.container` di `~/.config/containers/systemd/`.

### Langkah Pasca-Boot Wajib
1. **Buat Admin Web Pertama Kali (CLI Interaktif `-it` atau Non-Interaktif):**
   Cara teraman dari karakter khusus shell (`$`, tanda kutip) adalah mode interaktif `-it`:
   ```bash
   docker compose --env-file infra/.env -f infra/compose.yaml exec -it api node apps/api/dist/cli/seedAdmin.js
   ```
   Untuk otomatisasi CI/script, kirim password lewat environment variable (`-e SEED_ADMIN_PASS`) agar tidak muncul di daftar proses host (flag `--username`, `--password`, `--name` juga didukung):
   ```bash
   podman compose -f infra/compose.yaml exec \
     -e SEED_ADMIN_USER=admin \
     -e SEED_ADMIN_NAME='Admin Utama' \
     -e SEED_ADMIN_PASS='<GANTI_PASSWORD_ADMIN_KUAT>' \
     api node apps/api/dist/cli/seedAdmin.js
   ```
   Alternatif berbasis flag CLI langsung:
   ```bash
   podman compose -f infra/compose.yaml exec api \
     node apps/api/dist/cli/seedAdmin.js \
     --username admin \
     --password '<GANTI_PASSWORD_ADMIN_KUAT>' \
     --name 'Admin Utama'
   ```
2. **Pairing WhatsApp dengan Aman (Bila `WA_ENABLED=true`, Tanpa Port Publik WAHA):**
   - Buka `https://<domain-tunnel-anda>/admin` dan login memakai akun admin di atas.
   - Buka panel **Status Koneksi WhatsApp (WAHA GOWS)** → klik **Tampilkan QR Pairing** (atau masukkan nomor dan pakai **Pairing Code**).
   - Pindai dari aplikasi WhatsApp ponsel resmi. Pastikan status berubah menjadi **`WORKING`**.
3. **Daftarkan Operator Resmi (`phone_bindings` / `telegram_bindings`):**
   - **WhatsApp:** Di `/admin` → form **Binding Nomor Operator WhatsApp**, masukkan nomor WhatsApp berformat E.164 (`628...`), nama tampilan, peran (`teknisi`/`gudang`/`admin`/`viewer`), serta hak akses `Opname` / `WPL`.
   - **Telegram (`TELEGRAM_ENABLED=true` atau aktif via `/admin`):** Token bot dan *Mini App URL HTTPS* (opsional) dapat disetel/diganti langsung dari panel **Telegram Bot** di `/admin` (`bot_runtime_config` terenkripsi AES-256-GCM + hot-reload `apps/bot` tanpa restart). Minta operator mengirim `/start`, lalu klik **Setujui** di `/admin` web **atau langsung di Telegram lewat `/admin` ▸ Pending Telegram** bagi admin aktif.
   - Operator dapat mulai mengetik `!menu`/`/menu`, `!cari`/`/cari`, `!logs`/`/logs`, `!lapor`/`/lapor`, `!faq`/`/faq`, atau `/app` *(bila Mini App HTTPS terkonfigurasi)*.
4. **Muat Data Pengadaan FAQ (Phase 7 — Opsional):**
   - Unggah CSV hasil ekspor `faq.xlsx` melalui **Admin → Kelola FAQ SOP & Impor Pengadaan Material**, atau jalankan CLI zero-dep di dalam kontainer `api`:
     ```bash
     docker compose --env-file infra/.env -f infra/compose.yaml cp path/to/faq.xlsx api:/tmp/faq.xlsx
     docker compose --env-file infra/.env -f infra/compose.yaml exec api node apps/api/dist/cli/importFaqXlsx.js /tmp/faq.xlsx
     docker compose --env-file infra/.env -f infra/compose.yaml exec api rm -f /tmp/faq.xlsx
     ```
   - Fitur PWA siap diakses: Stock Opname (`/opname`), Cetak Kartu Material 4/A4 (`/opname/print`), WPL (`/wpl`), dan FAQ/Pengadaan (`/faq`).

---

## 4. Backup & Restore SQLite (`.backup` Aman saat WAL Aktif)

Jangan menyalin file `.db` mentah saat API sedang berjalan tanpa mekanisme snapshot SQLite, karena data transaksi terbaru bisa masih berada di file `-wal`.

### Linux (dari kontainer `opname-api` atau path lokal)
```bash
CONTAINER_NAME=opname-api sh infra/scripts/backup-sqlite.sh
```
Disarankan menjadwalkan perintah ini harian via `systemd --user` timer atau `cron` (`0 2 * * *`), karena skrip otomatis membersihkan arsip lebih tua dari 14 hari (`RETENTION_DAYS=14`).

### Windows PowerShell (Host Dev / Staging)
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\backup-sqlite.ps1 -DbPath .\data\app.db
```

### Simulasi Restore
1. Hentikan service `api` dan `bot` (`podman compose -f infra/compose.yaml stop api bot`).
2. Salin arsip `app-YYYYMMDD-HHMMSS.db` ke volume `/data/app.db` (hapus `-wal` / `-shm` lama bila ada).
3. Jalankan kembali `api` dan `bot`, lalu cek `GET /health/live` (melalui internal atau PWA).

---

## 5. Rotasi Rahasia (Incident / Berkala)

1. **`JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`:** Ubah di `.env`, restart `api`. Semua operator PWA akan diminta login ulang dengan aman.
2. **`INTERNAL_BOT_SECRET`:** Ubah di `.env`, restart `api` dan `bot` secara bersamaan.
3. **`WHATSAPP_HOOK_HMAC_KEY` & `WAHA_API_KEY`:** Ubah di `.env`, recreate/restart `waha`, `bot`, dan `api` (`podman compose --env-file infra/.env -f infra/compose.yaml up -d --force-recreate waha bot api`).
4. **`TELEGRAM_BOT_TOKEN` & `TELEGRAM_WEBHOOK_SECRET`:**
   - **Mode Polling (Disarankan):** Revoke/buat token baru via `@BotFather`, lalu langsung tempel di `/admin` web → **Panel Admin — Telegram Bot** → **Simpan & Terapkan Token** (otomatis terenkripsi & hot-reload ke `bot` **tanpa restart kontainer**).
   - **Atau via `.env` (Mode Webhook/Secret):** Perbarui `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET` di `.env`, lalu `up -d --force-recreate bot api` (`bot` otomatis memanggil `setWebhook`).
5. **`OPNAME_WEBHOOK_SECRET` / `WPL_WEBHOOK_SECRET`:** Update di Script Properties Google Apps Script dan `.env`, lalu restart `api`.

---

## 6. Troubleshooting Insiden Umum

| Gejala | Akar Masalah yang Mungkin | Tindakan Pemulihan |
| --- | --- | --- |
| PWA menampilkan `502 Bad Gateway` dari Cloudflare | Service `web` atau `api` belum siap / nama host internal tidak cocok | Cek `podman compose -f infra/compose.yaml ps` dan log `web` + `api`; pastikan origin Cloudflare Tunnel mengarah ke `http://web:8080`. |
| WhatsApp tersambung (`WORKING`), tetapi bot diam saja | `WHATSAPP_HOOK_HMAC_KEY` tidak cocok antara `waha` dan `bot`, atau nomor pengirim memakai `@lid` yang belum ter-resolve | Cek log `bot` (`401`/`HMAC`). Jika terlihat `LID_UNRESOLVED`, minta operator mengirim pesan lagi atau cek API `GET /api/contacts` internal `waha`. |
| Pengirim resmi mendapat pesan penolakan akses | Nomor/ID operator belum terdaftar atau status `active = 0` di `phone_bindings` / `telegram_bindings` | Tambahkan, setujui (`/start` di Telegram), atau aktifkan kembali lewat `/admin`. |
| Bot Telegram tidak merespons (`polling` / `webhook`) | `TELEGRAM_BOT_TOKEN` salah, bentrok `getUpdates` dengan webhook aktif sebelumnya, atau `X-Telegram-Bot-Api-Secret-Token` tidak cocok | Cek log `bot`; di mode `polling`, `TelegramPoller` otomatis membersihkan webhook lama (`deleteWebhook`), sedangkan di mode `webhook` pastikan Nginx meneruskan `/webhook/telegram` ke `bot:4100` dengan `TELEGRAM_WEBHOOK_URL` HTTPS yang valid. |
| Mutasi offline terus tertunda di halaman `/outbox` | Koneksi terputus atau token refresh sudah kedaluwarsa (>7 hari) | Login ulang di PWA agar sesi JWT baru aktif, lalu buka `/outbox` dan klik **Kirim Sekarang** (`clientOpId` tetap idempoten di GAS & SQLite). |
| `WAHA getQr failed (HTTP 422)` saat klik pairing QR | Sesi `default` masih `STOPPED` / `STARTING` atau sudah `WORKING` | Pastikan `WHATSAPP_START_SESSION=default` & `WHATSAPP_RESTART_ALL_SESSIONS=true` aktif di `compose.yaml`, lalu jalankan `up -d waha`. Jika perlu memulai sesi seketika: cek/start `POST /api/sessions/default/start` (atau `POST /api/sessions`) lewat `exec api node -e`. |
| `401 AUTH_SIGNATURE_INVALID` dari GAS | Rahasia webhook `.env` tidak identik dengan `WEBHOOK_HMAC_SECRET` di Apps Script, atau jam server melenceng >5 menit | Sinkronkan NTP (`timedatectl status`) dan samakan secret di `.env` serta Script Properties GAS, lalu uji dengan `pnpm run verify:gas` (atau `docker run --rm -v "$PWD:/work" -w /work node:26-slim node scripts/verify-gas-webhooks.mjs --env infra/.env`). |
