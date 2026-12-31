# Fresh Windows Setup Guide (Docker or Podman · No Domain / No Cloudflare Required)

This reference copy mirrors [`set-up.md`](../set-up.md) inside `docs/`. See [`06-runbook.md`](06-runbook.md) if you later move to a permanent Linux server with a custom domain and Cloudflare Zero Trust Tunnel.

---

## Do You Need Cloudflare or a Domain?

**No — neither a domain nor a Cloudflare account is required.**

| Mode | Needs Domain? | Needs Cloudflare? | WhatsApp / Telegram Bot (`!cari`, `!opname`, `!lapor`, `!faq`, photo barcode) | Web PWA (`http://...`) |
| --- | --- | --- | --- | --- |
| **1. Local Office PC Only (Default)** | No | No | WhatsApp **and/or** Telegram (`polling`) work from **any phone anywhere** | Opens on host PC at `http://localhost:8080` |
| **1B. Office Wi-Fi LAN** *(Optional)* | No | No | Works from **any phone anywhere** | Opens on office Wi-Fi (`http://<PC-LAN-IP>:8080`; phone camera barcode scanner blocked on HTTP) |
| **2. Free Temporary HTTPS (`quicktunnel`)** | No | No account needed | Works from **any phone anywhere** | Opens anywhere with phone camera scanner (`https://...trycloudflare.com`, URL changes on restart) |
| **3. Permanent Custom Domain** | Yes | Yes (free Zero Trust) | Works from **any phone anywhere** | Permanent `https://opname.yourcompany.com` ([`06-runbook.md`](06-runbook.md)) |

Both `waha` and Telegram `polling` initiate outbound connections to messaging servers, so bot users never connect to your PC IP or need Cloudflare (Telegram only needs HTTPS if `TELEGRAM_MODE=webhook`).

---

## Docker Desktop vs Podman Desktop

| Factor | Docker Desktop | Podman Desktop |
| --- | --- | --- |
| **Windows daily off/on auto-start** | **Easiest** — 1 checkbox (*Start Docker Desktop when you sign in*) starts all 4 containers after Windows boots | Works via `podman machine start`, though WSL VM occasionally needs manual start/refresh |
| **Licensing for offices** | Free for personal use, schools, and small businesses (**under 250 employees & under USD 10M annual revenue**); paid license needed for larger enterprises | **100% Free & Open Source (Apache 2.0)** for any company size and Linux servers |

---

## Switching Google Apps Script From Personal Account to Office Account

1. **Deployment Type:** Deploy **ONLY as a Web app** (not API Executable, not both), with **Execute as: `Me`** *(Office Account)* and **Who has access: `Anyone`**.
2. **Web App URL behavior:** In Apps Script, a Web App deployment (`/exec`) stays bound to the user who created that deployment. Transfer ownership of both spreadsheets (**OpName** & **WPL/WaBot**) and Drive photo folders (**Opname Foto** & **WPL Foto**) to the Office Account, open a clean browser session signed in **only** as the Office Account, and click **Deploy -> New deployment -> Web app**. Archive the old personal deployment afterwards — update `infra/.env` with the new `/exec` URLs.
3. **`WEBHOOK_HMAC_SECRET` behavior:** Inside the **same** spreadsheet project, `Script Properties` remain until modified (copied spreadsheets start blank). Rotate both secrets during handover (`infra/scripts/init-env.ps1 -Force`) and paste the new values (`OPNAME_WEBHOOK_SECRET` / `WPL_WEBHOOK_SECRET`) into `WEBHOOK_HMAC_SECRET` on both projects so they match `infra/.env`.
4. **Sync updated `Opname/` files (27 files, including Phase 7 Print Cards):** Push `PrintCard.gs`, `PrintCardDialog.html`, `Menu.gs`, and `Webhook.gs` (`clasp logout`, `clasp login` with the Office Account, `clasp push --force` inside `Opname/`) before creating the new Web App version.

---

## Step 1 — Install Docker Desktop (or Podman Desktop)

