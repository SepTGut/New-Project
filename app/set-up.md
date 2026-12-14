# Setup Guide (`app/`) — Fresh Windows PC (No Domain Required)

Follow this guide step by step on a clean **Windows 10 / Windows 11** computer—even if you have **no IT/container background** and **do not own a domain name**.

> - Looking for Linux server / custom domain (`Cloudflare Zero Trust`) deployment? See [`docs/06-runbook.md`](docs/06-runbook.md).
> - Need the detailed reference version inside `docs/`? See [`docs/07-windows-beginner-setup.md`](docs/07-windows-beginner-setup.md).

---

## How It Works Without a Domain

- **WhatsApp Bot (`waha` + `bot`):** Works from any phone anywhere with **zero domain required**—your Windows PC connects directly to WhatsApp after you scan the QR code.
- **Web App (`web` + `api`):** Opens right in Chrome or Edge on this PC at `http://localhost:8080`.
- **Optional Free Phone Link (`Quick Tunnel`):** In **Step 10**, you can turn on Cloudflare's free temporary HTTPS link (`https://...trycloudflare.com`) so operators can open the Web PWA and camera barcode scanner on their phones without buying a domain or creating a Cloudflare account.

---

## What You Need Before Starting

1. A Windows 10 or Windows 11 PC (64-bit, **8 GB RAM+** recommended) connected to the internet.
2. This `app` folder on your PC (for example `D:\MyCode\PKL\Opname\app`).
3. Both deployed **Google Sheets Web App URLs** (`.../exec` links from **OpName** and **WPL / WaBot**), plus Google Sheet Editor access to save secret keys in **Apps Script → Script Properties**.
4. A smartphone with **WhatsApp** installed to use as the **bot phone** (linked device).

---

## Step 1 — Install Node.js and Podman Desktop

