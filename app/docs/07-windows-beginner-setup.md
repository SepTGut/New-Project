# Fresh Windows Setup Guide (No Domain Required)

This step-by-step guide walks you through setting up the **Opname + WPL WhatsApp Bot & Web App** from scratch on a clean **Windows 10 / Windows 11** computer—even if you have **never used containers before** and **do not own a domain name**.

---

## How It Works Without Buying a Domain

- **WhatsApp Bot (`waha` + `bot`):** Does **not** need a domain at all. Once you scan the QR code from your phone, the bot talks directly to WhatsApp servers from your Windows PC. Operators can chat with it from anywhere.
- **Web App (`web` + `api`):** Runs locally at `http://localhost:8080` right in your Windows browser (Chrome / Edge).
- **Optional Phone Browser Access (No Domain Needed):** In **Step 10**, you can turn on Cloudflare's free Quick Tunnel (`trycloudflare.com`) to get a free temporary `https://...` address so phones can open the web app and use the camera barcode scanner outside your PC—still with zero domain purchase or Cloudflare account required.

---

## Before You Start (Check What You Need)

1. A Windows 10 or Windows 11 PC (64-bit) with at least **8 GB RAM** recommended and internet access.
2. This `app` folder downloaded on your PC (for example `D:\MyCode\PKL\Opname\app`).
3. Both existing **Google Sheets Web App URLs** (`.../exec` links from deploying **OpName** and **WPL / WaBot** Google Apps Script projects), plus Editor access to both Google Sheets so you can paste the secret passwords into **Script Properties**.
4. A smartphone with **WhatsApp** installed that will act as the **bot number** (can be a dedicated work phone or spare WhatsApp number).

---

## Step 1 — Install Node.js and Podman on Windows

Open **PowerShell** (click Start → type `PowerShell` → click **Windows PowerShell**) and install both prerequisites:

### Option A — Quick Command Install (`winget`)
Run these two lines one after another:
```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id RedHat.Podman-Desktop
```

### Option B — Manual Installer Download
- **Node.js 24/26 LTS:** Download and run the Windows `.msi` installer from <https://nodejs.org>.
- **Podman Desktop:** Download and run the installer from <https://podman-desktop.io/downloads> (Podman Desktop automatically helps install **Podman CLI** and **WSL2** for Windows).

> **Important (Fresh Windows PCs):** If Windows asks to enable **WSL 2** (Windows Subsystem for Linux) and **restart your PC**, restart Windows, open **Podman Desktop**, and follow its on-screen setup wizard to **Initialize and Start** the Podman Machine.

### Verify & Prepare Podman Machine
Close and reopen **PowerShell**, then run:
```powershell
node --version
podman machine list
```
You should see a machine (usually `podman-machine-default`) marked **Currently running**. If it says stopped, run:
```powershell
podman machine start
```

> **Note if you installed an older Podman VM earlier:** If container startup ever shows an error mentioning `crun: controller pids is not available`, refresh your VM once with:
> ```powershell
> podman machine stop
> podman machine rm -f
> podman machine init
> podman machine start
> ```

---

## Step 2 — Open PowerShell Inside the `app` Folder

1. In PowerShell, go to the `app` directory (adjust the path if yours is in a different folder):
   ```powershell
   cd D:\MyCode\PKL\Opname\app
   ```
2. Install project packages (only needed if you want to run local test/verification tools; container builds also handle this automatically):
   ```powershell
   corepack enable
   pnpm install
   ```
   *(If `pnpm` is not enabled via corepack, install it once with `npm install -g pnpm@10.34.10`.)*

---

## Step 3 — Generate Your Secret Configuration Automatically (`infra/.env`)

Instead of editing configuration files or generating long random passwords by hand, run the helper script:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\init-env.ps1
```

The script will ask you for two links:
1. **Paste your OpName Web App `/exec` URL** (`https://script.google.com/macros/s/.../exec`) and press **Enter**.
2. **Paste your WPL (WaBot) Web App `/exec` URL** (`https://script.google.com/macros/s/.../exec`) and press **Enter**.

