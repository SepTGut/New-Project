# Setup Guide (`app/`) — Fresh Windows PC (Docker or Podman · No Domain / No Cloudflare Required)

Follow this guide step by step on a clean **Windows 10 / Windows 11** computer — even if you have **no domain**, **no Cloudflare account**, and are setting this up for the first time with either **Docker Desktop** or **Podman Desktop**.

> - Looking for Linux server / custom domain (`Cloudflare Zero Trust`) deployment? See [`docs/06-runbook.md`](docs/06-runbook.md).
> - Detailed mirror reference inside `docs/`: [`docs/07-windows-beginner-setup.md`](docs/07-windows-beginner-setup.md).

---

## Do You Need Cloudflare or a Domain?

**No — neither a domain nor a Cloudflare account is required.** Pick the mode that matches how your office works:

| Mode | Needs Domain? | Needs Cloudflare? | WhatsApp Bot (`!cari`, `!opname`, `!lapor`, `!faq`, photo barcode) | Web PWA (`http://...`) |
| --- | --- | --- | --- | --- |
| **1. Local Office PC Only (Default)** | No | No | Works from **any phone anywhere** | Opens on host PC at `http://localhost:8080` |
| **1B. Office Wi-Fi LAN** *(Optional)* | No | No | Works from **any phone anywhere** | Opens on phones/PCs on office Wi-Fi (`http://<PC-LAN-IP>:8080`, phone camera scanner disabled by browser HTTP rule) |
| **2. Free Temporary HTTPS (`quicktunnel`)** | No | No account needed | Works from **any phone anywhere** | Opens anywhere with phone camera barcode scanner (`https://...trycloudflare.com`, URL changes on restart) |
| **3. Permanent Custom Domain** | Yes | Yes (free Zero Trust) | Works from **any phone anywhere** | Permanent `https://opname.yourcompany.com` ([`docs/06-runbook.md`](docs/06-runbook.md)) |

> **Why WhatsApp works anywhere with zero domain:** `waha` makes an **outbound** connection to WhatsApp servers after QR pairing, just like WhatsApp Web on a browser. Operators can send messages and barcode photos from any mobile data or Wi-Fi connection without opening router ports or using Cloudflare.

---

## Moving Google Apps Script From a Personal Account to an Office Account?

Read this carefully **before Step 3** if you previously deployed **OpName** and **WPL (WaBot)** using your personal Google account and now want to hand them over to an **Office Google Account**:

