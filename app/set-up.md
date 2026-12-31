# Setup Guide (`app/`) — Fresh Windows PC (Docker or Podman · No Domain / No Cloudflare Required)

Follow this guide step by step on a clean **Windows 10 / Windows 11** computer — even if you have **no domain**, **no Cloudflare account**, **no host Node.js installed**, and are running the app on a Windows office PC with either **Docker Desktop** or **Podman Desktop**.

> - Looking for Linux server / custom domain (`Cloudflare Zero Trust`) deployment? See [`docs/06-runbook.md`](docs/06-runbook.md).
> - Detailed mirror reference inside `docs/`: [`docs/07-windows-beginner-setup.md`](docs/07-windows-beginner-setup.md).

---

## Do You Need Cloudflare or a Domain?

**No — neither a domain nor a Cloudflare account is required.** Pick the mode that matches how your office works:

| Mode | Needs Domain? | Needs Cloudflare? | WhatsApp / Telegram Bot (`!cari`, `!opname`, `!lapor`, `!faq`, photo barcode) | Web PWA (`http://...`) |
| --- | --- | --- | --- | --- |
| **1. Local Office PC Only (Default)** | No | No | WhatsApp **and/or** Telegram (`polling` mode) work from **any phone anywhere** | Opens on host PC at `http://localhost:8080` |
| **1B. Office Wi-Fi LAN** *(Optional)* | No | No | Works from **any phone anywhere** | Opens on phones/PCs on office Wi-Fi (`http://<PC-LAN-IP>:8080`, phone camera scanner disabled by browser HTTP rule) |
| **2. Free Temporary HTTPS (`quicktunnel`)** | No | No account needed | Works from **any phone anywhere** | Opens anywhere with phone camera barcode scanner (`https://...trycloudflare.com`, URL changes on restart) |
| **3. Permanent Custom Domain** | Yes | Yes (free Zero Trust) | Works from **any phone anywhere** | Permanent `https://opname.yourcompany.com` ([`docs/06-runbook.md`](docs/06-runbook.md)) |

> **Why WhatsApp and Telegram polling work anywhere with zero domain:** Both `waha` and Telegram `polling` make **outbound** connections to messaging servers, so operators can send messages and barcode photos from any mobile data or Wi-Fi connection without opening router ports or buying a domain. (Telegram **only** needs a public HTTPS domain if you explicitly switch `TELEGRAM_MODE=webhook`.)

---

## Docker Desktop vs Podman Desktop (Which Should You Pick?)

Both run the exact same [`infra/compose.yaml`](infra/compose.yaml) and [`infra/compose.local.yaml`](infra/compose.local.yaml) files cleanly:

| Factor | Docker Desktop | Podman Desktop |
| --- | --- | --- |
| **Windows daily off/on auto-start** | **Easiest** — 1 checkbox (*Start Docker Desktop when you sign in*) starts all 4 containers after Windows boots | Works via `podman machine start`, though WSL VM occasionally needs manual start/refresh |
| **Licensing for offices** | Free for personal use, schools, and small businesses (**under 250 employees & under USD 10M annual revenue**); paid license needed for larger enterprises | **100% Free & Open Source (Apache 2.0)** for any company size and Linux servers |

---

## Moving Google Apps Script From a Personal Account to an Office Account?

Read this carefully **before Step 3** if you previously deployed **OpName** and **WPL (WaBot)** using your personal Google account and now want to hand them over to an **Office Google Account**:

1. **What should you deploy GAS as?**
   - **Deploy ONLY as a Web app** — **not** API Executable and **not** both.
   - Required settings on both **OpName** and **WPL (WaBot)**: **Execute as: `Me`** *(Office Account)* and **Who has access: `Anyone`** *(so the API gateway can call `doPost(e)` without getting redirected to a Google sign-in page; all requests are protected by HMAC-SHA256 + `WEBHOOK_HMAC_SECRET`)*.
2. **Will the Web App URL stay the same?**
   - **No — not if you want it to run under the Office Account.** In Google Apps Script, an existing Web App deployment (`/exec` URL) stays bound to whoever created that deployment (`Manage deployments -> Edit` only updates the version under the original owner).
   - Transfer ownership of both spreadsheets (**OpName** & **WPL / WaBot**) and their Drive photo folders (**Opname Foto** & **WPL Foto**) to the Office Account, open an **Incognito / separate Chrome profile** signed in **only** as the Office Account, click **Deploy -> New deployment -> Web app**, and archive the old personal deployment. Copy the **new `/exec` URLs** first, then update `infra/.env` afterwards.
