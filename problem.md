# Production Readiness & Problem Report — Opname, WPL & Unified Bot/PWA

- **Audit Date:** 2026-12-22
- **Repository:** `d:\MyCode\PKL\Opname` (Branch: `alpha`)
- **Status:** 🟡 **Code & Security Ready — Pending Production Cutover**
  - **Code & Automated Tests:** All local unit, integration, monorepo, and dual-channel (WhatsApp + Telegram) tests pass.
  - **Production Deployment (`app/`):** Pending production secret rotation, container deployment, admin seeding, and bot channel onboarding (WhatsApp QR pairing and/or Telegram Bot token + `/start` approval).
  - **Sheet-Native GAS (`Opname/` & `WPL/`):** Ready once local uncommitted edits in `Opname/src/` are committed and pushed via `clasp`.

---

## Verified Local Checks (Passing as of 2026-12-22)

- `node Opname/tests/integration_harness.js Opname/src` — **PASS** (`459 / 459`).
- `node WPL/apps-script/tests/run_tests.js` — **PASS** (`147 / 147`).
- `pnpm test` (in `app/`) — **PASS** (`99 / 99`: `@app/shared` 39, `apps/api` 25, `apps/bot` 20, `apps/web` 15 — including Telegram transport & admin binding tests).
- `node app/scripts/security-audit.mjs` — **7 / 8 PASS** (only flags local `app/infra/.env` created for workspace configuration — expected on a configured host as long as `.env` remains gitignored and excluded from release zips).

---

## Critical / Cutover Blockers (for `app/` Bot + Web/Mobile PWA)

### 1. Local `app/infra/.env` Hygiene & Production Values
- **Location:** `app/infra/.env` (created locally; gitignored; flagged by `node app/scripts/security-audit.mjs` so release bundles stay secret-free)
- **Problem:** A local `.env` file now exists in `app/infra/.env`, which causes `security-audit.mjs` check #2 to report `[FAIL] ... Ditemukan berkas sensitif: infra\.env` when packaging release archives, and its values must be verified/rotated for the production host before go-live.
- **Remediation:**
  1. Ensure `app/infra/.env` holds final production GAS Web App URLs, strong `>= 32`-char secrets, and active bot channel configuration (`WA_ENABLED` / `TELEGRAM_ENABLED` + `TELEGRAM_BOT_TOKEN` if Telegram is enabled).
  2. Never commit `app/infra/.env` or include it in any release zip (`app/infra/scripts/verify-bundle.ps1`).

### 2. Unrotated GAS `WEBHOOK_HMAC_SECRET`
- **Location:** `app/PLAN.md:76-77` (GAS Script Properties on both `Opname` and `WPL` projects)
- **Problem:** Per `app/PLAN.md`, staging/dev `WEBHOOK_HMAC_SECRET` values used during verification must be rotated before production cutover (and re-rotated if transferring ownership to the office Google account).
- **Remediation:**
  1. Generate fresh `>= 32`-char `WEBHOOK_HMAC_SECRET` values for `Opname` and `WPL`.
  2. Save them in each GAS project's **Script Properties** and in `app/infra/.env`.
  3. Verify all 12 live webhook probes pass via `node app/scripts/verify-gas-webhooks.mjs --env app/infra/.env`.

### 3. Production Host Deployment, Admin Seeding & Bot Onboarding Pending
- **Locations:** `app/PLAN.md`, `app/set-up.md`, `app/docs/06-runbook.md`
- **Problem:** The containerized stack (`app/infra/compose.yaml` with optional `waha` profile + `api`, `bot`, `web`, `cloudflared`) is not yet deployed to the production host, no initial admin user is seeded in SQLite, and bot channels (WhatsApp QR pairing and/or Telegram `/start` operator approvals) are not yet activated on the production host.
- **Remediation:**
  1. Start the production stack via Docker/Podman (`app/docs/06-runbook.md` or `app/set-up.md`).
  2. Seed the initial admin account using `pnpm --filter @app/api seed-admin` (reads `SEED_ADMIN_USER` / `SEED_ADMIN_PASS` / `SEED_ADMIN_NAME` or interactive prompt — no default hardcoded password).
  3. Pair the WhatsApp bot number via Web Admin UI (if `WA_ENABLED=true`) and/or approve Telegram operators after they send `/start` to the bot (if `TELEGRAM_ENABLED=true`).