1. **Will the Web App URL stay the same?**
   - **No — not if you want it to run under the Office Account.** In Google Apps Script, an existing Web App deployment (`/exec` URL) stays bound to the account that created that deployment when **Execute as: Me** is used. If you just "Manage deployments -> Edit", it still belongs to the old deployment author.
   - To make the Web App run as the **Office Account**, open a **separate Chrome profile** (or Incognito window signed in **only** as the Office Account so Google doesn't mix personal & office sessions), transfer ownership of both spreadsheets (**OpName** & **WPL / WaBot**) and their Drive photo folders (**Opname Foto** & **WPL Foto**) to the Office Account, and create a **New deployment** under the Office Account (`Web app`, `Execute as: Me`, `Who has access: Anyone`). That creates a **new `/exec` URL** for each spreadsheet — archive the old personal deployment afterwards.
2. **Will `WEBHOOK_HMAC_SECRET` stay the same?**
   - Inside the **same** spreadsheet, **Script Properties** live on the project itself, so the old `WEBHOOK_HMAC_SECRET` stays until changed (on a freshly copied spreadsheet, Script Properties start empty).
   - **Recommended best practice during handover:** rotate both `WEBHOOK_HMAC_SECRET` values so the previous personal setup no longer holds active webhook secrets. Generating `infra/.env` in **Step 3** (`init-env.ps1 -Force`) produces fresh secrets, and **Step 4** syncs those exact secrets into Apps Script.
3. **Remember to push updated `Opname/` code (including Phase 7 Print Cards!)**
   - Make sure the Office Account's Apps Script project includes [PrintCard.gs](../Opname/src/PrintCard.gs), [PrintCardDialog.html](../Opname/src/PrintCardDialog.html), [Menu.gs](../Opname/src/Menu.gs), and [Webhook.gs](../Opname/src/Webhook.gs) (either paste them in the Apps Script editor or run `clasp logout`, `clasp login` with the Office Account, then `cd ..\Opname` -> `clasp push --force`) **before** clicking **Deploy -> New deployment**.

---

## What You Need Before Starting

1. A Windows 10 or Windows 11 PC (64-bit, **8 GB RAM+** recommended) with internet access.
2. This workspace folder on your PC (for example `D:\MyCode\PKL\Opname\app`).
3. Both deployed **Google Sheets Web App `/exec` URLs** (`https://script.google.com/macros/s/.../exec`) for **OpName** and **WPL (WaBot)**, plus Editor/Owner access to both Google Sheets for saving `WEBHOOK_HMAC_SECRET`.
4. A smartphone with **WhatsApp** installed to use as the **bot number** (`Linked Devices`).

---

## Step 1 — Install Node.js and Docker Desktop (or Podman Desktop)

Open **PowerShell** (Start Menu -> type `PowerShell` -> **Windows PowerShell**) and install Node.js LTS plus **one** container runtime (**Docker Desktop** OR **Podman Desktop**):

### Option A — Docker Desktop (Most Common)
```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Docker.DockerDesktop
```
1. Restart Windows if prompted for **WSL 2**.
2. Open **Docker Desktop**, accept the setup prompt, and wait until the bottom status bar shows **Engine running**.
3. Verify in a fresh **PowerShell** window:
   ```powershell
   node --version
   docker compose version
   ```

### Option B — Podman Desktop (Alternative)
```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id RedHat.Podman-Desktop
```
1. Restart Windows if prompted for **WSL 2**, open **Podman Desktop**, and finish its setup wizard so `podman-machine-default` starts.
2. Verify in a fresh **PowerShell** window:
   ```powershell
   node --version
   podman machine list
   podman compose version
   ```
   *(If `podman compose` ever shows `crun: controller pids is not available` from an old Podman VM, refresh it once with `podman machine stop`, `podman machine rm -f`, `podman machine init`, `podman machine start`.)*

> **Command Note for Steps 6–10:** Every example below uses `docker compose`. If you installed **Podman** instead, simply replace `docker compose` with `podman compose` — everything else is identical.

---

## Step 2 — Go to the `app` Folder

```powershell
cd D:\MyCode\PKL\Opname\app
```

---

## Step 3 — Generate Your Settings & Secrets Automatically (`infra/.env`)

Run [`infra/scripts/init-env.ps1`](infra/scripts/init-env.ps1) *(if `infra/.env` already exists and you want to update URLs & rotate secrets for an Office handover, add `-Force`)*:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\init-env.ps1
```

1. When prompted, paste your **OpName** Web App `/exec` URL (`https://script.google.com/macros/s/.../exec`) and press **Enter**.
2. Paste your **WPL (WaBot)** Web App `/exec` URL (`https://script.google.com/macros/s/.../exec`) and press **Enter**.
3. The script writes `infra\.env` with 7 strong 64-character hex secrets and prints **two Webhook Secret codes** (`OPNAME_WEBHOOK_SECRET` and `WPL_WEBHOOK_SECRET`) on screen. Keep this PowerShell window open for **Step 4**.

*(Never commit `infra/.env` to Git or share it.)*

---

## Step 4 — Paste Those Exact Two Secrets Into Google Apps Script

> **Important:** Do **not** invent a different secret here — `WEBHOOK_HMAC_SECRET` inside Apps Script must match `OPNAME_WEBHOOK_SECRET` and `WPL_WEBHOOK_SECRET` inside `infra/.env` character-for-character. (If you closed PowerShell earlier, view them anytime with `Select-String -Path infra\.env -Pattern '_WEBHOOK_SECRET='`.)

### A. OpName Google Sheet
1. Open the **OpName** spreadsheet (signed in with your Office/active deployment account).
2. Click **Extensions** -> **Apps Script** -> **Project Settings** (gear icon on the left).
3. Scroll to **Script Properties** -> click **Edit script properties** (or **Add script property**).
4. Set:
   - **Property:** `WEBHOOK_HMAC_SECRET`
   - **Value:** paste the exact `OPNAME_WEBHOOK_SECRET` printed in **Step 3**.
5. Click **Save script properties**.

### B. WPL (WaBot) Google Sheet
1. Open the **WPL / WaBot** spreadsheet -> **Extensions** -> **Apps Script** -> **Project Settings**.
2. Under **Script Properties**, set:
   - **Property:** `WEBHOOK_HMAC_SECRET`
   - **Value:** paste the exact `WPL_WEBHOOK_SECRET` printed in **Step 3**.
3. Click **Save script properties**.

---

## Step 5 — Verify Both Google Sheets Webhooks

In PowerShell inside `D:\MyCode\PKL\Opname\app`:
```powershell
node scripts/verify-gas-webhooks.mjs --env infra/.env
```
Confirm **both OpName and WPL report OK/PASS** before starting the containers.
*(If either shows `401 / SIGNATURE_INVALID`, double-check Step 4. If either shows `302 / HTML Login`, make sure the Web App is deployed with **Who has access: Anyone**.)*

---

## Step 6 — Start All 4 Containers (Docker or Podman, No Domain Needed)

Run with [`infra/compose.yaml`](infra/compose.yaml) + [`infra/compose.local.yaml`](infra/compose.local.yaml):

```powershell
docker compose -f infra/compose.yaml -f infra/compose.local.yaml up -d --build
```
*(Using Podman? Run `podman compose -f infra/compose.yaml -f infra/compose.local.yaml up -d --build`.)*

First build takes ~3–8 minutes to download base images and compile the apps. Verify all 4 containers are healthy/running:
```powershell
docker compose -f infra/compose.yaml -f infra/compose.local.yaml ps
```
You should see 4 services: `waha`, `api`, `bot`, and `web` (`cloudflared` stays off automatically in local mode).

---

## Step 7 — Create Your First Web Admin Account

Pick a strong password (at least **10 characters**) and run:

```powershell
docker compose -f infra/compose.yaml -f infra/compose.local.yaml exec `
  -e SEED_ADMIN_USER=admin `
  -e SEED_ADMIN_NAME="Admin Utama" `
  -e SEED_ADMIN_PASS="YourStrongPassword123!" `
  api node apps/api/dist/cli/seedAdmin.js
```

You should see: `[seed-admin] Created admin user "admin" ...`

---

## Step 8 — Log In, Pair WhatsApp QR Code, Import FAQ & Add Operators

1. Open Google Chrome or Microsoft Edge on this PC and go to: <http://localhost:8080/admin>
2. Sign in with `admin` and the password from **Step 7**.
3. **Link the WhatsApp Bot Phone:**
   - Click **Tampilkan QR Pairing**.
   - On the bot phone, open **WhatsApp -> Linked Devices -> Link a Device** and scan the QR code.
   - Click **Refresh** until status shows **`Status: WORKING`**.
4. **Whitelist Authorized Operator Phones:**
   - Under **Binding Nomor Operator WhatsApp**, enter each authorized phone in `628...` format (no `+` or spaces), operator name, role (`teknisi`, `gudang`, `admin`, or `viewer`), check **Opname** / **WPL**, and click **Simpan Binding**.
5. **Import Material Procurement Data (`faq.xlsx` -> `/faq` & `!faq`):** *(Optional but recommended)*
   - Export your procurement sheet (`faq.xlsx`) as `.csv` and upload it directly in **Admin -> Kelola FAQ SOP & Impor Pengadaan Material**, **or** copy `faq.xlsx` into the container and run the built-in zero-dependency `.xlsx` importer:
     ```powershell
     docker compose -f infra/compose.yaml -f infra/compose.local.yaml cp ..\OLD\ppo\faq.xlsx api:/tmp/faq.xlsx
     docker compose -f infra/compose.yaml -f infra/compose.local.yaml exec api node apps/api/dist/cli/importFaqXlsx.js /tmp/faq.xlsx
     docker compose -f infra/compose.yaml -f infra/compose.local.yaml exec api rm -f /tmp/faq.xlsx
     ```

---

## Step 9 — Test Everything Live

- **WhatsApp:** From an authorized number added in Step 8, send `!menu`, `!cari <nama>`, or `!faq 4 way` to the bot number (also works mid-wizard without cancelling active steps).
- **Web PWA:** Open <http://localhost:8080>:
  - Check **Stock Opname**, **Cetak Kartu A4** (`/opname/print`), **WPL Progress**, and **FAQ** (`/faq`).
- **Google Sheet Menu:** Inside **OpName** Google Sheet, check **📋 Data Item -> 🏷️ Cetak Kartu Material (4/A4)**.

---

## Step 10 *(Optional)* — Let Staff Open the Web PWA From Their Phones (Without Buying a Domain)

Choose **either** Option 10A (Office Wi-Fi LAN only) or Option 10B (Anywhere HTTPS via free Quick Tunnel):

### Option 10A — Same Office Wi-Fi LAN (Zero Cloudflare, HTTP Only)
1. Find this PC's LAN IP via `ipconfig` (for example `192.168.1.50`).
2. In [`infra/compose.local.yaml`](infra/compose.local.yaml), change `127.0.0.1:8080:8080` under `web.ports` to `0.0.0.0:8080:8080`.
3. Allow TCP port `8080` in **Windows Defender Firewall** on your **Private** office network profile.
4. Append `http://192.168.1.50:8080` after a comma to `CORS_ORIGIN=` in `infra/.env`, then recreate `web` and `api`:
   ```powershell
   docker compose -f infra/compose.yaml -f infra/compose.local.yaml up -d web api
   ```
   *(Browser note: Mobile browsers block live camera scanning on non-HTTPS `http://` LAN IPs; typing search/opname, `/faq`, and printing work normally, and WhatsApp photo barcode scanning works anywhere.)*

### Option 10B — Free Temporary HTTPS Anywhere (No Cloudflare Account, No Domain)
1. Start the optional Quick Tunnel profile:
   ```powershell
   docker compose -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d
   ```
2. Read the generated `https://...trycloudflare.com` URL from logs:
   ```powershell
   docker compose -f infra/compose.yaml -f infra/compose.local.yaml logs quicktunnel
   ```
3. Append that URL after a comma on `CORS_ORIGIN=` in `infra\.env`, then reload `api`:
   ```powershell
   docker compose -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d api
   ```

---

## Everyday Commands

### Start Again After a Windows Restart
1. Open **Docker Desktop** (or run `podman machine start` for Podman) and wait until it is running.
2. Run:
   ```powershell
   cd D:\MyCode\PKL\Opname\app
   docker compose -f infra/compose.yaml -f infra/compose.local.yaml up -d
   ```

### Stop Safely
```powershell
docker compose -f infra/compose.yaml -f infra/compose.local.yaml down
```

### Back Up SQLite Database
Check your API container name (`docker compose -f infra/compose.yaml -f infra/compose.local.yaml ps`, usually `infra-api-1`), then run [`infra/scripts/backup-sqlite.ps1`](infra/scripts/backup-sqlite.ps1) (auto-detects `docker` or `podman`):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\backup-sqlite.ps1 -ContainerName infra-api-1
```

---

## Quick Troubleshooting

| Problem | Fix |
| --- | --- |
| `node scripts/verify-gas-webhooks.mjs` fails with `SIGNATURE_INVALID` | `WEBHOOK_HMAC_SECRET` in Apps Script does not match `OPNAME_WEBHOOK_SECRET` / `WPL_WEBHOOK_SECRET` in `infra/.env`. Re-check Step 4 and save Script Properties again. |
| Browser or phone gets `CORS` / `403` error | Add the exact URL you are visiting in Chrome (`http://localhost:8080`, LAN IP, or `https://...trycloudflare.com`) to `CORS_ORIGIN=` in `infra/.env`, then run `docker compose -f infra/compose.yaml -f infra/compose.local.yaml up -d api`. |
| Changing GAS account gives `Permission denied` or old owner | Re-open Apps Script in an Incognito window signed in **only** as the Office Account, transfer Sheet + Drive folder ownership, create a **New deployment**, update `infra/.env`, and recreate `api`. |
| Bot ignores WhatsApp messages | Run `docker compose -f infra/compose.yaml -f infra/compose.local.yaml logs waha bot`, verify `Status: WORKING` in `/admin`, and make sure the sender's `628...` phone is active in **Binding Nomor Operator WhatsApp**. |