3. **Will `WEBHOOK_HMAC_SECRET` stay the same?**
   - Inside the **same** spreadsheet project, `Script Properties` remain until modified (on a copied spreadsheet, Script Properties start blank).
   - **Recommended:** rotate both webhook secrets during handover (`init-env.ps1 -Force` in **Step 3**) and paste the new secrets in **Step 4** so the old personal environment can no longer verify or sign requests.
4. **Ensure updated `Opname/` code (27 files, including Phase 7 Print Cards) is pushed first:**
   - Before deploying the new Web App version, confirm `OpName` has [PrintCard.gs](../Opname/src/PrintCard.gs), [PrintCardDialog.html](../Opname/src/PrintCardDialog.html), [Menu.gs](../Opname/src/Menu.gs), and [Webhook.gs](../Opname/src/Webhook.gs) (via `clasp logout`, `clasp login` with the Office Account, `cd ..\Opname`, `clasp push --force`, or copy/paste in the Apps Script editor).

---

## What You Need Before Starting

1. A Windows 10 or Windows 11 PC (64-bit, **8 GB RAM+** recommended) connected to the internet.
2. This `app` folder on your PC (for example `D:\opname-wpl-app` extracted from `opname-wpl-app.zip`, or `D:\MyCode\PKL\Opname\app`).
3. Both deployed **Google Sheets Web App `/exec` URLs** (`https://script.google.com/macros/s/.../exec`) for **OpName** and **WPL (WaBot)**, plus Editor/Owner access to save `WEBHOOK_HMAC_SECRET`.
4. At least one bot channel:
   - **WhatsApp (`waha`):** a smartphone with WhatsApp installed to use as the dedicated bot number (`Linked Devices`).
   - **Telegram (`@BotFather`, optional or standalone):** a bot token created with `@BotFather` *(needs no dedicated SIM/phone and skips the `waha` container when running Telegram-only in `polling` mode)*.
*(Host Node.js is **optional** when using Docker — `init-env.ps1` uses built-in Windows PowerShell and webhook verification can run via `node:26-slim` inside Docker.)*

---

## Step 1 — Install Docker Desktop (or Podman Desktop)

### Option A — Docker Desktop *(Recommended for Windows Office PCs)*
Install via PowerShell (`winget install -e --id Docker.DockerDesktop`) or download from <https://www.docker.com/products/docker-desktop/>.
1. Restart Windows if prompted for **WSL 2**.
2. Open **Docker Desktop**, accept the license/setup prompt, and wait until **Engine running** appears.
3. Enable daily auto-start: **Docker Desktop -> Settings -> General -> check "Start Docker Desktop when you sign in to your computer"**.
4. Verify in **PowerShell**:
   ```powershell
   docker compose version
   ```

