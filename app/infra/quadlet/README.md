# Systemd Quadlet Templates (Rootless Podman Linux)

Direktori ini menyediakan unit **Podman Quadlet** siap-pakai untuk host Linux (`systemd` user units) sehingga seluruh stack 5-service (`waha`, `api`, `bot`, `web`, `cloudflared`) dikelola langsung oleh `systemd --user` tanpa bergantung pada wrapper eksternal.

## Cara Memasang di Linux Server

1. **Aktifkan persistensi user rootless:**
   ```bash
   sudo loginctl enable-linger "$USER"
   ```

2. **Siapkan berkas `.env` produksi yang terisolasi izinnya:**
   ```bash
   mkdir -p "$HOME/.config/opname-app" "$HOME/.config/containers/systemd"
   cp infra/.env.example "$HOME/.config/opname-app/.env"
   chmod 600 "$HOME/.config/opname-app/.env"
   # Isi semua rahasia (64 hex chars), URL deployment GAS, dan CLOUDFLARED_TOKEN
   ```

3. **Build ketiga image lokal rootless:**
   ```bash
   podman build -t localhost/opname-api:latest -f apps/api/Containerfile .
   podman build -t localhost/opname-bot:latest -f apps/bot/Containerfile .
   podman build -t localhost/opname-web:latest -f apps/web/Containerfile .
   ```

4. **Salin unit Quadlet & reload `systemd --user`:**
   ```bash
   cp infra/quadlet/*.network infra/quadlet/*.volume infra/quadlet/*.container \
     "$HOME/.config/containers/systemd/"
   systemctl --user daemon-reload
   systemctl --user start app-waha.service app-api.service app-bot.service app-web.service app-cloudflared.service
   ```

5. **Seed admin pertama kali** *(disarankan lewat `-e SEED_ADMIN_*` agar password tidak tampil di `argv`; flag `--username`/`--password`/`--name` dan mode interaktif `-it` juga didukung)*:
   ```bash
   podman exec \
     -e SEED_ADMIN_USER=admin \
     -e SEED_ADMIN_NAME='Admin Utama' \
     -e SEED_ADMIN_PASS='<GANTI_PASSWORD_KUAT>' \
     opname-api node apps/api/dist/cli/seedAdmin.js
   ```

## Catatan Penting Network Alias & Keamanan

- Setiap unit `.container` menetapkan alias jaringan pendek (`Network=app.network:alias=waha`, `alias=api`, `alias=bot`, `alias=web`) agar cocok langsung dengan `infra/nginx.conf` (`http://api:4000`) dan `infra/.env.example`.
- Tidak ada satupun unit Quadlet yang membuka `PublishPort=` di host (`0` port publik pada `waha`, `bot`, `api`, `web`); seluruh trafik web masuk melalui outbound tunnel `cloudflared` menuju `http://web:8080`.
