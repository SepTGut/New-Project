# Fresh Windows Setup Guide (Docker or Podman · No Domain / No Cloudflare Required)

This reference copy mirrors [`set-up.md`](../set-up.md) inside `docs/`. See [`06-runbook.md`](06-runbook.md) if you later move to a permanent Linux server with a custom domain and Cloudflare Zero Trust Tunnel.

---

## Do You Need Cloudflare or a Domain?

**No — neither a domain nor a Cloudflare account is required.**

| Mode | Needs Domain? | Needs Cloudflare? | WhatsApp Bot (`!cari`, `!opname`, `!lapor`, `!faq`, photo barcode) | Web PWA (`http://...`) |
| --- | --- | --- | --- | --- |
| **1. Local Office PC Only (Default)** | No | No | Works from **any phone anywhere** | Opens on host PC at `http://localhost:8080` |
| **1B. Office Wi-Fi LAN** *(Optional)* | No | No | Works from **any phone anywhere** | Opens on office Wi-Fi (`http://<PC-LAN-IP>:8080`; phone camera barcode scanner blocked on HTTP) |
| **2. Free Temporary HTTPS (`quicktunnel`)** | No | No account needed | Works from **any phone anywhere** | Opens anywhere with phone camera scanner (`https://...trycloudflare.com`, URL changes on restart) |
| **3. Permanent Custom Domain** | Yes | Yes (free Zero Trust) | Works from **any phone anywhere** | Permanent `https://opname.yourcompany.com` ([`06-runbook.md`](06-runbook.md)) |

`waha` initiates outbound connections to WhatsApp servers after QR pairing, so WhatsApp users never connect to your PC IP or need Cloudflare.

---

## Switching Google Apps Script From Personal Account to Office Account

1. **Web App URL behavior:** In Apps Script, a Web App deployment (`/exec`) stays bound to the account that created that deployment when set to `Execute as: Me`. To move execution to your **Office Account**, transfer ownership of both spreadsheets (**OpName** & **WPL/WaBot**) and Drive photo folders (**Opname Foto** & **WPL Foto**) to the Office Account, open a clean browser session signed in **only** as the Office Account, and click **Deploy -> New deployment -> Web app** (`Execute as: Me`, `Who has access: Anyone`). Archive the old personal deployment afterwards — this generates a **new `/exec` URL** for `infra/.env`.
2. **`WEBHOOK_HMAC_SECRET` behavior:** Inside the **same** spreadsheet project, `Script Properties` remain until modified (copied spreadsheets start blank). Rotate both secrets during handover (`infra/scripts/init-env.ps1 -Force`) and paste the new values (`OPNAME_WEBHOOK_SECRET` / `WPL_WEBHOOK_SECRET`) into `WEBHOOK_HMAC_SECRET` on both projects so they match `infra/.env`.
3. **Sync updated `Opname/` files (Phase 7 Print Cards):** Ensure `PrintCard.gs`, `PrintCardDialog.html`, `Menu.gs`, and `Webhook.gs` are pushed (`clasp logout`, `clasp login` with the Office Account, `clasp push --force` inside `Opname/`) before creating the new Web App version.

---

## Step 1 — Install Node.js & Docker Desktop (or Podman Desktop)

### Option A — Docker Desktop
```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Docker.DockerDesktop
```
Open **Docker Desktop** until **Engine running** appears, then verify in **PowerShell**:
```powershell
node --version
docker compose version
```

### Option B — Podman Desktop
```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id RedHat.Podman-Desktop
```
Finish the **Podman Desktop** wizard so `podman-machine-default` is running, then verify:
```powershell
node --version
podman machine list
podman compose version
```
*(In Steps 6–10, replace `docker compose` with `podman compose` if using Podman.)*

---

## Step 2 — Navigate to `app/`
```powershell
cd D:\MyCode\PKL\Opname\app
```

---