### Option B — Podman Desktop *(100% Open Source Alternative)*
Install via `winget install -e --id RedHat.Podman-Desktop` (or <https://podman-desktop.io/downloads>), open **Podman Desktop**, finish the setup wizard to start `podman-machine-default`, and check `podman machine list` + `podman compose version`.
*(If `podman compose` ever reports `crun: controller pids is not available` on an older VM, run `podman machine stop; podman machine rm -f; podman machine init; podman machine start`.)*

> **Command Note for Steps 6–10:** All commands below use `docker compose --env-file infra/.env ...`. If you installed **Podman** instead, replace `docker compose` with `podman compose`. Always keep `--env-file infra/.env` so Compose reads every secret (`WAHA_API_KEY`, `OPNAME_WEBHOOK_SECRET`, etc.).

---

## Step 2 — Go to the `app` Folder

```powershell
cd D:\opname-wpl-app
```
*(Or `cd D:\MyCode\PKL\Opname\app` if running from the full source repo.)*

---

## Step 3 — Generate Your Settings & Secrets Automatically (`infra/.env`)

For security, `opname-wpl-app.zip` does **not** contain `infra/.env`. Run [`infra/scripts/init-env.ps1`](infra/scripts/init-env.ps1) in pure Windows PowerShell *(pass `-Force` if `infra/.env` already exists and you want to replace/rotate it)*:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\init-env.ps1
```

1. Paste your **OpName** Web App `/exec` URL (`https://script.google.com/macros/s/.../exec`) and press **Enter**.
2. Paste your **WPL (WaBot)** Web App `/exec` URL (`https://script.google.com/macros/s/.../exec`) and press **Enter**.
3. Choose the bot channel(s) to enable (`[1] WhatsApp only`, `[2] Telegram only`, or `[3] WhatsApp + Telegram simultaneously`). If Telegram is enabled, paste your `TELEGRAM_BOT_TOKEN` from `@BotFather`. *(You can also pass `-Channels whatsapp|telegram|both -TelegramToken "<token>"` on the CLI.)*
4. The script writes `infra\.env` with strong 64-character hex secrets, sets `COMPOSE_PROFILES=waha` when WhatsApp is enabled (empty when Telegram-only), and prints **`OPNAME_WEBHOOK_SECRET`** and **`WPL_WEBHOOK_SECRET`**. Keep PowerShell open for **Step 4**.

*(Never commit `infra/.env` to Git or share it.)*

---

## Step 4 — Paste Those Exact Two Secrets Into Google Apps Script

> **Important:** `WEBHOOK_HMAC_SECRET` inside Apps Script must match `OPNAME_WEBHOOK_SECRET` and `WPL_WEBHOOK_SECRET` in `infra/.env` character-for-character. (To print them again anytime: `Select-String -Path infra\.env -Pattern '_WEBHOOK_SECRET='`.)

### A. OpName Google Sheet
1. Open the **OpName** spreadsheet (signed into the active/Office Google Account).
2. Click **Extensions -> Apps Script -> Project Settings** (gear icon).
3. Scroll to **Script Properties -> Edit script properties / Add script property**.
4. Set Property **`WEBHOOK_HMAC_SECRET`** = exact **`OPNAME_WEBHOOK_SECRET`** printed in Step 3 -> **Save script properties**.

### B. WPL (WaBot) Google Sheet
1. Open **WPL / WaBot -> Extensions -> Apps Script -> Project Settings -> Script Properties**.
2. Set Property **`WEBHOOK_HMAC_SECRET`** = exact **`WPL_WEBHOOK_SECRET`** printed in Step 3 -> **Save script properties**.

---

## Step 5 — Verify Both Google Sheets Webhooks

- **If host Node.js is NOT installed (using Docker):**
  ```powershell
  docker run --rm -v "${PWD}:/work" -w /work node:26-slim node scripts/verify-gas-webhooks.mjs --env infra/.env
  ```
- **If host Node.js IS installed:**
  ```powershell
  node scripts/verify-gas-webhooks.mjs --env infra/.env
  ```

Confirm **`All 2 live GAS webhook endpoint(s) verified cleanly!`** (12/12 checks pass) before starting containers.

---

## Step 6 — Start Containers (Local Mode, No Domain Needed)

Always pass `--env-file infra/.env` (which automatically sets `COMPOSE_PROFILES=waha` if WhatsApp is enabled, or skips `waha` if Telegram-only):
```powershell
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml up -d --build
```
*(You can safely ignore any Compose notice that `CLOUDFLARED_TOKEN` is blank — `cloudflared` stays disabled in local mode.)*

First build takes ~3–8 minutes. Check that `api`, `bot`, `web` (and `waha` if WhatsApp is enabled) are **Up / healthy**:
```powershell
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml ps
```

---

## Step 7 — Create Your First Web Admin Account (Interactive `-it`)

Run `seedAdmin.js` interactively (`-it`) so Windows PowerShell does **not** mangle special characters like `$` in your password:

```powershell
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml exec -it api node apps/api/dist/cli/seedAdmin.js
```

1. Enter **Admin username** (e.g. `admin` — usernames are saved lowercase and checked case-insensitively).
2. Enter **Admin display name** (e.g. `Admin Utama`).
3. Enter **Admin password** (at least **10 characters**).

*(Automation alternative: use single quotes `'...'` in PowerShell around `-e SEED_ADMIN_PASS='YourStrongPass$123!'` so `$` is preserved literally.)*

---

## Step 8 — Log In, Pair WhatsApp / Approve Telegram, Import FAQ & Add Operators

1. Open Google Chrome or Microsoft Edge and visit **<http://localhost:8080/admin>**.
2. Sign in with the username and password from **Step 7**.
3. **If WhatsApp (`WA_ENABLED=true`) is enabled:**
   - Under **Panel Admin — WhatsApp Bot (WAHA)**, wait until status shows `SCAN_QR_CODE` (Click **Refresh** if it says `STARTING`), then click **Tampilkan QR Pairing**.
   - On your bot smartphone, open **WhatsApp -> Linked Devices -> Link a Device** and scan the QR code, then click **Refresh** until status displays **`Status: WORKING`**.
   - Under **Binding Nomor Operator WhatsApp**, add each authorized phone in `628...` format (no `+` or spaces), operator name, role (`teknisi`, `gudang`, `admin`, or `viewer`), check **Opname** / **WPL**, and click **Simpan Binding**.
4. **If Telegram is enabled (or to change the token later without restarting containers):**
   - **Manage / Change Token Directly From Web Admin:** Open `/admin` -> **Panel Admin — Telegram Bot**, check **Aktifkan Bot Telegram**, paste your `@BotFather` token (and optionally an **HTTPS Mini App URL**), then click **Simpan & Terapkan Token**. The API verifies the token with Telegram, saves it encrypted in SQLite, and hot-reloads `apps/bot` immediately with **zero container restarts**. (Use **Reset ke .env** anytime to revert to `.env` defaults.)
   - **Approve Operators:** Have each operator open your bot in Telegram and send **`/start`**. Under **Pengguna Telegram Menunggu Persetujuan** in Web `/admin` — **or directly inside Telegram via `/admin` ▸ `Pending Telegram`** for approved admins — pick their role & permissions and click **Setujui** (1-click approval).
5. **Import Material Procurement Data (`faq.xlsx` -> `/faq` & `!faq` / `/faq`):** *(Optional)*
   - Export your procurement Excel workbook (`faq.xlsx`) to CSV and upload it in **Admin -> Kelola FAQ SOP & Impor Pengadaan Material**, **or** run the built-in CLI importer directly inside the `api` container:
     ```powershell
     docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml cp path\to\faq.xlsx api:/tmp/faq.xlsx
     docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml exec api node apps/api/dist/cli/importFaqXlsx.js /tmp/faq.xlsx
     docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml exec api rm -f /tmp/faq.xlsx
     ```

---

## Step 9 — Test Everything Live

- **WhatsApp / Telegram:** From a whitelisted number or approved Telegram user, send `!menu` / `/menu`, `!cari <nama>` / `/cari <nama>`, `!logs` / `/logs`, or `!faq 4 way` / `/faq 4 way` (works mid-wizard without cancelling active steps). In Telegram, users also get categorized inline button sub-menus (**Stock Opname**, **WPL**, **FAQ**), and Telegram admins (`role=admin`) get **`/admin`** (Executive Summary, System Health, 1-tap Pending Approvals, Telegram/WA Operator toggles, and Audit Logs).
- **Web PWA:** Open **<http://localhost:8080>** to verify **Stock Opname**, **Cetak Kartu A4** (`/opname/print`), **WPL Progress**, and **FAQ** (`/faq`).
- **Google Sheet Menu:** Reload **OpName** in Chrome/Edge and verify **📋 Data Item -> 🏷️ Cetak Kartu Material (4/A4)**.

---

## Step 10 *(Optional)* — Phone Browser Access Without Buying a Domain

### Option 10A — Same Office Wi-Fi LAN *(Best when PC turns off daily)*
1. Find the PC's LAN IP via `ipconfig` (e.g. `192.168.1.50`).
2. [`infra/compose.local.yaml`](infra/compose.local.yaml) already binds port `8080:8080` so both `localhost:8080` (including Podman WSL2 relay) and Windows LAN clients can connect when allowed through **Windows Defender Firewall** (**Private** profile, TCP `8080`). *(Keep TCP `8080` blocked on public/untrusted networks or revert to `127.0.0.1:8080:8080` if LAN access is not needed.)*
3. Append `,http://192.168.1.50:8080` to `CORS_ORIGIN=` in `infra/.env`, then run:
   ```powershell
   docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml up -d web api
   ```
   *(Phone browsers require HTTPS for live camera barcode scanning; typing, `/opname/print`, `/faq`, WPL forms, and WhatsApp barcode photo scanning all work on plain HTTP LAN.)*

### Option 10B — Free Temporary HTTPS Anywhere (`quicktunnel`) + Optional Telegram Mini Apps
```powershell
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml logs quicktunnel
```
Append the `https://...trycloudflare.com` URL to `CORS_ORIGIN=` in `infra/.env` and run `up -d api` with `--env-file infra/.env` for normal phone browser access.

> **Using Telegram Mini Apps (`/app` & `Buka App` button):** Telegram **requires an `https://` URL** for Mini Apps (`localhost` HTTP cannot be opened inside Telegram).
> - If you skip setting a **Mini App URL** in `/admin`, all standard Telegram bot features (`/menu`, inline sub-menus, `/admin`, `/opname`, `/lapor`, `/faq`) still work 100% with **no tunnel or domain**.
> - Because `quicktunnel` (`trycloudflare.com`) generates a **new random HTTPS URL every time the PC/container restarts**, it is mainly suited for temporary demos. For permanent Telegram Mini Apps across PC off/on cycles, use **Tailscale Funnel** or a **Cloudflare Tunnel custom domain** (`docs/06-runbook.md`), paste that permanent `https://...` URL once into `/admin` -> **Mini App URL HTTPS**, and click **Simpan & Terapkan Token** (CORS + `setChatMenuButton` update live automatically).

---

## Daily Office PC Off / On Cycles (Session Persistence)

- **Do WhatsApp and Admin logins survive overnight shutdowns?** **Yes.**
  - `waha` stores its linked session in the persistent `waha_sessions` volume and automatically resumes `default` (`WHATSAPP_START_SESSION=default` + `WHATSAPP_RESTART_ALL_SESSIONS=true` in [`infra/compose.yaml`](infra/compose.yaml)).
  - `api` stores users, phone bindings, FAQ/procurement rows, audit logs, and 7-day refresh tokens in the persistent `app_data` SQLite volume (`/data/app.db`).
  - All containers use `restart: unless-stopped`, so once **Docker Desktop → Start Docker Desktop when you sign in** is checked, all 4 services start and reconnect automatically (~15–30 seconds after login).
- **Important rules:**
  1. **Never run `docker compose down -v`** (`-v` deletes the `waha_sessions` and `app_data` volumes). Normal Windows **Shut Down** or `docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml down` (without `-v`) preserves all data and logins.
  2. **14-day WhatsApp rule:** WhatsApp only unlinks devices if the **bot smartphone** itself stays completely offline for 14+ consecutive days.
  3. **Back up SQLite regularly** using [`infra/scripts/backup-sqlite.ps1`](infra/scripts/backup-sqlite.ps1):
     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\backup-sqlite.ps1 -ContainerName infra-api-1
     ```

---

## Quick Troubleshooting

| Problem | Fix |
| --- | --- |
| **`WAHA getQr failed (HTTP 422)`** when clicking *Tampilkan QR Pairing* | WAHA session is `STOPPED` / `STARTING` or already `WORKING`. Ensure [`infra/compose.yaml`](infra/compose.yaml) has `WHATSAPP_START_SESSION=default` + `WHATSAPP_RESTART_ALL_SESSIONS=true` and run `docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml up -d waha`. To check/start manually immediately:<br>`docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml exec api node -e "const u='http://waha:3000', h={'X-Api-Key':process.env.WAHA_API_KEY,'Content-Type':'application/json'}; (async()=>{ let r=await fetch(u+'/api/sessions/default',{headers:h}); console.log('BEFORE',r.status,await r.text()); if(r.status===404){ r=await fetch(u+'/api/sessions',{method:'POST',headers:h,body:JSON.stringify({name:'default',start:true})}); } else { r=await fetch(u+'/api/sessions/default/start',{method:'POST',headers:h}); } console.log('START',r.status,await r.text()); })()"` |
| **`Username atau password salah`** after `seedAdmin.js` | PowerShell expanded `$word` inside `"..."` double quotes, or you typed a different username (`admin` vs another name). Reset cleanly using interactive mode (`exec -it api node apps/api/dist/cli/seedAdmin.js`). |
| **`verify-gas-webhooks.mjs` fails with `SIGNATURE_INVALID`** | `WEBHOOK_HMAC_SECRET` in Apps Script does not match `OPNAME_WEBHOOK_SECRET` / `WPL_WEBHOOK_SECRET` in `infra/.env`. Re-check Step 4 and save Script Properties. |
| **Browser gets `CORS` / `403` error** | Add the exact URL you are visiting (`http://localhost:8080`, LAN IP, or tunnel URL) to `CORS_ORIGIN=` in `infra/.env`, then recreate `api` with `--env-file infra/.env`. |
| **Bot ignores WhatsApp messages** | Check `docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.local.yaml logs waha bot`, verify `Status: WORKING` in `/admin`, and ensure the sender's `628...` phone is listed and active in **Binding Nomor Operator WhatsApp**. |
