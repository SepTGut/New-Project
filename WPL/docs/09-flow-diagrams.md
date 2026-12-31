---
title: WPL — Detailed GAS Architecture & Flow Diagrams
aliases:
  - WPL Flow Diagrams
  - ProgressLogger GAS Flows
tags:
  - wpl
  - apps-script
  - architecture
  - flow-diagrams
  - obsidian
updated: 2026-12-17
---

# WPL — System Flow Diagrams (Work Progress Log v1.0.0)

> [!info] Dokumen Khusus Diagram Alur (Obsidian Edition)
> Dokumen ini memetakan alur kerja lengkap backend **WPL / `ProgressLogger` (`v1.0.0`, container-bound Google Apps Script)** di `WPL/apps-script/src/` ke dalam **10 diagram Mermaid**. Dioptimalkan untuk **Obsidian** tema terang/gelap tanpa tag HTML mentah.
>
> Konteks sistem terintegrasi (WhatsApp Bot `wabot` + Web PWA `app/`): lihat [[../../app/docs/09-system-flow-diagrams|App System Flow Diagrams]].

> [!tip] Quick Navigation
> - [[#1. WPL Workbook Architecture, 6 Tabs & UI-Agnostic Service.gs Layer]]
> - [[#2. Atomic Progress Report Submission Flow]]
> - [[#3. Work Item (_Pekerjaan) Lifecycle & 'Lanjutkan' (WI-xxxx) State Machine]]
> - [[#4. Volume-to-Percentage Auto-Calculation & Progress Normalization]]
> - [[#5. SHA-256 Read-Back Verified Photo Upload Pipeline]]
> - [[#6. External Master Data Link Importer & Template Generator]]
> - [[#7. Direct Sheet Manual Typing (onEdit on Laporan)]]
> - [[#8. Building Progress Aggregation & Rekap Flow]]
> - [[#9. Authenticated HTTP Webhook Bridge (doGet & doPost)]]
> - [[#10. Setup, Dummy Data Isolation & About.gs Tamper Seal]]

---

## 1. WPL Workbook Architecture, 6 Tabs & UI-Agnostic Service.gs Layer

_Sumber: `Config.gs`, `Menu.gs`, `Service.gs`, `About.gs`_

```mermaid
flowchart LR
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    subgraph sg_entry["Entry Points (Sheet & External)"]
        U_MENU["Menu ⚡ WPL\nMenu.gs onOpen()"]:::entry
        U_DRAW["Drawing Buttons\nFIND G3:Q4 + Shortcuts"]:::entry
        U_MODALS["HTML Modals\nReportDialog / RekapDialog\nMasterSyncDialog / AboutDialog"]:::entry
        U_EDIT["Simple Trigger\nonEdit(e) ManualEdit.gs"]:::entry
        U_HTTP["App Bridge (app/)\nHTTP GET / POST Webhook.gs"]:::io
    end

    subgraph sg_core["UI-Agnostic Domain Layer (ProgressLogger)"]
        GUARD["guarded_() -> verifyAppSignature()\n_SYSTEM_SEAL SHA-256 Check"]:::guard
        SVC["Service.gs Contracts\n{ ok, data, code, message }\nProgress.gs / MasterSync.gs / Photos.gs"]:::ok
        LOCK["withLock_ (Document Lock)"]:::guard
    end

    subgraph sg_tabs["Spreadsheet 'WaBot' — 4 Visible + 2 Hidden Tabs"]
        SH_LAP[("Laporan (17 cols A..Q)\nRow 1-2 Banner, 3-4 FIND,\nRow 5 Group, 6 Cols, 7+ Data")]:::store
        SH_MST[("Master (8 cols, Hdr Row 3)\nSynced from External Link")]:::store
        SH_OP[("Operator (3 cols)\nCatatan (Guide)")]:::store
        SH_PEK[("_Pekerjaan (Hidden, 11 cols)\nOne row per WI-xxxx work item")]:::store
        SH_AUD[("_Audit (Hidden, 8 cols)\nPhoto SHA-256, txnId, source")]:::store
    end

    subgraph sg_infra["GAS Storage & Drive"]
        PROPS[("ScriptProperties\nMASTER_URL, MASTER_TAB,\nLAST_SYNC, WEBHOOK_HMAC_SECRET")]:::store
        CACHE[("ScriptCache\nclaimTxn_ (DUPLICATE_SUBMIT)\nWebhook Nonce Cache")]:::store
        DRIVE[("Google Drive\nFolder: WPL-Foto-Laporan\nExternal Master Sheets")]:::io
    end

    U_MENU --> GUARD
    U_DRAW --> GUARD
    U_MODALS --> GUARD
    U_EDIT --> GUARD
    U_HTTP --> GUARD

    GUARD --> SVC --> LOCK
    LOCK --> SH_LAP
    LOCK --> SH_MST
    LOCK --> SH_OP
    LOCK --> SH_PEK
    LOCK --> SH_AUD

    SVC --> PROPS
    SVC --> CACHE
    SVC --> DRIVE
```

---

## 2. Atomic Progress Report Submission Flow

_Sumber: `Service.gs` (`svcSubmitReport`, `claimTxn_`)_

```mermaid
sequenceDiagram
    autonumber
    participant Caller as ReportDialog / Dummy / Webhook
    participant Guard as guarded_ & verifyAppSignature
    participant Cache as claimTxn_ (ScriptCache)
    participant Lock as withLock_
    participant Drive as Photos.gs (Drive + SHA-256)
    participant Book as Laporan / _Pekerjaan / _Audit

    Caller->>Guard: svcSubmitReport(payload)
    alt Seal Invalid
        Guard-->>Caller: { ok: false, code: SIGNATURE_INVALID }
    else Seal Intact
        Guard->>Cache: claimTxn_(payload.txnId)
        alt txnId already claimed
            Cache-->>Caller: { ok: false, code: DUPLICATE_SUBMIT }
        else txnId claimed
            Guard->>Guard: Validate point = requireMasterPoint_(lokasi) & isAktif
            Guard->>Guard: normalizeProgres_(0..100), parseDateTime_, validate Status enums
            Guard->>Lock: Acquire document lock
            opt Foto Mulai and/or Foto Selesai attached
                Lock->>Drive: savePhotoOptional_() -> SHA-256 read-back verify BEFORE write
                alt Hash mismatch or invalid image
                    Drive-->>Lock: throw PHOTO_HASH_MISMATCH -> abort cleanly
                else Photos verified
                    Drive-->>Lock: Drive URLs + SHA-256 digests
                end
            end
            Lock->>Book: Resolve idPekerjaan (findPekerjaan_ OR allocate WI-xxxx via nextIdPekerjaan_)
            Lock->>Book: Allocate No & nextIdLaporan_ -> append row to Laporan (Cols A..Q)
            Lock->>Book: appendAudit_(idLaporan, idPekerjaan, photo SHAs, txnId, source)
            Lock->>Book: Insert or updatePekerjaanSummary_(status, progres, totalLaporan)
            Lock->>Book: rememberOperator_(user) -> updates Astatus ✅ rule
            Lock-->>Caller: { ok: true, data: { idLaporan, idPekerjaan, row, no, progres, photo SHAs, totalLaporan } }
        end
    end
```

---

## 3. Work Item (_Pekerjaan) Lifecycle & 'Lanjutkan' (WI-xxxx) State Machine

_Sumber: `Service.gs`, `ManualEdit.gs`, `Config.gs`_

```mermaid
stateDiagram-v2
    [*] --> InProgress : wplNewReport / svcSubmitReport (no idPekerjaan) -> allocates WI-xxxx (0%..99%)
    [*] --> Selesai : New single-shot report with jobStatus Selesai or 100%

    InProgress --> InProgress : wplContinueReport / app Lanjutkan selecting open WI-xxxx (<100%)
    InProgress --> Ditunda : Report marks Job Status = Ditunda (obstacle recorded in Keterangan)
    InProgress --> Selesai : Continuation report marks Job Status = Selesai

    Ditunda --> InProgress : Operator resumes WI-xxxx with Job Status = InProgress
    Ditunda --> Selesai : Operator completes WI-xxxx directly -> Selesai

    Selesai --> InProgress : Re-opened explicitly via follow-up report changing status

    note right of InProgress
        _Pekerjaan holds 1 summary row per WI-xxxx
        with totalLaporan count, latest progres %,
        and current overall Job Status.
        Each daily submit appends to Laporan
        with Status(perday) = Open or Closed.
    end note
```

---

## 4. Volume-to-Percentage Auto-Calculation & Progress Normalization

_Sumber: `Progress.gs` (`normalizeProgres_`, `computePercentFromVolume_`, `toNumber_`, `round2_`)_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    START(["Input Progres or Volume\nFrom ReportDialog / API / Sheet"]):::entry
    MODE{"Synced Master point has\nTarget > 0 & user uses Volume calc?"}:::guard

    subgraph sg_vol["Volume Calculator Path (computePercentFromVolume_)"]
        V_PARSE["toNumber_(doneRaw) & toNumber_(targetRaw)\nAccepts '15', '15,5', '15%'"]:::ok
        V_CHK{"done >= 0 AND\ntarget > 0?"}:::guard
        V_ERR(["Throw VOLUME_INVALID\nor TARGET_INVALID"]):::err
        V_CALC["rawPct = (done / target) * 100\nclamped = rawPct > 100\npercent = round2_(min(rawPct, 100))"]:::ok
    end

    subgraph sg_pct["Percentage Normalizer (normalizeProgres_)"]
        P_PARSE["toNumber_(raw)\nStrip '%', ',' -> '.'"]:::ok
        P_CHK{"Non-null number AND\n0 <= n <= 100?"}:::guard
        P_ERR(["Throw PROGRES_REQUIRED\nor PROGRES_OUT_OF_RANGE"]):::err
        P_ROUND["round2_(n)"]:::ok
    end

    OUT(["Store numeric 0..100 in Laporan Col L\nKeep AVG() & building rollups accurate;\nHuman volume text optionally goes in Keterangan Col N"]):::store

    START --> MODE
    MODE -- "Volume Mode (wpl.volume.calc)" --> V_PARSE --> V_CHK
    V_CHK -- "Invalid" --> V_ERR
    V_CHK -- "Valid" --> V_CALC --> P_PARSE
    MODE -- "Direct % Input" --> P_PARSE
    P_PARSE --> P_CHK
    P_CHK -- "Missing / Out of 0..100" --> P_ERR
    P_CHK -- "Valid" --> P_ROUND --> OUT
```

---

## 5. SHA-256 Read-Back Verified Photo Upload Pipeline

_Sumber: `Photos.gs` (`savePhotoVerified_`, `decodeBase64Image_`, `getPhotoFolder_`)_

```mermaid
sequenceDiagram
    autonumber
    participant Svc as svcSubmitReport
    participant Ph as Photos.gs
    participant Hash as Utilities.computeDigest (SHA-256)
    participant Drive as DriveApp ('WPL-Foto-Laporan')
    participant Audit as _Audit Sheet

    Svc->>Ph: savePhotoOptional_(base64Payload, role, idLaporan)
    Ph->>Ph: decodeBase64Image_() checks allowed image MIME & size <= PHOTO_MAX_BYTES * 3
    Ph->>Hash: expectedSha = sha256HexBytes_(decodedBytes)
    Hash-->>Ph: 64-char hex digest
    Ph->>Drive: getPhotoFolder_() resolves/creates 'WPL-Foto-Laporan'
    Ph->>Drive: file = folder.createFile(blob)
    Drive-->>Ph: fileId + URL

    Ph->>Drive: Read back uploaded file.getBlob().getBytes()
    Ph->>Hash: actualSha = sha256HexBytes_(readBackBytes)
    Hash-->>Ph: 64-char hex digest

    alt actualSha !== expectedSha
        Ph->>Drive: file.setTrashed(true)
        Ph-->>Svc: throw PHOTO_HASH_MISMATCH (Laporan row NOT written)
    else Hashes match identically
        Ph-->>Svc: { url: file.getUrl(), sha256: actualSha }
        Svc->>Audit: Persist sha256 in fotoMulaiSha / fotoSelesaiSha (verified = true)
    end
```

---

## 6. External Master Data Link Importer & Template Generator

_Sumber: `MasterSync.gs` (`syncMasterFromExternal_`, `parseMasterTable_`, `createMasterTemplateSheet_`)_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    E_TMPL(["Menu: Buat Template Sheet Master\ncreateMasterTemplateSheet_()"]):::entry
    MK_TMPL["SpreadsheetApp.create('WPL - Template Master Data')\nWrite 7 headers + 5 sample rows -> grab URL"]:::io

    E_LINK(["MasterSyncDialog / Webhook wpl.master.sync\n(urlOrId, optional tabName)"]):::entry
    EXT_ID{"extractSpreadsheetId_(urlOrId)\n& openByUrl / openById OK?"}:::guard
    ERR_OPEN(["Throw MASTER_URL_REQUIRED / INVALID\nMASTER_OPEN_FAILED / MASTER_TAB_NOT_FOUND"]):::err

    HDR["detectMasterHeader_(values)\nScan rows for: ID Titik, Gedung,\nSub Pekerjaan, Titik Lokasi, Target, Satuan, Aktif"]:::ok
    PARSE["parseMasterTable_(values)\n1. Fill-down blank Gedung & Sub Pekerjaan\n2. Skip blank Titik (BOM spacer safe)\n3. Normalize typo Mekanikal/Elektrikal"]:::ok
    ID_GEN["Auto-generate missing ID Titik:\ncodeForBuilding_ + '-' + codeForSub_ + '-' + pad3_\nDeduplicate collisions with -1, -2 warnings"]:::ok
    CHK_ROWS{"At least 1 valid\nlocation row?"}:::guard
    ERR_EMPTY(["Throw MASTER_NO_ROWS"]):::err

    WRITE["writeMasterRows_ -> overwrite local Master cache (row 4+)\nsaveMasterConfig_(url, tab) + LAST_SYNC in ScriptProperties"]:::store
    VAL_REF["applyValidations_(Laporan)\nRefresh dynamic Lokasi (Col F) & Job (Col H) dropdowns"]:::ok
    DONE(["Return sync summary:\ncount, activeCount, buildingsCount, warnings"]):::io

    E_TMPL --> MK_TMPL --> E_LINK
    E_LINK --> EXT_ID
    EXT_ID -- "Missing / No Permission" --> ERR_OPEN
    EXT_ID -- "Opened" --> HDR --> PARSE --> ID_GEN --> CHK_ROWS
    CHK_ROWS -- "Zero valid rows" --> ERR_EMPTY
    CHK_ROWS -- "Valid rows" --> WRITE --> VAL_REF --> DONE
```

---

## 7. Direct Sheet Manual Typing (onEdit on Laporan)

_Sumber: `ManualEdit.gs` (`onEdit`, `handleLaporanManualEdit_`)_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    EVT(["Simple Trigger onEdit(e)"]):::entry
    G1{"verifyAppSignature()\n& isManualEditEnabled_()?"}:::guard
    G2{"Sheet == 'Laporan',\nrow >= 7, numRows == 1?"}:::guard
    IGN(["Ignore edit"]):::err

    BRANCH{"Edited Column?"}:::guard

    ACT_LOC["Col F (Lokasi) edited\nLookup Master point by rawLoc"]:::ok
    LOC_VALID{"Point found\nin Master?"}:::guard
    LOC_ERR(["Toast unknown Lokasi warning"]):::err
    LOC_STAMP["Under withLock_:\nStamp No, IdLaporan, Tanggal, Bangunan,\nJob, Pekerjaan, Tanggal Mulai, Status defaults\nRegister 1 _Pekerjaan (WI-xxxx) + _Audit (source='manual')"]:::store

    ACT_USR["Col D (User) edited\nCheck isRegisteredOperator_(uname)\nIf registered & Col E blank -> stamp Astatus ✅\nCall rememberOperator_(uname)"]:::ok

    ACT_PRG["Col L (Progres) edited\ntoNumber_(rawProg)"]:::ok
    PRG_VALID{"Valid finite number\n0 <= progres <= 100?"}:::guard
    PRG_ERR(["Toast warning: 'Harus angka 0-100 (%)'"]):::err
    PRG_OK["Normalize string e.g. '40%' -> round2_(40) in cell"]:::ok

    EVT --> G1
    G1 -- "Locked / Disabled" --> IGN
    G1 -- "OK" --> G2
    G2 -- "Out of range / multi-row" --> IGN
    G2 -- "Single row 7+" --> BRANCH

    BRANCH -- "Col F Lokasi" --> ACT_LOC --> LOC_VALID
    LOC_VALID -- "Missing" --> LOC_ERR
    LOC_VALID -- "Found" --> LOC_STAMP

    BRANCH -- "Col D User" --> ACT_USR

    BRANCH -- "Col L Progres" --> ACT_PRG --> PRG_VALID
    PRG_VALID -- "Invalid" --> PRG_ERR
    PRG_VALID -- "Valid" --> PRG_OK
```

---

## 8. Building Progress Aggregation & Rekap Flow

_Sumber: `Service.gs` (`svcGetRekapGedung`, `svcGetRecentReports`, `svcGetPekerjaanDetail`), `RekapDialog.html`_

```mermaid
flowchart LR
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    SRC_M[("Master.active\nSeed totalTitik per Gedung")]:::store
    SRC_L[("Laporan (newest-first)\nAll progress rows")]:::store
    SRC_A[("_Audit (O(1) map by IdLaporan)\nidPekerjaan, photo SHA, source, inputAt")]:::store

    AGG["svcGetRekapGedung()\nPer building:\n1. Count laporan & compute rataRataProgres = round2(sum/n)\n2. First seen report per Lokasi sets latestByTitik\n3. Compute titikDilaporkan & latestProgresAvg"]:::ok

    SORT["Sort buildings:\nlaporan DESC, gedung ASC"]:::ok

    DET["svcGetRecentReports / svcGetPekerjaanDetail\nJoin Laporan rows with single-pass _Audit map\n(zero N+1 sheet reads)"]:::ok

    UI(["Render in RekapDialog.html (2200x1440)\nor return via Webhook wpl.rekap / wpl.jobs.detail"]):::io

    SRC_M --> AGG
    SRC_L --> AGG --> SORT --> UI
    SRC_L --> DET
    SRC_A --> DET --> UI
```

---

## 9. Authenticated HTTP Webhook Bridge (doGet & doPost)

_Sumber: `Webhook.gs` (`doGet`, `doPost`, `webhookHandlePost_`, `webhookDispatch_`), `About.gs`_

```mermaid
sequenceDiagram
    autonumber
    participant Client as App Bridge (apps/api / Bot)
    participant WH as WPL Webhook.gs
    participant Cache as ScriptCache (Nonce Store)
    participant Seal as About.gs (_SYSTEM_SEAL)
    participant Svc as Service.gs Contracts

    alt HTTP GET ?ping=1
        Client->>WH: GET /exec
        WH-->>Client: 200 { service: wpl-webhook, version: 1.0.0, status: ready }
    else HTTP POST Signed Envelope
        Client->>WH: POST { v: 1, action, auth: { ts, nonce, sig }, payload }
        WH->>WH: 1. Check JSON v==1 & WEBHOOK_HMAC_SECRET len >= 32
        WH->>WH: 2. Check clock skew |now - ts| <= 300s (TIMESTAMP_EXPIRED)
        WH->>WH: 3. Check nonce 16..128 chars & sig 64 hex chars
        WH->>WH: 4. Build ts.nonce.action.canonicalJson -> verify HMAC-SHA256 timing-safe
        alt Signature or Timestamp Invalid
            WH-->>Client: { v: 1, ok: false, code: SIGNATURE_INVALID / TIMESTAMP_EXPIRED }
        else Valid HMAC
            WH->>Cache: 5. Claim nonce post-HMAC (prevents unauth nonce DoS)
            alt Replay detected
                Cache-->>WH: false -> NONCE_REPLAYED
            else Fresh nonce
                WH->>WH: 6. Reject actions in WEBHOOK_FORBIDDEN_WPL -> ACTION_FORBIDDEN
                WH->>Seal: 7. verifyAppSignature() salted SHA-256 check
                alt Seal Modified
                    Seal-->>WH: false -> SIGNATURE_INVALID
                else Seal Valid
                    WH->>Svc: 8. Dispatch wpl.health, wpl.bootstrap, wpl.master.*, wpl.operators.list, wpl.jobs.*, wpl.volume.calc, wpl.report.*, wpl.rekap
                    Svc-->>WH: Normalize { ok, data, code, message } -> V1 envelope
                    WH-->>Client: 200 { v: 1, ok, action, data, code, message }
                end
            end
        end
    end
```

---

## 10. Setup, Dummy Data Isolation & About.gs Tamper Seal

_Sumber: `Setup.gs` (`wplSetup`), `DummyData.gs`, `About.gs` (`verifyAppSignature`, `_SYSTEM_SEAL`)_

```mermaid
flowchart TD
    classDef entry fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
    classDef guard fill:#92400e,stroke:#fbbf24,color:#ffffff
    classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
    classDef err fill:#7f1d1d,stroke:#f87171,color:#ffffff
    classDef store fill:#4c1d95,stroke:#a78bfa,color:#ffffff
    classDef io fill:#0f766e,stroke:#2dd4bf,color:#ffffff

    subgraph sg_seal["About.gs Deterministic SHA-256 Seal"]
        A1["_decodeSeedChunks(_SYSTEM_SEAL._M_SEED)\nNormalize AUTHOR | INSTITUTION | FACULTY | APP_NAME | YEAR"]:::guard
        A2{"SHA-256 == EXPECTED_META_SEAL\nAND AboutDialog template intact?"}:::guard
        A_LOCK["Total Lockdown:\nMenu becomes '⛔ WPL (Terkunci)'\nguarded_(), onEdit(), Webhook reject all calls"]:::err
        A_OK["System Unlocked"]:::ok
    end

    subgraph sg_setup["Idempotent wplSetup()"]
        S1["Format Laporan (17 cols) & write Catatan\nEnsure Master, Operator, _Pekerjaan, _Audit exist"]:::ok
        S2["Hide _Pekerjaan & _Audit tabs\nVerify Drive 'WPL-Foto-Laporan' & Master link status"]:::store
    end

    subgraph sg_dummy["DummyData.gs Marker-Only Isolation"]
        D1["wplGenerateDummy(count)\nCalls real svcSubmitReport() with\n'[DUMMY-XXXXXXXX]' in Keterangan & source='dummy' in _Audit"]:::io
        D2["wplInspectDummy()\nCount batch markers without edits"]:::ok
        D3["wplRemoveDummy()\nDelete ONLY rows matching '[DUMMY-...]' bottom-up\nReal technician reports untouched"]:::err
    end

    A1 --> A2
    A2 -- "Mismatch" --> A_LOCK
    A2 -- "Valid" --> A_OK
    A_OK --> S1 --> S2
    A_OK --> D1 --> D2 --> D3
```
