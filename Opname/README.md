# Opname — Sheet-Native Stock In/Out

Google Apps Script backend for recording warehouse stock movements (in / out /
correction) directly from Google Sheets. **No web app, no external server.**

- Spreadsheet: [`OpName`](https://docs.google.com/spreadsheets/d/1eBnKw6JZKfa9UbncITRow1vn6qcAYsPzeamFezDrU6s/edit)
- Script ID: `1Eokj-PrYT1tXshQznLV4Qpc6PMEpnfqkfXG-RFk99ZIvfwENGG0SEkg9` (container-bound)
- Version: 1.0.0
- Flow Diagrams (Obsidian / Mermaid): [`FLOW_DIAGRAMS.md`](FLOW_DIAGRAMS.md)

---

## How it works

Two tabs, one ledger each:

| Tab | Role |
|---|---|
| `Main-Interface` | One row per item. Current qty, status, last update, who did it. **Sorted**, `No` renumbered `1..N`. |
| `Log-Interface` | Append-only history. Every movement is a new row. **Never sorted, never rewritten.** |

A movement updates both tabs inside one `LockService` critical section, so they
can never disagree.

Both tabs share the same geometry:

```
row 1-2   title banner      (merged A1:L2)                         never written
row 3-4   FIND box          (A3:C4 label, D3:E4 input, F3:F4 btn)   never written
row 5     header row
row 6+    data
```

---

## Two ways to enter data

### 1. Type directly into the sheet

Click the first empty row of `Main-Interface` (row 6 or below) and just type:

| Column | Fill in yourself | Auto-filled as you type |
|---|---|---|
| A `No` | — | ✅ display ordinal |
| B `Id` | ❌ **never — script owns it** | ✅ **immediately** |
| C `Lokasi` | ✅ **required** | |
| D `Kode Material` | optional (defaults to `-`) | ✅ default |
| E `Spesification` | ✅ **required** | |
| F `Status` | optional | ✅ computed |
| G `Qty` | optional (defaults to 0) | |
| H `UoM` | optional (defaults to `Pcs`) | ✅ default |
| I `Description` | optional | |
| J `Latest Update` | — | ✅ **immediately** |
| K `By` | ✅ **you fill this in** | ❌ **never** |
| L `Foto` | optional (paste a Drive link) | |

**`Id`, `No` and `Latest Update` appear the moment you type** — you do not wait
for anything.

---

## Item Id (column B) — the primary key

Five digits, `00000`–`99999`, **100 000 items**, stored as text so leading zeros
survive and the column sorts correctly.

**Id replaces the old identity.** Previously an item was identified by
`Lokasi` + `Kode Material` + `Spesification`. That could not distinguish two
separate items on the same shelf with the same name — a real situation, e.g. two
boxes of the same connector. Now every row has a unique Id, and an item can be
renamed or moved without losing its history.

Consequences you will notice:

- **Duplicate names are allowed.** Two identical rows are two items with
  different Ids. The old "duplicate item rejected" error is gone by design.
- **Search by Id works**, padded or not: `00042` and `42` both find the item, and
  an exact Id match always wins over a name match.
- **The Log copies the item's Id**, so filtering Log by Id gives that one
  physical item's complete ledger.
- **You cannot type an Id.** The script allocates it; edits to column B are
  ignored so a typo can never break the key the Log points at.

**Ids are never recycled.** The allocator uses a monotonic counter (kept in Script
Properties), not "highest in sheet + 1". Deleting the newest item does *not* free
its Id for the next item — otherwise an old Log row reading `id 00042, Remove -5`
could suddenly describe a different physical object. Gaps after deletions are
intended.

When every Id is used, creation fails with an explicit error rather than silently
reusing one.

### Id tools

| Menu item | Does |
|---|---|
| 🔢 **Isi Id yang Kosong** | Assigns Ids to rows that lack one (typed before this feature, or pasted in). Writes each Id straight into its own cell — it does not reorder or rewrite the sheet. |
| 🔍 **Status Id Item** | Reports total / with-Id / missing / duplicate, the last Id issued, and remaining capacity. |

A **duplicate Id** (only possible by hand-editing or a bad paste) is *detected and
reported*, never auto-resolved — deciding which row is the real one is a human
call.

```js
opnameBackfillIds()
opnameInspectIds()
```

---

## Trying it out with sample data

`⚡ Opname ▸ Sistem` has three dummy-data actions:

| Menu item | Does |
|---|---|
| 🎲 **Buat Data Dummy** | Asks how many items, then appends realistic samples drawn from your real inventory (JST connectors, WAGO, MCB, bearings…). Optionally also creates a few stock movements so the Log has content. |
| 🔍 **Lihat Data Dummy** | Reports how many dummy rows exist and in which batches. Changes nothing. |
| 🗑️ **Hapus Data Dummy** | Lists what it will delete, asks, then removes only dummy rows. |

Three safety rules, because "generate dummy data" is one keystroke away from
"destroy my real data":

1. **Generate is additive.** It appends below the real data and never rewrites,
   clears, or reorders anything already there.
2. **Every row is marked.** Each generated row's `Description` carries a
   `[DUMMY-XXXXXXXX]` token, and its Log rows are labelled `(dummy)`. Removal
   targets the marker, never the position — so it cannot delete a real item even
   if rows moved.
3. **Removal asks first** and shows exactly what will be deleted.

Generating twice is safe: existing identities are skipped, so you get the next
unused items instead of duplicates. The Log is deliberately **not** truncated by
removal — it is an append-only audit trail, and dummy entries are identifiable by
their marker.

```js
opnameGenerateDummy(20, {withMovements: true, by: 'Guntur'})
opnameInspectDummy()
opnameRemoveDummy({all: true})            // or {marker: 'DUMMY-XXXXXXXX'}
```

### Why typing does not re-sort while you type

This is the one genuinely tricky part, and it was worth designing carefully.

Typing a row is five or six separate edits. If the sheet re-sorted after each
keystroke, **the row you are typing would jump to a new position mid-word** and
your next keystroke would land on a different item.

So:

1. **Each keystroke only stamps** the row (No, Latest Update, Status, UoM, By).
   Nothing is reordered, so the cursor never moves.
2. **"Is this row new?" is tracked explicitly**, not inferred from a blank field —
   because there is no blank field any more. A row number is recorded in a
   pending-creation set on the first keystroke and cleared once the creation has
   been written to the Log.

   This matters more than it looks. The set is keyed by **row number, not by
   identity**, because you type `Lokasi` before `Spesification` — the identity key
   changes mid-entry, so an identity-keyed set would lose track of the row. And a
   row only counts as "existing" once it is **complete** (`Lokasi` +
   `Spesification`); without that rule, typing `Qty` on a half-filled row would be
   logged as a change to an item that never existed.

   Both of those were caught by the integration harness, not by reasoning.
3. **Sorting happens only at safe moments** — a menu action, or opening the
   dialog — where no cursor is mid-entry. A paste also sorts immediately, because
   pasting means you are done.

So your typed row stays put while you work, and the sheet tidies itself the next
time you open the dialog or run 🔃 Urutkan.

### 2. Use the dialog / menu

`⚡ Opname ▸ 🔎 Cari / Opname Item` opens the guided dialog. Every menu action
also finishes any half-typed rows first, so what you see is always accurate.

Turn typing on/off any time:
`⚡ Opname ▸ Sistem ▸ ⌨️ Input Manual: Aktif/Nonaktif`

You can also **paste many rows at once** — a bulk paste is detected and handled
in one pass. An item needs **`Lokasi` + `Spesification`**; anything less is kept
in place so you can finish it, but is not counted as an item.

---

## Search

Three matching layers, in decreasing order of confidence:

| Layer | Matches | Example |
|---|---|---|
| 1. **Exact Id / No** | the primary key, always exactly one result | `00042` → that item, nothing else |
| 2. **Tokens** | every query token present, order-independent | `abb relay` → Relay ABB |
| 3. **Compact** | punctuation-blind | `bearing6204` → Bearing 6204 ZZ |
| 3. **Fuzzy** | typos and abbreviations | `wgo` → Wago · `relai` → Relay · `rely abb` → Relay ABB |

**Exact Id is exclusive.** Searching `00042` returns one row even though `00004`
is one edit away — the primary key beats fuzzy matching, always.

**Where this came from.** The compact form, Dice-coefficient similarity, fuzzy
budget, and zero-padding strip are ported from
`KPM&LineFeeding_scirpt/gas/SearchBar.gs`, which was tuned against real operator
input.

**Two deliberate improvements over KPM:**

1. **Fuzzy compares words, not whole cells.** KPM compares the query against the
   entire compacted cell, so `"Wago 769-413"` becomes `"wago769413"` and a
   three-letter query is swamped: `Dice("wgo","wago769413") = 0.18`. Comparing
   against the individual word `"wago"` is what the operator actually means.
2. **Bounded Levenshtein as a fallback.** Bigram Dice structurally cannot recover
   a deleted middle letter in a short word: `"wgo"` has bigrams `[wg,go]` and
   `"wago"` has `[wa,ag,go]` — one shared, so Dice = 0.4, under the 0.6 gate. A
   bounded edit-distance check catches it. Dice still runs first (one pass,
   tolerates transposition); Levenshtein only runs on candidates Dice failed.

**Not ported, on purpose:** the client-side index, CacheService chunking, and
hybrid client/server mode. Those keep a 28-column monitor sheet with thousands of
rows responsive inside a dialog. This sheet holds tens to hundreds of items, where
a linear scan is single-digit milliseconds.

### Is indexing worth it here?

Measured, not assumed — `node tests/search_bench.js src`:

| Items | Linear scan | Id binary search | Prefix index | Token index |
|---|---|---|---|---|
| 50 | 2.1 ms | 1.8 ms | 1.4 ms | 1.1 ms |
| 500 | 22 ms | 20 ms | 2.5 ms | 12 ms |
| 5,000 | 203 ms | 167 ms | 15 ms | 79 ms |

Top-hit accuracy: **100 %** for every strategy at every size.

The honest reading:

- **Indexes only pay off past ~1,000 items.** At your real scale the linear scan
  is already single-digit milliseconds; an index would add complexity for no
  perceptible gain.
- **Every index must be invalidated on write.** An index is correct only for the
  exact sheet contents it was built from. Your sheet changes on every keystroke
  through `onEdit`, so a naive index is stale immediately. KPM solves this with a
  generation counter in Document Properties — that is the real cost.
- **Sorting by Id does not help name search.** Binary search works when the sort
  key is the query key. Your sheet sorts by name (SPEC) or by Id (INSERTION); a
  name query can binary-search neither.

**If the item count ever crosses ~1,000**, port KPM's cached token index with
generation-counter invalidation. `tests/search_bench.js` is there to re-measure
before making that call.

---

## Quantity input grammar

One text field accepts all three actions:

| Typed | Meaning | Log column H |
|---|---|---|
| `+3` | add 3 | `Add +3` |
| `-2` | remove 2 | `Remove -2` |
| `50` | set absolute to 50 | `Change set 50` |
| `set 50`, `= 50` | also absolute | `Change set 50` |
| `abc` | rejected | — |

A bare number is **always** an absolute set, because that is what a physical
count produces. Only a leading `+` or `-` requests a delta.

Result clamps at **0** — stock never goes negative, and clamping is reported
rather than silently swallowed. The Log records the *actual* delta, so a clamped
removal reads `Remove 0`, not a claim of five.

### Status

| Value | Rule |
|---|---|
| `empty` | qty = 0 |
| `low` | 1 – 9 |
| `good` | ≥ 10 |
| `bad` | **manual flag only** — physically damaged. Wins over any qty, survives qty changes until explicitly cleared. |

Threshold lives in `LOW_THRESHOLD` (`Config.gs`).

### Item identity

**`Id` (column B)** — the 5-digit primary key. See the Id section above.

`Lokasi` + `Kode Material` + `Spesification` are still stored and still copied
into the Log as readable text snapshots, but they no longer identify a row. Two
items may share all three.

The Log stores those fields as **text snapshots**, not row references. That is
what makes re-sorting `Main-Interface` safe.

### Sorting

`MAIN_SORT_MODE` Script Property:

- `SPEC` (default) — A–Z by `Spesification`, tie-break `Lokasi`, then `Id`
- `INSERTION` — ascending `Id`, which is creation order (ids are monotonic)

`Id` is the final tie-break in both modes, so equal names never swap places
between runs.

Change it without touching code:

```js
opnameSetSortMode('INSERTION')   // then run opnameSortMain()
```

---

## Install / update

```bash
cd D:\MyCode\PKL\Opname\Opname
clasp push --force
```

Then open the spreadsheet and **reload the tab**. A `⚡ Opname` menu appears.

### First run

1. `⚡ Opname ▸ Sistem ▸ ✅ Setup / Validasi Sheet` — validates headers, creates
   the Drive photo folder, reports problems. Read-only by default.
2. `⚡ Opname ▸ Sistem ▸ 🧪 Jalankan Tes` — runs the full test suite.

If headers are reported wrong, repair them explicitly:

```js
opnameSetup(true)
```

---

## Menu

```
⚡ Opname
  ├ 🔎 Cari / Opname Item          opnameOpenDialog
  ├ 📦 Pergerakan Stok
  │   ├ ➕ Stok Masuk              opnameAddStock
  │   ├ ➖ Stok Keluar             opnameRemoveStock
  │   ├ ✏️ Set Qty (Koreksi)       opnameSetQty
  │   └ 🔎 Cari Item (kotak FIND)  opnameFind
  ├ 📋 Data Item
  │   ├ ➕ Tambah Item Baru          opnameAddItem
  │   ├ 🏷️ Cetak Kartu Material (4/A4) opnamePrintCards
  │   ├ 🔢 Isi Id yang Kosong        opnameBackfillIds
  │   ├ 🔍 Status Id Item            opnameInspectIds
  │   ├ 🔄 Reset Counter Id (00000)  opnameResetIdCounterPrompt
  │   ├ ✨ Format & Rapikan Sheet    opnameFormat
  │   ├ 🔃 Urutkan Main-Interface    opnameSortMain
  │   ├ 🔄 Hitung Ulang Status       opnameRefreshStatus
  │   ├ ✅ Rapikan Baris Manual      opnameFlushManualEdits
  │   └ 📜 Lihat Log                 opnameShowLog
  └ ⚙️ Sistem
      ├ ✅ Setup / Validasi          opnameSetup
      ├ 📁 Cek Folder Foto           opnameShowPhotoFolder
      ├ ⌨️ Input Manual              opnameToggleManualEdit
      ├ 🔴 𝗗𝗔𝗡𝗚𝗘𝗥 · 🎲 Buat Data Dummy   opnameGenerateDummyPrompt
      ├ 🔴 𝗗𝗔𝗡𝗚𝗘𝗥 · 🔍 Lihat Data Dummy  opnameInspectDummy
      ├ 🔴 𝗗𝗔𝗡𝗚𝗘𝗥 · 🗑️ Hapus Data Dummy  opnameRemoveDummyPrompt
      ├ 🔴 𝗗𝗔𝗡𝗚𝗘𝗥 · 🧪 Jalankan Tes      opnameRunTests
      └ ℹ️ Tentang Sistem & Developer  opnameAbout
```

Every entry is a **plain global function with no required arguments**, so you can
re-home any of them onto your own drawing/image button:
*Insert ▸ Drawing ▸ ⋮ ▸ Assign script* → type the function name.

The `🔍` shape sitting on `F3:F4` of both tabs can be assigned `opnameFind` to
search whatever is typed in the `FIND :` input (`D3:E4`).

### Drawing block assignments

| Block | Function | Action |
|---|---|---|
| **Add** | `opnameAddStock` | Opens the Opname modal pre-selected to **Masuk (`+`)** |
| **Remove** | `opnameRemoveStock` | Opens the Opname modal pre-selected to **Keluar (`-`)** |
| **Change** | `opnameSetQty` | Opens the Opname modal pre-selected to **Set Qty** |
| **New** | `opnameAddItem` | Opens the Opname modal in **Item Baru** mode |
| **Search** | `opnameFind` | Reads `D3:E4` (`FIND :`) and jumps to or picks the match *(or use `opnameOpenDialog` to open the modal directly)* |
| **Format** | `opnameFormat` | Tidies manual rows, backfills Ids, refreshes status, sorts, renumbers, and formats data rows (`row 6+`) |

---

## Public functions

All safe to call from a menu, a drawing, or the editor's Run button.

| Function | Purpose |
|---|---|
| `opnameOpenDialog()` | Main dialog: search + move stock |
| `opnameAddItem()` | No args → opens the new-item form |
| `opnameAddStock()` / `opnameRemoveStock()` / `opnameSetQty()` | Opens the Opname modal pre-selected to `ADD` / `REMOVE` / `SET` mode |
| `opnameFind()` | Reads the `FIND :` box, jumps to the match |
| `opnameFormat()` | Tidies manual edits, backfills Ids, refreshes statuses, sorts, renumbers, and applies safe data-row formatting |
| `opnameSortMain()` | Re-sort Main per `MAIN_SORT_MODE` |
| `opnameRefreshStatus()` | Recompute status, preserving `bad` |
| `opnameSetBadFlag({key, by, bad})` | Set/clear the damaged flag |
| `opnameBackfillIds()` | Assign Ids to rows that lack one |
| `opnameInspectIds()` | Report Id health |
| `opnameResetIdCounter()` / `opnameResetIdCounterPrompt()` | Reset Id counter to `00000` (strictly requires both `Main-Interface` and `Log-Interface` to be empty from row 6 down) |
| `opnamePrintCards()` / `opnameBuildPrintCardsData()` | Open / build 4-per-A4 Material T-Cards with offline Code128B SVGs and company Print Logo |
| `opnameGenerateDummy(count, opts)` | Generate sample rows |
| `opnameInspectDummy()` | Report existing dummy rows |
| `opnameRemoveDummy({all|marker})` | Remove sample rows |
| `opnameFlushManualEdits()` | Force the tidy pass on manually typed rows |
| `opnameSetManualEdit(bool)` | Turn sheet typing on/off |
| `opnameSetLogManualQty(bool)` | Whether manual qty edits are logged |
| `opnameToggleManualEdit()` | Menu confirmation wrapper |
| `opnameShowLog()` | Read-only log viewer |
| `opnameSetup(repair?)` | Validate (+ optional header repair) |
| `opnameShowPhotoFolder()` | Show/open the Drive folder |
| `opnameSetSortMode(mode)` | `SPEC` or `INSERTION` |
| `opnameClearRecentOperators()` | Wipe the remembered-name list |
| `opnameAbout()` / `openAboutDialog()` | KPM-style About dialog (digital seal, cached school logo, Script Properties overrides) |
| `opnameRunTests()` / `opnameRunPureTests()` | Test suites |

`onEdit(e)` is the simple trigger that powers manual typing. It is bound
automatically — **you do not need to install it**.

The dialog talks to the server through `api*` bridge functions only
(`apiSearch`, `apiApplyMovement`, `apiAddItem`, `apiSetBadFlag`, `apiGetItem`,
`apiListItems`, `apiRememberOperator`, `apiSortMain`, `apiRefreshStatus`).

---

## API Readiness & Phase 1 Webhook Setup (for `app/` — WAHA + PWA)

`Opname/` now includes the authenticated **Phase 1 HTTP Webhook bridge** (`src/Webhook.gs` + `"webapp"` block in `src/appsscript.json` + local contract tests) pushed to Google Apps Script, ready for [`app/`](../app/README.md) (**WAHA `GOWS` WhatsApp Bot + Vue 3 PWA**) once `WEBHOOK_HMAC_SECRET` is configured and Web App deployment is created in the browser.

### Phase 1 Component Status

| Area | Status in `Opname/` | Implementation Details |
|---|---|---|
| **Core stock & query functions** | ✅ **Ready** | `opnameSearchItems`, `apiSearch`, `apiListItems`, `apiGetItem`, `opnameGetLogEntries`, `applyMovementToItem_`, `addItemCore_`, `opnameSetBadFlag`, `apiRememberOperator`, `opnameSortMain`, `opnameRefreshStatus`. |
| **HTTP endpoint (`src/Webhook.gs`)** | ✅ **Implemented & Pushed** | `doPost(e)` + minimal status `doGet(e)` verifying JSON-body **HMAC-SHA256** (`ts`, `nonce` `CacheService`, constant-time `sig`), normalizing `{ success, data, error }` → `{ ok, data, error, meta }`, and blocking setup/format/test functions (`ACTION_FORBIDDEN`). |
| **Explicit integrity check (`About.gs`)** | ✅ **Implemented & Tested** | `Webhook.gs` explicitly enforces `verifyAppSignature()` before dispatching any action. |
| **Manual-edit flush** | ✅ **Implemented** | `Webhook.gs` calls `flushPendingEdit_()` before read/write actions (`list`, `get`, `search`, `logs`, `apply`, `add`, `setBad`, `sort`, `refreshStatus`). |
| **Health & log routes** | ✅ **Implemented & Tested** | `opname.logs` → `opnameGetLogEntries(limit)` and `opname.health` probe (`inspectSchema_()`, item count, `getSortMode_()`, `describePhotoFolder_()`, `ABOUT_CONFIG`). |
| **Secret & manifest setup** | ⏳ **Browser deploy pending** | `PROP_WEBHOOK_SECRET = 'WEBHOOK_HMAC_SECRET'` (`Config.gs` & `.env.example`) and `"webapp"` block (`USER_DEPLOYING` + `ANYONE_ANONYMOUS`, preserving `spreadsheets.currentonly`) are pushed; owner only needs to set Script Property and deploy `/exec`. |
| **Webhook contract tests** | ✅ **Passing in `integration_harness.js`** | Tested HMAC valid/invalid, expired timestamp, nonce replay, `verifyAppSignature()` tamper lock, `opname.logs`, `opname.add`/`apply`/`DUPLICATE_TXN`/`setBad`, and `ACTION_FORBIDDEN`. |

### Remaining Browser Setup Steps
1. In Google Apps Script (**Project Settings ▸ Script Properties**), set `WEBHOOK_HMAC_SECRET` (64 random hex chars matching `OPNAME_WEBHOOK_SECRET` in `app/.env`).
2. Click **Deploy ▸ New deployment ▸ Web app** (`Execute as: Me`, `Who has access: Anyone`) and paste the `/exec` URL into `OPNAME_GAS_EXEC_URL`.
3. Verify live with `node ../app/scripts/verify-gas-webhooks.mjs`.

---

## Configuration (Script Properties)

Because this is a standalone Google Apps Script project, runtime overrides live
in **Apps Script Editor ▸ Project Settings ▸ Script Properties** rather than a
runtime `.env` file. See [`.env.example`](.env.example) for the documented keys:

| Key | Default | Purpose |
|---|---|---|
| `ABOUT_LOGO_ID` / `OPNAME_ABOUT_LOGO_ID` | `ABOUT_CONFIG.LOGO_ID` | **Logo #1 (About Me / School):** Drive file ID for the SMKN 1 school logo in `AboutDialog` (`PASTE_YOUR_ABOUT_LOGO_FILE_ID_HERE` is ignored) |
| `PRINT_LOGO_ID` / `OPNAME_LOGO_ID` / `KPM_LOGO_ID` | Embedded REKA INKA Group PNG | **Logo #2 (Print Card / Company):** Drive file ID for the company logo on 4/A4 Material T-Cards (`PASTE_YOUR_LOGO_FILE_ID_HERE` is ignored; never falls back to Logo #1) |
| `APP_VERSION` | `1.0.0` | Display version string in the About dialog |
| `PHOTO_FOLDER_ID` | auto-created `Opname Foto` | Drive folder ID for opname evidence photos |
| `MAIN_SORT_MODE` | `SPEC` | `SPEC` (A–Z) or `INSERTION` (ascending `Id`) |
| `MANUAL_EDIT_ENABLED` | `true` | Enable/disable direct typing via `onEdit` |
| `LOG_MANUAL_QTY_EDITS` | `true` | Log direct Qty edits in `Main-Interface` |
| `WEBHOOK_HMAC_SECRET` | `""` (required for `app/`) | 64-char hex HMAC secret for signed HTTP calls via `Webhook.gs` |

If you edit author/institution metadata in `ABOUT_CONFIG` (`src/About.gs`),
regenerate the SHA-256 integrity seal before pushing:

```bash
node scripts/seal_integrity.mjs
```

---

## Source layout

```
Opname/
├── .clasp.json
├── .claspignore
├── .env.example                 documented Script Properties keys
├── scripts/
│   └── seal_integrity.mjs       regenerates SHA-256 metadata seal in About.gs
├── tests/
│   ├── integration_harness.js   Node harness against a fake 12-column workbook
│   └── search_bench.js          search strategy benchmark
└── src/
    ├── appsscript.json          timeZone Asia/Jakarta, V8, drive.file, webapp block (HMAC-protected)
    ├── Config.gs                constants, column maps, dialog dimensions, property helpers
    ├── About.gs                 ABOUT_CONFIG, SHA-256 seal, cached logo loader, opnameAbout
    ├── Util.gs                  parsing, sanitising, timestamps, envelopes
    ├── Schema.gs                sheet resolution, header validation, block reads
    ├── Repository.gs            batched writes, locking, log append
    ├── Status.gs                status derivation, sorting, renumbering
    ├── Idempotency.gs           replay protection, recent operator names
    ├── Log.gs                   log entry construction, log viewer
    ├── Search.gs                scoring and matching
    ├── Photo.gs                 Drive folder, upload, sharing
    ├── Opname.gs                core mutations + modal triggers (Add/Remove/Set/New)
    ├── ManualEdit.gs            onEdit: typing items directly into the sheet
    ├── IdSequence.gs            Id allocation, backfill, clean-sheet reset to 00000, duplicate detection
    ├── DummyData.gs             sample-data generator, inspector, remover
    ├── PrintCard.gs             4/A4 Code128B material cards & company Print Logo #2 loader
    ├── Dialogs.gs               dialog openers + client RPC bridge
    ├── Webhook.gs               HMAC-SHA256 authenticated JSON Web App bridge (`app/` Phase 1)
    ├── Menu.gs                  onOpen
    ├── Format.gs                opnameFormat (tidy, sort, safe data-row formatting)
    ├── Setup.gs                 validation and bootstrap
    ├── Tests.gs                 pure + live test suites
    ├── OpnameDialog.html        main UI (Warm Stone & Ivory, true-black text)
    ├── LogDialog.html           log viewer UI
    ├── PrintCardDialog.html     4/A4 T-card print preview UI
    ├── AboutDialog.html         KPM-style about card
    └── Styles.html              shared Warm Stone & Ivory CSS fragment (true-black text)
```

---

## Design decisions worth knowing

**Why bound, not `openById`.** The script is container-bound, so
`getActiveSpreadsheet()` is correct. `openById()` forces Google's OAuth static
analyser to demand the broad `spreadsheets` scope, which can silently break
authorisation.

**Why no `webapp` block in `v1.0.0` (and how `app/` Phase 1 adds it safely).** A
sheet-native bound script needs no web app on its own — leaving out `webapp`
keeps the deployment surface zero while no companion runs. For [`app/`](../app/README.md),
a `"webapp"` block (`executeAs: "USER_DEPLOYING"`, `access: "ANYONE_ANONYMOUS"`) is
now deployed alongside `src/Webhook.gs` (pushed and verified live **6/6**), where
every `doPost(e)` call is rejected at line 1 unless a valid HMAC-SHA256 body
signature (`WEBHOOK_HMAC_SECRET`, ±300s timestamp, nonce anti-replay) and
`verifyAppSignature()` succeed, and maintenance functions (`opnameSetup`,
`opnameFormat`, `opnameRunTests`, `clean_sheets`) stay permanently forbidden
over HTTP (`ACTION_FORBIDDEN`, including `opnamePrintCards`, `opnameBuildPrintCardsData`, and `'opname.print'`). Companion phases 2–7 (`apps/api`, `apps/bot`, `apps/web`, A4 Print Cards, Dual-Engine FAQ, Docker/Podman packaging) are now complete — see [`../app/set-up.md`](../app/set-up.md) for host setup.

**Why every write is batched.** One `setValues()` per sheet per transaction. No
per-cell loops. The workbook is pre-formatted to row 1000, so `getLastRow()`
is not trusted; `readDataBlock_` trims trailing blank rows in memory and
`findLastContentRow_` gives the Log an accurate append point.

**Why `-` is never quoted.** `sanitizeCell_` prefixes formula starters with an
apostrophe, but exempts the `-` placeholder and pure numbers. Quoting `-` stored
`'-` and broke item identity for 63 of 64 real items — this was caught by the
integration harness, not by reasoning.

**Why the `bad` flag is separate.** Damage is not expressible as a quantity. It
survives qty changes so a repaired item does not silently look fine.

**Why manual typing defers its sort.** Reordering after every keystroke would move
the row out from under the cursor. See "Why typing does not re-sort while you
type" above. The integration harness caught this: an earlier version flushed the
previous row whenever the operator changed rows, and the resulting sort could move
the row they were about to type into.

**Why "is this row new?" is tracked explicitly.** `No` and `Latest Update` fill in
immediately, so there is no blank field left to infer from. A pending-creation set
keyed by **row number** answers the question — row number because typing fills
`Lokasi` before `Spesification`, so the identity key changes mid-entry. A row only
counts as existing once complete. Both details came from the harness: the first
version double-logged creations, the second lost track of half-typed rows.

**Idempotency.** Each submission carries a `txnId`; a replay is refused. This is
the fix for `BLUEPRINT.md` D3 (a timeout after success made operators double-count).

**Photos.** Client-side compression to ≤1280 px JPEG, uploaded to `Opname Foto`
in the deploying account's Drive, then shared view-by-link. A sharing-policy
refusal does **not** abort the movement — the link is written and a warning
shown, because a stock count must never be lost to a Drive permission.

**Dialog sizing & visual theme.** All HTML dialogs use 2× dimensions
(`2240×1520` main, `2200×1440` log, `1120×1200` about; Google Sheets clamps to
the browser viewport) and a Warm Stone & Ivory Paper palette (`#eae6de` /
`#fdfcfa` / `#f2efe8`) with true-black (`#000000`) text and enlarged font sizes
for legibility without stark white glare.

**About logo under `drive.file` scope.** `getAboutLogoSafe()` in `About.gs`
checks RAM → `ScriptCache` (6h) → `DriveApp.getFileById()` → `UrlFetchApp`
thumbnail fetch (`script.external_request`) → inline SMKN 1 SVG fallback, so the
institution logo still loads even when the file was not created by this script.

---

## Verification status

| Check | Result |
|---|---|
| All 21 `.gs` files parse (`vm.Script`) | pass |
| All 4 HTML templates' inline JS (`PrintCardDialog.html` DOM-safe SVG Code128B, zero CDN) & `Styles.html` braces parse | pass |
| Pure unit tests (`Tests.gs` run locally) | 250 / 250 |
| Integration + Phase 1 Webhook + Phase 7 PrintCard tests against a fake workbook (12 columns, typing, pasting, Id allocation, clean-sheet Id reset, 2 independent Logo IDs, `DANGER` menu labels, search, dummy data, snapshot/restore, `opnameFormat`, `opnameBuildPrintCardsData`, `parsePrintRange_`, `encodeCode128SvgData_`, 2× modal sizing/modes, About seal, Script Properties & HMAC `Webhook.gs`) | 459 / 459 |
| Search quality (26 realistic queries incl. typos/abbreviations) | 26 / 26 |
| `clasp push --force` to the live script | pass (27 files) |
| Live `Webhook.gs` probe (`../app/scripts/verify-gas-webhooks.mjs`) | pass (6 / 6) |

**Not yet verified:** execution inside Google's runtime. `scripts.run` requires a
standard Cloud project shared with the caller, which this clasp session does not
have (403 `PERMISSION_DENIED`). Run `opnameSetup()` and `opnameRunTests()` from
the spreadsheet to complete verification — the live suites register throwaway
items, exercise every movement path **including simulated manual typing**, assert
log integrity, and clean up after themselves.

---

## About

**Setyo Guntur Samudro** · SMK Negeri 1 Madiun · T.I.T.L (Teknik Instalasi
Tenaga Listrik) · 2026