## Step 3 — Generate `infra/.env` Automatically
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\init-env.ps1
```
Paste both `/exec` URLs when prompted (pass `-Force` to overwrite/rotate secrets). Keep the two printed secret values (`OPNAME_WEBHOOK_SECRET` and `WPL_WEBHOOK_SECRET`) open.

---

## Step 4 — Paste Exact Secrets Into Google Apps Script (`Script Properties`)
On **both** **OpName** and **WPL (WaBot)** -> **Extensions -> Apps Script -> Project Settings -> Script Properties**:
- Set `WEBHOOK_HMAC_SECRET` to the exact corresponding secret from `infra/.env` (`OPNAME_WEBHOOK_SECRET` for OpName, `WPL_WEBHOOK_SECRET` for WPL). Click **Save script properties**.
*(Need to view them again? Run `Select-String -Path infra\.env -Pattern '_WEBHOOK_SECRET='`.)*

---

## Step 5 — Verify Live GAS Webhooks
```powershell
node scripts/verify-gas-webhooks.mjs --env infra/.env
```
Ensure both **OpName** and **WPL** report OK before starting containers.

---

## Step 6 — Start Containers (`compose.yaml` + `compose.local.yaml`)
```powershell
docker compose -f infra/compose.yaml -f infra/compose.local.yaml up -d --build
docker compose -f infra/compose.yaml -f infra/compose.local.yaml ps
```
All 4 services (`waha`, `api`, `bot`, `web`) should start cleanly.

---

## Step 7 — Create Admin Account
```powershell
docker compose -f infra/compose.yaml -f infra/compose.local.yaml exec `
  -e SEED_ADMIN_USER=admin `
  -e SEED_ADMIN_NAME="Admin Utama" `
  -e SEED_ADMIN_PASS="YourStrongPassword123!" `
  api node apps/api/dist/cli/seedAdmin.js
```

---

## Step 8 — Pair WhatsApp QR, Add Operators & Import FAQ Data
1. Visit <http://localhost:8080/admin> and sign in as `admin`.
2. Click **Tampilkan QR Pairing**, scan with WhatsApp **Linked Devices**, click **Refresh** until **`Status: WORKING`**.
3. Add authorized `628...` operator phones under **Binding Nomor Operator WhatsApp**.
4. Import procurement rows into FAQ via CSV upload in **Admin** or CLI:
   ```powershell
   docker compose -f infra/compose.yaml -f infra/compose.local.yaml cp ..\OLD\ppo\faq.xlsx api:/tmp/faq.xlsx
   docker compose -f infra/compose.yaml -f infra/compose.local.yaml exec api node apps/api/dist/cli/importFaqXlsx.js /tmp/faq.xlsx
   docker compose -f infra/compose.yaml -f infra/compose.local.yaml exec api rm -f /tmp/faq.xlsx
   ```

---

## Step 9 — Smoke Test Live
- WhatsApp: Send `!menu`, `!cari`, `!faq` from a whitelisted operator number.
- Web PWA: Visit <http://localhost:8080> (**Stock Opname**, **Cetak Kartu A4** `/opname/print`, **WPL Progress**, **FAQ** `/faq`).

---

## Step 10 *(Optional)* — Phone Access Without Buying a Domain
- **Office Wi-Fi LAN (HTTP only):** Change `127.0.0.1:8080:8080` -> `0.0.0.0:8080:8080` in [`../infra/compose.local.yaml`](../infra/compose.local.yaml), open TCP port `8080` in Windows Firewall (Private network), append `http://<LAN-IP>:8080` to `CORS_ORIGIN=` in `infra/.env`, then run `docker compose -f infra/compose.yaml -f infra/compose.local.yaml up -d web api`.
- **Free Temporary HTTPS (`quicktunnel`):** Run `docker compose -f infra/compose.yaml -f infra/compose.local.yaml --profile quicktunnel up -d`, read the `https://...trycloudflare.com` URL from `logs quicktunnel`, add it to `CORS_ORIGIN=` in `infra/.env`, and recreate `api`.

---

## Everyday Operations
- **Restart:** `docker compose -f infra/compose.yaml -f infra/compose.local.yaml up -d`
- **Stop:** `docker compose -f infra/compose.yaml -f infra/compose.local.yaml down`
- **Backup SQLite (auto-detects Docker or Podman):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\backup-sqlite.ps1 -ContainerName infra-api-1
  ```