What this creates:
- It saves a ready-to-use `infra\.env` file with 7 brand-new random 64-character security keys.
- On screen, it prints **two secret codes**: one for **OpName** and one for **WPL**. **Leave this PowerShell window open** so you can copy those two codes in the next step!

*(Never share `infra\.env` with anyone or upload it to GitHub.)*

---

## Step 4 — Paste the Two Secrets Into Google Apps Script

Your Windows PC and Google Sheets prove their identity to each other using those two secret codes.

### For the OpName Spreadsheet:
1. Open your **OpName** Google Sheet in a browser.
2. Top menu → **Extensions** → **Apps Script**.
3. Left sidebar → click the **gear icon (Project Settings)**.
4. Scroll down to **Script Properties** → click **Edit script properties** (or **Add script property**).
5. Create or update the property:
   - **Property:** `WEBHOOK_HMAC_SECRET`
   - **Value:** paste the **OpName secret** printed in PowerShell from Step 3.
6. Click **Save script properties**.

### For the WPL (WaBot) Spreadsheet:
1. Open your **WPL / WaBot** Google Sheet.
2. Top menu → **Extensions** → **Apps Script** → **Project Settings (gear icon)**.
3. Under **Script Properties**, set:
   - **Property:** `WEBHOOK_HMAC_SECRET`
   - **Value:** paste the **WPL secret** printed in PowerShell from Step 3.
4. Click **Save script properties**.

---

## Step 5 — Test the Google Sheets Connection

Back in PowerShell inside `D:\MyCode\PKL\Opname\app`, run:

```powershell
node scripts/verify-gas-webhooks.mjs --env infra/.env
```

Confirm you see **PASS / OK** checks for both **OpName** and **WPL** before continuing. If it says signature mismatch, double-check you pasted the matching secret into the right Google Sheet without extra spaces.

---

## Step 6 — Start the App Containers (Local No-Domain Mode)

Because we are running locally on Windows without a domain name, we combine `compose.yaml` with `compose.local.yaml`:

```powershell
podman compose -f infra/compose.yaml -f infra/compose.local.yaml up -d --build
```

> **Wait patiently on the very first run (about 3–8 minutes):** Podman downloads the base container images and builds the API, WhatsApp Bot, and Web App.

When finished, check that the 4 services (`waha`, `api`, `bot`, `web`) are running:
```powershell
podman compose -f infra/compose.yaml -f infra/compose.local.yaml ps
```

---

## Step 7 — Create Your First Admin Login Account

For security, there is **no built-in default admin password**. Pick a strong password (at least **10 characters**) and run this command in PowerShell (change `YourStrongPassword123!` to your own password):

```powershell
podman compose -f infra/compose.yaml -f infra/compose.local.yaml exec `
  -e SEED_ADMIN_USER=admin `
  -e SEED_ADMIN_NAME="Admin Utama" `
  -e SEED_ADMIN_PASS="YourStrongPassword123!" `
  api node apps/api/dist/cli/seedAdmin.js
```

You should see: `[seed-admin] Created admin user "admin" ...`

---

## Step 8 — Log In, Pair WhatsApp QR Code & Add Operators

1. Open **Google Chrome** or **Microsoft Edge** on the same Windows PC and go to:
   <http://localhost:8080/admin>
2. Sign in with:
   - **Username:** `admin`
   - **Password:** the password you set in Step 7.
3. **Link Your WhatsApp Bot Phone:**
   - Look at the top panel (**Panel Admin — WhatsApp Bot (WAHA)**).
   - Click **Tampilkan QR Pairing**.
   - On your bot smartphone, open **WhatsApp → Linked Devices (Perangkat Tertaut) → Link a Device (Tautkan Perangkat)** and scan the QR code shown on your screen.
   - Click **Refresh** — the badge should turn green and read **`Status: WORKING`**.