- **Docker Desktop *(Recommended on Windows)*:** `winget install -e --id Docker.DockerDesktop` (or <https://www.docker.com/products/docker-desktop/>). Enable **Settings -> General -> Start Docker Desktop when you sign in** and verify `docker compose version`.
- **Podman Desktop:** `winget install -e --id RedHat.Podman-Desktop` (or <https://podman-desktop.io/downloads>), start `podman-machine-default`, and verify `podman machine list` + `podman compose version`.

*(Host Node.js is optional when using Docker. Replace `docker compose` with `podman compose` if using Podman. Always pass `--env-file infra/.env` on Compose commands.)*

---

## Step 2 — Navigate to the `app` Folder
```powershell
cd D:\opname-wpl-app
```

---

## Step 3 — Generate `infra/.env` Automatically
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\init-env.ps1
```
Paste both `/exec` URLs, choose your bot channel (`[1] WhatsApp`, `[2] Telegram`, or `[3] Both`, or pass `-Channels whatsapp|telegram|both -TelegramToken ...`), and keep the two printed secret values (`OPNAME_WEBHOOK_SECRET` and `WPL_WEBHOOK_SECRET`) open. Passing `-Channels telegram` sets `COMPOSE_PROFILES=` so the `waha` container is skipped.

---

## Step 4 — Paste Exact Secrets Into Google Apps Script (`Script Properties`)
On **both** **OpName** and **WPL (WaBot)** -> **Extensions -> Apps Script -> Project Settings -> Script Properties**:
- Set `WEBHOOK_HMAC_SECRET` to the exact corresponding secret from `infra/.env` (`OPNAME_WEBHOOK_SECRET` for OpName, `WPL_WEBHOOK_SECRET` for WPL). Click **Save script properties**.
*(Need to view them again? Run `Select-String -Path infra\.env -Pattern '_WEBHOOK_SECRET='`.)*

---

## Step 5 — Verify Live GAS Webhooks
- **Without host Node.js (using Docker):**
  ```powershell
  docker run --rm -v "${PWD}:/work" -w /work node:26-slim node scripts/verify-gas-webhooks.mjs --env infra/.env
  ```
- **With host Node.js:**
  ```powershell
  node scripts/verify-gas-webhooks.mjs --env infra/.env
  ```
Ensure both **OpName** and **WPL** report OK (**12/12**) before starting containers.

---

## Step 6 — Start Containers (`compose.yaml` + `compose.local.yaml`)
```powershell
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml up -d --build
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml ps
```
Services (`api`, `bot`, `web`, plus `waha` when `COMPOSE_PROFILES=waha`) should start cleanly (`WHATSAPP_START_SESSION=default` and `WHATSAPP_RESTART_ALL_SESSIONS=true` auto-start WhatsApp).

---

## Step 7 — Create Admin Account (Interactive `-it`)
```powershell
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml exec -it api node apps/api/dist/cli/seedAdmin.js
```
Interactive input avoids PowerShell `$` variable expansion inside double quotes. Usernames are case-insensitive (stored lowercase, e.g. `admin`); minimum password length is 10 characters.

---

## Step 8 — Pair WhatsApp / Approve Telegram, Add Operators & Import FAQ Data
1. Visit **<http://localhost:8080/admin>** and sign in as your seeded admin user.
2. **If WhatsApp is enabled:** Click **Refresh** if `waha` is `STARTING`, click **Tampilkan QR Pairing**, scan with WhatsApp **Linked Devices**, click **Refresh** until **`Status: WORKING`**, and add authorized `628...` operator phones under **Binding Nomor Operator WhatsApp**.
3. **Telegram (Live Token & Approval):** You can set/replace the `@BotFather` token (and optional HTTPS Mini App URL) directly inside **Panel Admin — Telegram Bot** on `/admin` without restarting containers, or reset back to `.env`. Operators send **`/start`**, then approve via **Setujui** in Web `/admin` or directly in Telegram via **`/admin` ▸ Pending Telegram**.
4. Import procurement rows into FAQ via CSV upload in **Admin** or CLI:
   ```powershell
   docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml cp path\to\faq.xlsx api:/tmp/faq.xlsx
   docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml exec api node apps/api/dist/cli/importFaqXlsx.js /tmp/faq.xlsx
   docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml exec api rm -f /tmp/faq.xlsx
   ```

---

## Step 9 — Smoke Test Live
- WhatsApp / Telegram: Send `!menu` / `/menu`, `!cari` / `/cari`, `!logs` / `/logs`, `!faq` / `/faq` (Telegram includes categorized sub-menus for Opname/WPL/FAQ and `/admin` for admin accounts).
- Web PWA: Visit **<http://localhost:8080>** (**Stock Opname**, **Cetak Kartu A4** `/opname/print`, **WPL Progress**, **FAQ** `/faq`).

---

## Step 10 *(Optional)* — Phone Access & Telegram Mini Apps Without Buying a Domain
- **Office Wi-Fi LAN (HTTP only — best for daily PC off/on):** [`../infra/compose.local.yaml`](../infra/compose.local.yaml) already maps `8080:8080` (for both localhost/Podman WSL2 relay and LAN); open TCP port `8080` in Windows Firewall (**Private** network), append `,http://<LAN-IP>:8080` to `CORS_ORIGIN=` in `infra/.env`, then run `docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml up -d web api`.
- **Free Temporary HTTPS (`quicktunnel`) + Optional Telegram Mini Apps (`/app`):** Run `docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d`, read the `https://...trycloudflare.com` URL from `logs quicktunnel`, add it to `CORS_ORIGIN=` (or paste it into **Mini App URL HTTPS** on `/admin` which configures CORS + Telegram's **Buka App** menu button automatically). Note that `quicktunnel` generates a new random URL on every restart — for permanent Mini Apps across PC off/on cycles, use **Tailscale Funnel** or a custom Cloudflare Tunnel domain (`06-runbook.md`), or leave Mini App URL empty to use all standard Telegram bot features with zero tunnel.

---

## Daily Off / On Persistence & Everyday Operations
- **Survives Shutdowns Automatically:** WhatsApp session (`waha_sessions` volume + `WHATSAPP_START_SESSION=default` + `WHATSAPP_RESTART_ALL_SESSIONS=true`), SQLite DB (`app_data`), and 7-day web refresh tokens all persist across normal reboots. Keep **Docker Desktop -> Start Docker Desktop when you sign in** enabled, never pass `-v` to `down`, and keep the bot phone online at least once every 14 days.
- **Stop Safely:** `docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml down`
- **Backup SQLite (auto-detects Docker or Podman):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\backup-sqlite.ps1 -ContainerName infra-api-1
  ```

---

## Quick Troubleshooting

| Problem | Fix |
| --- | --- |
| `WAHA getQr failed (HTTP 422)` | Check/start the `default` session manually via `exec api`:<br>`docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml exec api node -e "const u='http://waha:3000', h={'X-Api-Key':process.env.WAHA_API_KEY,'Content-Type':'application/json'}; (async()=>{ let r=await fetch(u+'/api/sessions/default',{headers:h}); console.log('BEFORE',r.status,await r.text()); if(r.status===404){ r=await fetch(u+'/api/sessions',{method:'POST',headers:h,body:JSON.stringify({name:'default',start:true})}); } else { r=await fetch(u+'/api/sessions/default/start',{method:'POST',headers:h}); } console.log('START',r.status,await r.text()); })()"` |
| `Username atau password salah` | Re-run `exec -it api node apps/api/dist/cli/seedAdmin.js` interactively to prevent PowerShell `$` interpolation and verify username spelling. |
| `SIGNATURE_INVALID` on `verify-gas-webhooks.mjs` | Match `WEBHOOK_HMAC_SECRET` in GAS Script Properties to `OPNAME_WEBHOOK_SECRET` / `WPL_WEBHOOK_SECRET` in `infra/.env`. |