---

## Medium / Uncommitted Code & Sync

### 4. Uncommitted `Opname/src/` & Dual-Channel Telegram Bot Changes on Branch `alpha`
- **Location:** `git status -sb` in `d:\MyCode\PKL\Opname`:
  - `Opname/` GAS & tests: `Opname/.env.example`, `Opname/README.md`, `Opname/src/IdSequence.gs`, `Opname/src/Menu.gs`, `Opname/src/PrintCard.gs`, `Opname/src/PrintCardDialog.html`, `Opname/src/Webhook.gs`, `Opname/tests/integration_harness.js`.
  - `app/` Dual-Channel Telegram Bot & infra: `packages/shared/`, `apps/api/` (including migration `003_telegram_integration.sql`, `telegramBindingRepo.ts`, `telegramAdminClient.ts`, routes & tests), `apps/bot/` (`transport/telegram/`, `views/keyboards.ts`, router/flows/tests), `apps/web/src/views/AdminView.vue`, `infra/` (`compose.yaml`, `compose.local.yaml`, `nginx.conf`, `.env.example`, `init-env.ps1`, `run-demo.ps1`).
- **Problem:** Substantial uncommitted edits exist on `alpha`, and local changes to `Opname/src/` (`IdSequence.gs`, `Menu.gs`, `PrintCard.gs`, `PrintCardDialog.html`, `Webhook.gs`) must be synced to Apps Script so live GAS matches local code.
- **Remediation:**
  1. Review `git diff` and commit the `Opname/` and `app/` changes cleanly on `alpha`.
  2. Run `npx @google/clasp push --force` inside `Opname/Opname/` (and re-deploy Web App version if `Webhook.gs` / UI changed).
  3. If moving to the office Google account, re-deploy both `Opname` and `WPL` Web Apps (`Execute as: Me`, `Who has access: Anyone`) and run `opnameSetup()` / `opnameRunTests()` and `⚡ WPL -> ⚙️ Sistem -> ✅ Setup / Validasi Sheet`.

---

## Low / Housekeeping

### 5. `Opname/tests/integration_harness.js` Fails When Run Without Argument
- **Location:** `Opname/tests/integration_harness.js:218-224`
- **Problem:** Running `node Opname/tests/integration_harness.js` without passing the source directory path fails with `TypeError [ERR_INVALID_ARG_TYPE]` at line 223 because `SRC = process.argv[2]` is `undefined`.
- **Remediation:** Default `SRC` to `path.resolve(__dirname, '../src')` when `process.argv[2]` is omitted.

### 6. Backup Environment File in Workspace Root
- **Location:** `d:\MyCode\PKL\Opname\.env.office-backup` (ignored by `.gitignore:3`)
- **Problem:** Backup `.env` file resides on disk in the repo root. While gitignored, keeping live/backup credentials in a project directory increases accidental leakage risk during zipping or file transfers.
- **Remediation:** Move `.env.office-backup` to an encrypted vault / password manager once cutover is verified, and delete the plain file from the repo root.

---

## Production Go-Live Checklist

- [ ] Review and commit all pending `Opname/` and `app/` (Telegram) changes on branch `alpha`.
- [ ] Push `Opname/src` (`clasp push --force`) and re-deploy Web Apps if needed.
- [ ] Verify/rotate production values in `app/infra/.env` (keeping it gitignored and out of release archives) and configure `WA_ENABLED` / `TELEGRAM_ENABLED`.
- [ ] Rotate `WEBHOOK_HMAC_SECRET` in both `Opname` and `WPL` Script Properties and run `verify-gas-webhooks.mjs --env app/infra/.env` (12/12 pass).
- [ ] Deploy containers (`app/infra/compose.yaml`), seed initial admin (`seed-admin`), pair WhatsApp (if enabled) and/or approve Telegram `/start` users (if enabled).
- [ ] Archive/remove `.env.office-backup` from the workspace root after verification.