4. **Authorize Operator Phone Numbers (Security Whitelist):**
   - Scroll down to **Binding Nomor Operator WhatsApp**.
   - Only phone numbers added here are allowed to use the WhatsApp bot!
   - Enter:
     - **Phone number** starting with country code, no `+` or spaces (e.g., `6281234567890`)
     - **Operator Name** (e.g., `Budi Teknisi`)
     - **Role** (`teknisi`, `gudang`, `admin`, or `viewer`)
     - Check **Opname** and/or **WPL** access boxes
   - Click **Simpan Binding**.
5. *(Optional)* Below that, in **Manajemen Akun Web / PWA**, you can also create separate login accounts for staff who will open the web app.

---

## Step 9 — Test Everything Live

1. **Test the WhatsApp Bot:** From one of the authorized operator phones you added in Step 8, send `/menu` to the bot's WhatsApp number. The bot should reply with the interactive Stock Opname & WPL menu.
2. **Test the Web Companion:** Visit <http://localhost:8080>, open **Stock Opname** and **WPL Progress**, and verify your real Google Sheet data appears.

---

## Step 10 (Optional) — Open From Phones Anywhere Without Buying a Domain

`http://localhost:8080` works only on the Windows PC itself. If you want field staff to open the **Web PWA on their phones** (including **camera barcode scanning**, which phones require HTTPS for) without buying a domain:

1. Start the optional **Quick Tunnel** profile:
   ```powershell
   podman compose -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d
   ```
2. Find your free temporary HTTPS link in the tunnel logs:
   ```powershell
   podman compose -f infra/compose.yaml -f infra/compose.local.yaml logs quicktunnel
   ```
   Look for a line showing a link like `https://some-random-words.trycloudflare.com`.
3. **Allow that URL in `CORS_ORIGIN` so logins work:**
   - Open `infra\.env` in Notepad.
   - Add the link at the end of `CORS_ORIGIN=` separated by a comma, e.g.:
     ```text
     CORS_ORIGIN=http://localhost:8080,http://127.0.0.1:8080,https://some-random-words.trycloudflare.com
     ```
   - Restart the `api` container to apply it:
     ```powershell
     podman compose -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d api
     ```
4. Share that `https://...trycloudflare.com` link with your operators! *(Note: Quick Tunnel URLs change if the `quicktunnel` container restarts. If you ever buy a real domain later, switch back to [`docs/06-runbook.md`](06-runbook.md).)*

---

## Everyday Usage & Maintenance

### After Restarting Windows
If the app stops after a Windows reboot, open PowerShell in `D:\MyCode\PKL\Opname\app` and run:
```powershell
podman machine start
podman compose -f infra/compose.yaml -f infra/compose.local.yaml up -d
```

### Stop the App Cleanly
```powershell
podman compose -f infra/compose.yaml -f infra/compose.local.yaml down
```
*(Your user accounts, WhatsApp pairing session, and SQLite database stay safely saved inside Podman volumes.)*

### Back Up Your Local Database Anytime
Check your API container name with `podman compose -f infra/compose.yaml -f infra/compose.local.yaml ps` (usually `infra-api-1`), then run:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\backup-sqlite.ps1 -ContainerName infra-api-1
```
Backups are stored inside `backups\` and older snapshots past 14 days are cleaned up automatically.

---

## Quick Troubleshooting

| Problem | What to Check |
| --- | --- |
| Browser cannot open `http://localhost:8080` | Run `podman compose -f infra/compose.yaml -f infra/compose.local.yaml ps` and verify `web` shows `Up`. Check that no other program on Windows is already using port `8080`. |
| Login fails right after creating admin | Make sure you are opening `http://localhost:8080` (or your `trycloudflare.com` link listed in `CORS_ORIGIN`), not an unconfigured LAN IP. |
| WhatsApp QR button says unavailable or bot does not reply | In PowerShell check logs with `podman compose -f infra/compose.yaml -f infra/compose.local.yaml logs waha bot`. Make sure the operator's number in **Binding Nomor Operator WhatsApp** starts with `628...` and **Aktif** is enabled. |
| `podman compose up` fails with `crun: controller pids is not available` | Your Podman WSL VM needs a one-time refresh (`podman machine stop`, `podman machine rm -f`, `podman machine init`, `podman machine start`) as shown in Step 1. |
