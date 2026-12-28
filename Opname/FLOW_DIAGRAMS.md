---
title: Opname — Detailed GAS Architecture & Flow Diagrams
aliases:
  - Opname Flow Diagrams
  - Stock Opname GAS Flows
tags:
  - opname
  - apps-script
  - architecture
  - flow-diagrams
  - obsidian
updated: 2026-12-22
---

# Opname — System Flow Diagrams (Google Apps Script)

> [!info] Dokumen Khusus Diagram Alur (Obsidian Edition)
> Dokumen ini memetakan alur kerja lengkap backend **Opname (`v1.0.0`, container-bound Google Apps Script)** di `Opname/src/` ke dalam **10 diagram Mermaid**. Dioptimalkan untuk tema terang/gelap **Obsidian** tanpa tag HTML mentah.
>
> Konteks sistem terintegrasi (WhatsApp Bot `wabot` + Web PWA `app/`): lihat [[../app/docs/09-system-flow-diagrams|App System Flow Diagrams]].

> [!tip] Quick Navigation
> - [[#1. Workbook Architecture, Tabs, Menus & Storage Map]]
> - [[#2. 5-Step Atomic Stock Movement Flow]]
> - [[#3. Add New Item & Monotonic 5-Digit ID Sequence]]
> - [[#4. 3-Layer Fuzzy Search Pipeline]]
> - [[#5. Direct Sheet Manual Typing & Deferred Sort Flow]]
> - [[#6. Item Status & Sticky Bad Flag Lifecycle]]
> - [[#7. Google Drive Photo Upload Flow under drive.file Scope]]
> - [[#8. Sheet-Native A4 Material Print Cards (4 per A4)]]
> - [[#9. Setup, Structural Formatting & Dummy Data Isolation]]
> - [[#10. Authenticated HTTP Webhook Bridge & SHA-256 Tamper Seal]]

---

## 1. Workbook Architecture, Tabs, Menus & Storage Map

_Sumber: `Config.gs`, `Menu.gs`, `Repository.gs`, `About.gs`_

```mermaid
flowchart LR
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    subgraph sg_entry["Operator & External Entry Points"]
        U_MENU["Menu ⚡ Opname\nonOpen() Menu.gs\n(termasuk Reset Counter Id & 🔴 DANGER)"]:::entry
        U_DRAW["Sheet Drawing Buttons\nFIND D3:E4 / Quick Buttons"]:::entry
        U_MODALS["HTML Modals\nMainDialog / LogDialog\nPrintCardDialog / AboutDialog"]:::entry
        U_EDIT["Simple Trigger\nonEdit(e) ManualEdit.gs"]:::entry
        U_HTTP["External Bridge (app/)\nHTTP GET / POST Webhook.gs"]:::io
    end

    subgraph sg_core["Container-Bound GAS Runtime (getActiveSpreadsheet only)"]
        GUARD["guarded_() + verifyAppSignature()\n_SYSTEM_SEAL SHA-256 Check"]:::guard
        SVC["Domain Logic\nOpname.gs / Search.gs / Status.gs\nIdSequence.gs / PrintCard.gs"]:::ok
        LOCK["LockService.getDocumentLock()\nwaitLock(20000 ms) LOCK_BUSY"]:::guard
    end

    subgraph sg_book["Spreadsheet 'OpName' (Rows 1-5 Frozen, Row 6+ Data)"]
        SH_MAIN[("Tab: Main-Interface\nCols A..L (No, Id 5-digit, Lokasi,\nKode, Spec, Status, Qty, UoM,\nDesc, Latest Update, By, Foto)")]:::store
        SH_LOG[("Tab: Log-Interface\nCols A..L (Immutable History,\nCol I: Add/Remove/Change)")]:::store
    end

    subgraph sg_state["GAS Services & Storage (Scope-Safe)"]
        PROPS_S[("ScriptProperties\nPHOTO_FOLDER_ID, MAIN_SORT_MODE,\nMANUAL_EDIT_ENABLED, LOG_MANUAL_QTY_EDITS,\nOPN_ID_COUNTER, WEBHOOK_HMAC_SECRET")]:::store
        PROPS_D[("DocumentProperties\nOPN_PENDING_ROW, OPN_PENDING_KEYS\nRECENT_OPERATORS")]:::store
        CACHE[("CacheService.getScriptCache()\nopn_txn_... TTL 600s\nWebhook Nonce Cache")]:::store
        DRIVE[("Google Drive (drive.file scope)\nFolder: Opname Foto\nFiles created by script only")]:::io
    end

    U_MENU --> GUARD
    U_DRAW --> GUARD
    U_MODALS --> GUARD
    U_EDIT --> GUARD
    U_HTTP --> GUARD

    GUARD --> SVC
    SVC --> LOCK
    LOCK --> SH_MAIN
    LOCK --> SH_LOG

    SVC --> PROPS_S
    SVC --> PROPS_D
    SVC --> CACHE
    SVC --> DRIVE
```

---

## 2. 5-Step Atomic Stock Movement Flow

_Sumber: `Opname.gs` (`applyMovementToItem_`, `applyMovement_`)_

```mermaid
sequenceDiagram
    autonumber
    participant Caller as Dialog / Prompt / Webhook
    participant Txn as claimTxn_ (ScriptCache)
    participant Lock as withLock_ (DocumentLock 20s)
    participant Repo as Repository.gs (Main & Log)
    participant Photo as Photo.gs (DriveApp)

    Caller->>Caller: Step 1 Validate (clampText_, parseQuantityInput_, require 'by')
    alt Validation fails
        Caller-->>Caller: failResult_(SPEC_REQUIRED / INVALID_QTY / BY_REQUIRED)
    else Inputs valid
        Caller->>Txn: Step 2 claimTxn_(txnId)
        alt txnId already in ScriptCache (TTL 600s)
            Txn-->>Caller: claimed = false -> DUPLICATE_TXN
        else txnId claimed
            Caller->>Lock: Step 3 waitLock(20000 ms)
            alt Lock timeout
                Lock-->>Caller: throw LOCK_BUSY -> releaseTxn_(txnId)
            else Lock acquired
                Lock->>Repo: Flush pending onEdit + fresh readAllItems_(Main-Interface)
                Repo-->>Lock: items[] + resolve target by Id / Key / No
                alt Item not found
                    Lock-->>Caller: ITEM_NOT_FOUND -> releaseTxn_(txnId)
                else Item located
                    Lock->>Lock: Step 4 Compute newQty (remove clamped at 0 + QTY_CLAMPED)
                    Lock->>Lock: resolveStatus_(newQty, item.status) preserves 'bad'
                    opt Optional base64 photo attached
                        Lock->>Photo: resolvePhotoForTransaction_(photo, mime) BEFORE sheet write
                        alt Photo validation/Drive upload fails
                            Photo-->>Lock: ok = false -> abort & releaseTxn_(txnId)
                        else Photo saved
                            Photo-->>Lock: Drive URL
                        end
                    end
                    Lock->>Repo: Step 5 sortItems_ + renumberItems_ -> batch writeAllItems_
                    Lock->>Repo: appendLogEntries_('Add +N' / 'Remove -N' / 'Change set N')
                    Lock->>Lock: wrote = true, release document lock
                    Lock-->>Caller: rememberOperator_(by) + okResult_(item, placedAtRow, warnings)
                end
            end
        end
    end
```

---

## 3. Add New Item & Monotonic 5-Digit ID Sequence

_Sumber: `Opname.gs` (`addItemCore_`), `IdSequence.gs` (`allocateId_`, `syncIdCounter_`)_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    START(["Input New Item\nspesification, lokasi, kodeMaterial,\nqty >= 0, uom, by, photo, txnId"]):::entry
    VAL{"1. Validate Fields\nspesification, lokasi, by non-empty\nand qty numeric >= 0?"}:::guard
    ERR_VAL(["Return failResult_\nSPEC_REQUIRED / LOKASI_REQUIRED\nBY_REQUIRED / INVALID_QTY"]):::err

    CLAIM{"2. claimTxn_(txnId)\nvia ScriptCache?"}:::guard
    ERR_DUP(["Return failResult_\nDUPLICATE_TXN"]):::err

    LOCK["3. withLock_ (DocumentLock 20s)\nFlush pending onEdit + readAllItems_"]:::guard
    SEED["syncIdCounter_(items)\nSeed OPN_ID_COUNTER from max numeric Id\nin ScriptProperties if missing/behind"]:::store
    ALLOC{"4. allocateId_(items)\ncounter + 1 <= 99999?"}:::guard
    ERR_EXH(["Throw ID_EXHAUSTED\nreleaseTxn_"]):::err

    FMT_ID["Pad 5-digit text Id e.g. '00042'\nNever recycled; allows shared Lokasi+Kode+Spec"]:::ok
    PHOTO{"Optional photo\npresent?"}:::guard
    UP_PHOTO["resolvePhotoForTransaction_\nUpload to 'Opname Foto' BEFORE write"]:::io
    ERR_PH(["Throw PHOTO_FAILED\nreleaseTxn_"]):::err

    STATUS["statusFromQty_(qtyValue)\n0 -> empty | 1..9 -> low | >=10 -> good"]:::ok
    SORT["Append item -> sortItems_ + renumberItems_\nBatch writeAllItems_(Main-Interface)"]:::store
    LOG["buildCreateLogEntry_ -> appendLogEntries_(Log-Interface)\nrememberOperator_(by)"]:::store
    DONE(["Return okResult_\nplaced item, placedAtRow, txnId"]):::ok

    subgraph sg_reset["Safe ID Counter Reset (opnameResetIdCounter)"]
        R_CALL(["Menu: 🔄 Reset Counter Id (00000)\nopnameResetIdCounterPrompt()"]):::entry
        R_CHK{"checkSheetsCleanForIdReset_()\nMain & Log empty at row 6+?"}:::guard
        R_DENY(["Fail: SHEET_NOT_CLEAN\nRefuses reset while data exists"]):::err
        R_OK["writeIdCounter_(-1) + clear pending state\nNext Id starts at '00000'"]:::ok
        R_CALL --> R_CHK
        R_CHK -- "Rows exist" --> R_DENY
        R_CHK -- "Both clean" --> R_OK
    end

    START --> VAL
    VAL -- "Invalid" --> ERR_VAL
    VAL -- "Valid" --> CLAIM
    CLAIM -- "Already claimed" --> ERR_DUP
    CLAIM -- "Claimed" --> LOCK
    LOCK --> SEED --> ALLOC
    ALLOC -- "Counter > 99999" --> ERR_EXH
    ALLOC -- "Valid slot" --> FMT_ID --> PHOTO
    PHOTO -- "Yes" --> UP_PHOTO
    UP_PHOTO -- "Error" --> ERR_PH
    UP_PHOTO -- "OK" --> STATUS
    PHOTO -- "No" --> STATUS
    STATUS --> SORT --> LOG --> DONE
```

---

## 4. 3-Layer Fuzzy Search Pipeline

_Sumber: `Search.gs` (`searchItems_`, `compactSearchText_`, `diceCoefficient_`), `Config.gs`_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    Q(["Query String + Limit\ndefault 30, max 200\nSources: MainDialog / FIND D3 / Webhook"]):::entry
    NORM["Normalize Query\nTrim + Collapse Whitespace\nTokenize + compactSearchText_ (NFD strip, [^a-z0-9])"]:::ok
    EMPTY{"Empty query\nafter trim?"}:::guard
    ALL(["Return first N items sorted"]):::io

    L1["Layer 1: Exact Primary Key Match\nCheck normalized 5-digit Id ('00042' == '42')\nor exact Row No match"]:::ok
    L2["Layer 2: Multi-Token Containment\nOrder-independent token match across:\nId, Lokasi, Kode Material, Spesification,\nStatus, Description"]:::ok

    CHK_L3{"Remaining items\nwithin fuzzy limits?"}:::guard
    FUZ_GUARD["Fuzzy Guards\nToken length 3..32 chars\nScan budget <= SEARCH_FUZZY_BUDGET (400)"]:::guard
    L3["Layer 3: Dice Bigram Similarity\nCompare buildCompactTokens_ & stripZeroPad_\nThreshold: SEARCH_FUZZY_MIN_DICE >= 0.6"]:::ok

    RANK["Merge & Deduplicate Matches\nRank priority: Exact Id/No > All Tokens\n> Dice Bigram Score > Row Order"]:::store
    OUT(["Slice top Limit items\nReturn okResult_(matches, totalCount)"]):::io

    Q --> EMPTY
    EMPTY -- "Yes" --> ALL
    EMPTY -- "No" --> NORM --> L1 --> L2 --> CHK_L3
    CHK_L3 -- "Eligible tokens & budget left" --> FUZ_GUARD --> L3 --> RANK --> OUT
    CHK_L3 -- "Skipped (too short/long/budget)" --> RANK
```

---

## 5. Direct Sheet Manual Typing & Deferred Sort Flow

_Sumber: `ManualEdit.gs` (`onEdit`, `handleBulkPaste_`, `handleSingleRowEdit_`, `flushPendingEdit_`)_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    EVT(["Simple Trigger onEdit(e)"]):::entry
    CHK_SIG{"verifyAppSignature()\n& isManualEditEnabled_()?"}:::guard
    CHK_TAB{"Sheet == Main-Interface\nand row >= 6?"}:::guard
    IGNORE(["Ignore edit\nrows 1-5, Log tab, or disabled"]):::err

    CHK_PASTE{"Multi-row range?\nnumRows > 1"}:::guard
    BULK["handleBulkPaste_\nStamp missing 5-digit Ids,\nStatus, Latest Update, No & formats"]:::ok

    CHK_COL{"Edited Column?"}:::guard
    COL_A["Col A (No) edited\nTriggers flushPendingEdit_() if settled"]:::io
    COL_B["Col B (Id) edited\nProtect/reformat 5-digit text '@'"]:::guard

    ITEM_EDIT["Single-Row Edit (Cols C..L)\nhandleSingleRowEdit_"]:::ok
    PREV{"Did operator move\nto a DIFFERENT row or wait\n>= MANUAL_SETTLE_MS (2500ms)?"}:::guard

    FLUSH["flushPendingEdit_()\nCompute Status, clear OPN_PENDING_KEYS,\nSort + Renumber WITHOUT moving active row mid-type"]:::store
    MARK["Mark OPN_PENDING_ROW & OPN_PENDING_KEYS\nStamp immediate No & Latest Update"]:::store

    CHK_QTY{"Col G (Qty) edited on\nalready-settled row AND\nLOG_MANUAL_QTY_EDITS == true?"}:::guard
    LOG_MAN["Append manual Qty delta\nto Log-Interface"]:::store
    DONE(["Wait next keystroke or action"]):::io

    EVT --> CHK_SIG
    CHK_SIG -- "Locked / Disabled" --> IGNORE
    CHK_SIG -- "OK" --> CHK_TAB
    CHK_TAB -- "No" --> IGNORE
    CHK_TAB -- "Yes" --> CHK_PASTE
    CHK_PASTE -- "Yes" --> BULK --> DONE
    CHK_PASTE -- "No" --> CHK_COL
    CHK_COL -- "Col A" --> COL_A --> DONE
    CHK_COL -- "Col B" --> COL_B --> DONE
    CHK_COL -- "Cols C..L" --> ITEM_EDIT --> PREV
    PREV -- "Yes (safe to tidy)" --> FLUSH --> MARK
    PREV -- "No (still typing row)" --> MARK
    MARK --> CHK_QTY
    CHK_QTY -- "Yes" --> LOG_MAN --> DONE
    CHK_QTY -- "No (new pending row or disabled)" --> DONE
```

---

## 6. Item Status & Sticky Bad Flag Lifecycle

_Sumber: `Status.gs` (`statusFromQty_`, `resolveStatus_`), `Opname.gs` (`opnameSetBadFlag`)_

```mermaid
stateDiagram-v2
    [*] --> empty : New item qty == 0
    [*] --> low : New item 1 <= qty < 10 (LOW_THRESHOLD)
    [*] --> good : New item qty >= 10

    empty --> low : Add / Set Qty -> 1..9
    empty --> good : Add / Set Qty -> >= 10
    low --> empty : Remove / Set Qty -> 0
    low --> good : Add / Set Qty -> >= 10
    good --> low : Remove / Set Qty -> 1..9
    good --> empty : Remove / Set Qty -> 0

    empty --> bad : opnameSetBadFlag(bad=true) or manual 'bad'
    low --> bad : opnameSetBadFlag(bad=true) or manual 'bad'
    good --> bad : opnameSetBadFlag(bad=true) or manual 'bad'

    bad --> bad : Stock Add / Remove / Set Qty or opnameRefreshStatus (Sticky!)
    bad --> empty : opnameSetBadFlag(bad=false) when qty == 0
    bad --> low : opnameSetBadFlag(bad=false) when 1..9
    bad --> good : opnameSetBadFlag(bad=false) when qty >= 10

    note right of bad
        Manual 'bad' = physically damaged.
        resolveStatus_(qty, existingStatus) preserves 'bad'
        until explicitly cleared by an operator.
    end note
```

---

## 7. Google Drive Photo Upload Flow under drive.file Scope

_Sumber: `Photo.gs` (`resolvePhotoForTransaction_`, `validatePhotoPayload_`, `getPhotoFolder_`), `Config.gs`_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    IN(["Photo Payload (optional)\ndataUrl or base64 + photoMime"]):::entry
    HAS{"Payload empty\nor Drive URL?"}:::guard
    SKIP(["Keep empty or reuse existing URL\nNo upload required"]):::ok

    PARSE["splitDataUrl_(payload)\nExtract MIME + raw Base64"]:::ok
    VAL_MIME{"MIME in allowed list?\nimage/jpeg, jpg, png, webp"}:::guard
    VAL_SIZE{"Base64 length <=\nPHOTO_MAX_BASE64_BYTES (7 MB)?"}:::guard
    ERR_VAL(["Return ok: false\nAbort BEFORE modifying sheet"]):::err

    DECODE["Utilities.base64Decode -> newBlob\nSanitize filename from Spec + timestamp"]:::ok
    PROP{"Cached PHOTO_FOLDER_ID\nin ScriptProperties valid?"}:::guard
    FIND_DIR{"DriveApp.getFoldersByName\n('Opname Foto') exists?"}:::guard
    MK_DIR["DriveApp.createFolder('Opname Foto')\nSave ID to ScriptProperties"]:::store
    CREATE["folder.createFile(blob)\nCreated under drive.file OAuth scope"]:::io
    URL(["Return ok: true, url: file.getUrl()\nWritten to Main/Log Col L"]):::ok

    IN --> HAS
    HAS -- "Empty / Existing URL" --> SKIP
    HAS -- "Base64 Image" --> PARSE --> VAL_MIME
    VAL_MIME -- "Invalid MIME" --> ERR_VAL
    VAL_MIME -- "Allowed" --> VAL_SIZE
    VAL_SIZE -- "Too large" --> ERR_VAL
    VAL_SIZE -- "OK" --> DECODE --> PROP
    PROP -- "Accessible" --> CREATE
    PROP -- "Missing / Deleted" --> FIND_DIR
    FIND_DIR -- "Found" --> CREATE
    FIND_DIR -- "Not Found" --> MK_DIR --> CREATE
    CREATE --> URL
```

---

## 8. Sheet-Native A4 Material Print Cards (4 per A4)

_Sumber: `PrintCard.gs` (`opnamePrintCards`, `opnameBuildPrintCardsData`, `encodeCode128SvgData_`), `PrintCardDialog.html`_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    MENU(["Menu: Cetak Kartu Material (4/A4)\nopnamePrintCards()"]):::entry
    SIG{"verifyAppSignature()?"}:::guard
    LOCKED(["Alert Peringatan Kritis\nSIGNATURE_INVALID"]):::err

    FLUSH["flushPendingEdit_()\nBuild initial dataset: range='', mode='id'"]:::ok
    READ["readAllItems_(Main-Interface)\nFilter via parsePrintRange_ (e.g. '1-8,12')"]:::store

    subgraph sg_code128["Pure Apps Script Code128B Encoder (Zero External CDN)"]
        B_IN["Select barcode source:\n5-digit 'id' OR 'kodeMaterial'"]:::ok
        B_ENC["encodeCode128SvgData_():\nStrip non-ASCII (keep 32..126),\nStart B (104) + symbols + Mod-103 checksum + Stop (106)"]:::ok
        B_SVG["Emit declarative SVG bar coords\nQuiet zone: 10 modules, width, height"]:::io
        B_LOGO["getPrintLogoSafe_() — Logo #2 (Company)\nPRINT_LOGO_ID / OPNAME_LOGO_ID / KPM_LOGO_ID\n-> Drive/CDN -> REKA INKA PNG\n(Never falls back to About Logo #1)"]:::store
    end

    PAGE["normalizeTCardPages_(cards, 4)\nChunk into 2x2 A4 pages + pad blank T-cards"]:::store
    HTML["safeJsonForScript_(bootstrapJson)\nOpen PrintCardDialog.html (960x720)"]:::io

    REQUERY["Interactive Dialog Changes\nUser changes range or barcodeMode\n-> google.script.run.opnameBuildPrintCardsData()"]:::entry
    PRINT(["Print CSS '@page size A4'\nwindow.print() 4 cards per A4 page"]):::ok

    MENU --> SIG
    SIG -- "Tampered" --> LOCKED
    SIG -- "Valid" --> FLUSH --> READ --> B_IN
    B_IN --> B_ENC --> B_SVG --> B_LOGO --> PAGE --> HTML
    HTML -. "Filter / Mode Toggle" .-> REQUERY -.-> READ
    HTML --> PRINT
```

---

## 9. Setup, Structural Formatting & Dummy Data Isolation

_Sumber: `Setup.gs` (`opnameSetup`), `Format.gs` (`ensureIdColumnTextFormat_`, `applySheetDataFormats_`), `DummyData.gs`_

```mermaid
flowchart LR
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    subgraph sg_setup["opnameSetup(repair=false) Read-Only by Default"]
        S1["1. Check Active Book\nMain-Interface & Log-Interface exist"]:::entry
        S2{"2. inspectSchema_()\nRow 5 matches EXPECTED_HEADERS?"}:::guard
        S3["repair=true: repairHeaderRow_\nrepair=false: Report mismatch only"]:::guard
        S4["3. Seed OPN_ID_COUNTER\nVerify 'Opname Foto' Drive folder"]:::ok
    end

    subgraph sg_fmt["opnameFormat (Format.gs)"]
        F1["Preserve Frozen Rows 1-5\nTitle A1:L2, FIND D3:E4, Header Row 5 untouched"]:::guard
        F2["Row 6+ Data Formats\nCol A: '0' | Col B (Id): '@' plain text\nCol G (Qty): '#,##0.##'"]:::ok
    end

    subgraph sg_dummy["DummyData.gs Marker Isolation"]
        D_GEN["opnameGenerateDummy()\nAdditive via addItemCore_ + movements\nStamps '[DUMMY-XXXX]' in Description"]:::io
        D_INS["opnameInspectDummy()\nScan items matching regex '[DUMMY-A-Z0-9]+'"]:::ok
        D_REM["opnameRemoveDummy()\nDelete ONLY marker-tagged rows bottom-up\nReal warehouse stock untouched"]:::err
    end

    S1 --> S2 --> S3 --> S4
    S4 -. "Follow-up formatting" .-> F1 --> F2
    D_GEN --> D_INS --> D_REM
```

---

## 10. Authenticated HTTP Webhook Bridge & SHA-256 Tamper Seal

_Sumber: `Webhook.gs` (`doGet`, `doPost`, `webhookHandlePost_`), `About.gs` (`_SYSTEM_SEAL`, `verifyAppSignature`)_

```mermaid
sequenceDiagram
    autonumber
    participant App as App Bridge (apps/api / Bot)
    participant WH as Opname Webhook.gs
    participant Seal as About.gs (_SYSTEM_SEAL)
    participant Cache as ScriptCache (Nonce Store)
    participant Domain as Opname.gs / Search.gs

    alt HTTP GET ?ping=1
        App->>WH: GET /exec
        WH-->>App: 200 { service: opname-webhook, status: ready }
    else HTTP POST Signed Envelope
        App->>WH: POST { v: 1, action, auth: { ts, nonce, sig }, payload }
        WH->>WH: 1. Validate JSON & v==1 & WEBHOOK_HMAC_SECRET len >= 32
        WH->>WH: 2. Check clock skew |now - ts| <= 300s (TIMESTAMP_EXPIRED)
        WH->>WH: 3. Validate nonce 16..128 chars & sig 64 hex chars
        WH->>WH: 4. Build ts.nonce.action.canonicalJson (sorted keys)
        WH->>WH: 5. webhookTimingSafeEqual_(expectedHmac, providedSig)
        alt Invalid HMAC or Skew or Format
            WH-->>App: { v: 1, ok: false, code: SIGNATURE_INVALID / TIMESTAMP_EXPIRED }
        else Valid HMAC
            WH->>Cache: 6. Claim nonce post-HMAC (prevents unauth nonce poisoning)
            alt Nonce already seen
                Cache-->>WH: false -> NONCE_REPLAYED
            else Fresh nonce
                WH->>WH: 7. Check WEBHOOK_FORBIDDEN_OPNAME blocklist
                note over WH: Forbidden via HTTP include opnameSetup, opnameFormat, opnameRunTests, opnamePrintCards, opnameResetIdCounter, opname.print, opname.resetId, clean_sheets
                alt Action forbidden over HTTP
                    WH-->>App: { v: 1, ok: false, code: ACTION_FORBIDDEN }
                else Action permitted
                    WH->>Seal: 8. verifyAppSignature() salted SHA-256 on ABOUT_CONFIG & AboutDialog
                    alt Metadata or AboutDialog tampered
                        Seal-->>WH: false -> SIGNATURE_INVALID (Total Lockdown)
                    else Seal intact
                        WH->>Domain: 9. webhookDispatch_(opname.health / list / get / search / logs / apply / add / setBad / sort / refreshStatus)
                        Domain-->>WH: Normalize result into V1 envelope
                        WH-->>App: { v: 1, ok, action, data, code, message }
                    end
                end
            end
        end
    end
```