1. Open **PowerShell** (Start Menu → type `PowerShell` → click **Windows PowerShell**) and run:
   ```powershell
   winget install -e --id OpenJS.NodeJS.LTS
   winget install -e --id RedHat.Podman-Desktop
   ```
   *(Prefer a regular installer? Download **Node.js LTS** from <https://nodejs.org> and **Podman Desktop** from <https://podman-desktop.io/downloads>.)*
2. If Windows asks to turn on **WSL 2** and **restart**, restart Windows first, then open **Podman Desktop** and finish its on-screen setup wizard so the Podman Machine VM starts.
3. Open a fresh **PowerShell** window and check:
   ```powershell
   node --version
   podman machine list
   ```
   Confirm `podman-machine-default` shows **Currently running** (if stopped, run `podman machine start`).

> **If you had an older Podman VM installed previously:** If container startup ever reports `crun: controller pids is not available`, refresh the Podman VM once:
> ```powershell
> podman machine stop
> podman machine rm -f
> podman machine init
> podman machine start
> ```

---

## Step 2 — Go to the `app` Folder

```powershell
cd D:\MyCode\PKL\Opname\app
```

*(Optional, only needed if you want to run developer checks/tests locally: run `corepack enable` and `pnpm install`. The container setup below installs its own dependencies automatically.)*

---

## Step 3 — Generate Your Settings & Secrets Automatically (`infra/.env`)

Instead of typing long random passwords by hand, run [`infra/scripts/init-env.ps1`](infra/scripts/init-env.ps1):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\init-env.ps1
```

1. When prompted, paste your **OpName** Web App `/exec` URL (`https://script.google.com/macros/s/.../exec`) and press **Enter**.
2. Paste your **WPL (WaBot)** Web App `/exec` URL (`https://script.google.com/macros/s/.../exec`) and press **Enter**.
3. The script writes `infra\.env` with 7 strong random 64-character secrets and prints **two Webhook Secret codes** on screen. **Keep this PowerShell window open** for Step 4.

*(Never share `infra/.env` publicly or commit it to Git.)*

---

## Step 4 — Paste the Two Webhook Secrets Into Google Apps Script

### A. OpName Google Sheet
1. Open your **OpName** spreadsheet in a browser.
2. Click **Extensions** → **Apps Script**.
3. Click the **gear icon (Project Settings)** on the left.
4. Scroll to **Script Properties** → click **Edit script properties** (or **Add script property**).
5. Set:
   - **Property:** `WEBHOOK_HMAC_SECRET`
   - **Value:** paste the **OpName secret** shown in PowerShell from Step 3.
6. Click **Save script properties**.

### B. WPL (WaBot) Google Sheet
1. Open your **WPL / WaBot** spreadsheet → **Extensions** → **Apps Script** → **Project Settings**.
2. Under **Script Properties**, set:
   - **Property:** `WEBHOOK_HMAC_SECRET`
   - **Value:** paste the **WPL secret** shown in PowerShell from Step 3.
3. Click **Save script properties**.

---

## Step 5 — Test the Google Sheets Connection

In PowerShell:
```powershell
node scripts/verify-gas-webhooks.mjs --env infra/.env
```
Confirm both **OpName** and **WPL** report passed/OK before starting the containers.

---

## Step 6 — Start the App Containers (No-Domain Local Mode)

Run using [`infra/compose.yaml`](infra/compose.yaml) together with [`infra/compose.local.yaml`](infra/compose.local.yaml):

```powershell
podman compose -f infra/compose.yaml -f infra/compose.local.yaml up -d --build
```

*(First launch takes ~3–8 minutes to download base images and build the app. Check everything is running with:)*
```powershell
podman compose -f infra/compose.yaml -f infra/compose.local.yaml ps
```
You should see 4 services: `waha`, `api`, `bot`, and `web`.

---

## Step 7 — Create Your First Admin Account

There is **no built-in default password**. Pick your own strong password (at least **10 characters**) and run:

```powershell
podman compose -f infra/compose.yaml -f infra/compose.local.yaml exec `
  -e SEED_ADMIN_USER=admin `
  -e SEED_ADMIN_NAME="Admin Utama" `
  -e SEED_ADMIN_PASS="YourStrongPassword123!" `
  api node apps/api/dist/cli/seedAdmin.js
```

You should see: `[seed-admin] Created admin user "admin" ...`

---

## Step 8 — Log In, Link WhatsApp QR Code & Add Operators

1. Open Google Chrome or Microsoft Edge on this Windows PC and visit:
   <http://localhost:8080/admin>
2. Sign in with username `admin` and the password from Step 7.
3. **Link the WhatsApp Bot Phone:**
   - Under **Panel Admin — WhatsApp Bot (WAHA)**, click **Tampilkan QR Pairing**.
   - On your bot smartphone, open **WhatsApp → Linked Devices (Perangkat Tertaut) → Link a Device (Tautkan Perangkat)** and scan the QR code.
   - Click **Refresh** until status displays **`Status: WORKING`**.
4. **Whitelist Authorized Operator Phones:**
   - Scroll to **Binding Nomor Operator WhatsApp**.
   - Only phone numbers listed here can operate the WhatsApp bot.
   - Enter the phone number in `628...` format (no `+` or spaces), operator name, role (`teknisi`, `gudang`, `admin`, or `viewer`), check **Opname** / **WPL**, then click **Simpan Binding**.
5. *(Optional)* Below that, create extra web login accounts under **Manajemen Akun Web / PWA**.

---

## Step 9 — Test Everything Live

- **WhatsApp:** From an authorized phone you added in Step 8, send `/menu` to your bot's WhatsApp number.
- **Web App:** Open <http://localhost:8080> to check **Stock Opname** and **WPL Progress**.

---

## Step 10 *(Optional)* — Phone Browser Access Without Buying a Domain

If technicians need to open the Web PWA (or use the camera barcode scanner, which phones require HTTPS for) on their phones without a domain:

1. Start the optional Quick Tunnel service:
   ```powershell
   podman compose -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d
   ```
2. View the temporary `https://...trycloudflare.com` URL from logs:
   ```powershell
   podman compose -f infra/compose.yaml -f infra/compose.local.yaml logs quicktunnel
   ```
3. Open `infra\.env` in Notepad, append that `https://...trycloudflare.com` URL after a comma on `CORS_ORIGIN=`:
   ```text
   CORS_ORIGIN=http://localhost:8080,http://127.0.0.1:8080,https://your-random-url.trycloudflare.com
   ```
4. Apply the updated setting to the API container:
   ```powershell
   podman compose -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d api
   ```

*(If you purchase a domain later and want a permanent `https://opname.yourdomain.com` setup on Linux/Windows, follow [`docs/06-runbook.md`](docs/06-runbook.md).)*

---

## Everyday Commands

### Start Again After a Windows Restart
```powershell
cd D:\MyCode\PKL\Opname\app
podman machine start
podman compose -f infra/compose.yaml -f infra/compose.local.yaml up -d
```

### Stop Safely
```powershell
podman compose -f infra/compose.yaml -f infra/compose.local.yaml down
```

### Back Up Local SQLite Database
Check your API container name (`podman compose -f infra/compose.yaml -f infra/compose.local.yaml ps`, typically `infra-api-1`), then run [`infra/scripts/backup-sqlite.ps1`](infra/scripts/backup-sqlite.ps1):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\backup-sqlite.ps1 -ContainerName infra-api-1
```

---

## Quick Troubleshooting

| Problem | Fix |
| --- | --- |
| Browser cannot reach `http://localhost:8080` | Run `podman compose -f infra/compose.yaml -f infra/compose.local.yaml ps` to verify `web` is running and nothing else on Windows uses port `8080`. |
| Bot ignores WhatsApp messages | Inspect logs (`podman compose -f infra/compose.yaml -f infra/compose.local.yaml logs waha bot`), confirm `Status: WORKING` in `/admin`, and ensure the sender's `628...` number is active in **Binding Nomor Operator WhatsApp**. |
| `crun: controller pids is not available` on `up` | Refresh the Podman WSL VM (`podman machine stop`, `podman machine rm -f`, `podman machine init`, `podman machine start`). |
