---
title: System Flow Diagrams - Opname + WPL Ecosystem
aliases:
  - Flow Diagrams
  - System Architecture Flows
tags:
  - opname
  - wpl
  - wabot
  - architecture
  - flow-diagram
  - mermaid
updated: 2026-12-23
---

# System Flow Diagrams — `Opname/` + `WPL/` + `app/`

> [!info] Obsidian Flow Reference (Diagram-Only)
> Dokumen ini berisi **14 diagram alur teknis lengkap** untuk seluruh ekosistem **Stock Opname**, **Work Progress Log (WPL)**, **Multi-Channel Bot (WhatsApp WAHA + Telegram Bot + Mini Apps + `apps/bot`)**, **PWA Companion (`apps/web`)**, **BFF API Gateway (`apps/api`)**, dan **Google Apps Script (`Opname/` & `WPL/`)**.
> Disusun khusus untuk **Obsidian Canvas / Mermaid Viewer** (tema terang maupun gelap).

> [!tip] Quick Navigation
> 1. [[#1. End-to-End Architecture & Network Isolation]]
> 2. [[#2. Container Boot, Daily PC Off/On Cycles & WAHA Session Auto-Resume]]
> 3. [[#3. Web PWA Authentication, JWT Rotation & RBAC Enforcement]]
> 4. [[#4. Signed GAS Webhook Bridge, Idempotency & Read-Cache Fallback]]
> 5. [[#5. WhatsApp Inbound Pipeline, HMAC, Deduplication & @lid Resolution]]
> 6. [[#6. Multi-Channel Non-Trapping Command Router (U1)]]
> 7. [[#7. WhatsApp & Telegram Stock Opname Wizard & Barcode/OCR Photo Pipeline]]
> 8. [[#8. WhatsApp & Telegram WPL Progress Wizard (!lapor, !lanjut, !rekap)]]
> 9. [[#9. PWA Offline-First IndexedDB Outbox & Auto-Sync Replay]]
> 10. [[#10. A4 Material Print Cards (4/A4 T-Card) Dual-Path Flow]]
> 11. [[#11. Dual-Engine FAQ & Procurement Tracker (!faq + /faq)]]
> 12. [[#12. Google Sheets Sheet-Native onEdit, Batch Lock & Integrity Seal]]
> 13. [[#13. Telegram Bot Inbound, /start Approval & Dual-Channel Routing]]
> 14. [[#14. Telegram Live Token Hot-Reload, Bot Admin Control Center & Mini App Auth]]

---

## 1. End-to-End Architecture & Network Isolation

```mermaid
flowchart LR
  classDef client fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef access fill:#312e81,stroke:#a5b4fc,color:#ffffff
  classDef svc fill:#0f766e,stroke:#5eead4,color:#ffffff
  classDef vol fill:#92400e,stroke:#fcd34d,color:#ffffff
  classDef cloud fill:#374151,stroke:#d1d5db,color:#ffffff

  subgraph sg_clients["1. Clients & Field Devices"]
    WA_USER["Operator WhatsApp Phone - Any Network"]:::client
    TG_USER["Operator Telegram App - Any Network"]:::client
    PC_BROWSER["Office PC Chrome / Edge - localhost:8080"]:::client
    PHONE_PWA["Field Phone PWA Browser"]:::client
    SHEET_UI["Google Sheets UI - Desktop"]:::client
  end

  subgraph sg_access["2. Host Ingress Options - Windows Docker or Podman"]
    MODE_LOCAL["Mode 1: Port 8080:8080 Localhost & LAN - No Domain"]:::access
    MODE_QT["Mode 2: quicktunnel - trycloudflare.com Free HTTPS"]:::access
    MODE_CF["Mode 3: Custom Domain - CLOUDFLARED_TOKEN Zero Trust"]:::access
  end

  subgraph sg_docker["3. Isolated Container Bridge Network - app_net"]
    WEB["web - Nginx Unprivileged :8080 + /api + /webhook/telegram"]:::svc
    API["api - Fastify Node 26 :4000 + Migrations 001..004 + GasBridge"]:::svc
    BOT["bot - Node 26 :4100 + BotTransport WA & TG + Router + OCR"]:::svc
    WAHA["waha - profile: waha Optional - GOWS :3000 - No Dashboard"]:::svc
  end

  subgraph sg_vols["4. Persistent Volumes - Survives Off/On Cycles"]
    VOL_DB["app_data -> /data/app.db SQLite WAL"]:::vol
    VOL_WAHA["waha_sessions -> /app/.sessions WA Auth"]:::vol
  end

  subgraph sg_cloud["5. External Cloud Services - Outbound HTTPS Only"]
    WA_SERVERS["WhatsApp Web / Multi-Device Servers"]:::cloud
    TG_API["Telegram Bot API - Polling or Webhook"]:::cloud
    GAS_OPN["Opname GAS Web App /exec + Webhook.gs"]:::cloud
    GAS_WPL["WPL GAS Web App /exec + Webhook.gs"]:::cloud
    GS_OPN["Google Sheet OpName + Drive Opname Foto"]:::cloud
    GS_WPL["Google Sheet WaBot + Drive WPL-Foto-Laporan + Master"]:::cloud
  end

  WA_USER <-->|"Encrypted WA Chat"| WA_SERVERS
  WA_SERVERS <-->|"Outbound Socket"| WAHA
  TG_USER <-->|"Telegram Chat & Inline Keyboards"| TG_API

  PC_BROWSER -->|"HTTP"| MODE_LOCAL --> WEB
  PHONE_PWA -->|"HTTP LAN"| MODE_LOCAL
  PHONE_PWA -->|"HTTPS"| MODE_QT --> WEB
  PHONE_PWA -->|"HTTPS Domain"| MODE_CF --> WEB

  WEB -->|"/api/* Reverse Proxy"| API
  WEB -->|"/webhook/telegram Proxy"| BOT
  WAHA -->|"POST /webhook/waha + X-Webhook-Hmac"| BOT
  TG_API <-->|"getUpdates Polling or Webhook"| BOT
  BOT <-->|"Internal HTTP + X-Internal-Bot-Secret"| API
  BOT -->|"Send Reply + WAHA_API_KEY"| WAHA
  API -->|"QR / Status / LID Lookup + WAHA_API_KEY"| WAHA

  API <--> VOL_DB
  WAHA <--> VOL_WAHA

  API -->|"Signed POST + 302 Redirect Follow"| GAS_OPN --> GS_OPN
  API -->|"Signed POST + 302 Redirect Follow"| GAS_WPL --> GS_WPL
  SHEET_UI <--> GS_OPN
  SHEET_UI <--> GS_WPL
```

---

## 2. Container Boot, Daily PC Off/On Cycles & WAHA Session Auto-Resume

```mermaid
flowchart TD
  classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
  classDef warn fill:#92400e,stroke:#fbbf24,color:#ffffff
  classDef step fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef stop fill:#7f1d1d,stroke:#f87171,color:#ffffff

  BOOT["Windows PC Powers On & Signs In"]:::step --> ENGINE["Docker Desktop / Podman Machine Starts"]:::step
  ENGINE --> RESTART["Compose restart: unless-stopped Resumes 4 Services"]:::step

  RESTART --> API_BOOT["api Starts -> Opens /data/app.db -> Runs Migrations 001 + 002"]:::step
  RESTART --> WAHA_BOOT["waha Starts -> Reads waha_sessions:/app/.sessions"]:::step
  WAHA_BOOT --> WAHA_ENV["ENV: WHATSAPP_START_SESSION=default + WHATSAPP_RESTART_ALL_SESSIONS=true"]:::step

  WAHA_ENV --> CHK_LINKED{"Linked Session Valid in Volume?"}
  CHK_LINKED -->|"Yes & Phone Online <= 14 Days"| STATE_WORKING["WAHA Status: WORKING - Auto-Resumed"]:::ok
  CHK_LINKED -->|"First Boot or Unlinked or > 14 Days"| STATE_WAIT["WAHA Status: STOPPED / STARTING / SCAN_QR_CODE"]:::warn

  STATE_WAIT --> ADMIN_CLICK["Admin Clicks Tampilkan QR Pairing on /admin"]:::step
  ADMIN_CLICK --> QR_TRY["HttpWahaClient.getQr -> GET /api/default/auth/qr"]:::step
  QR_TRY --> QR_OK{"HTTP Status?"}
  QR_OK -->|"200 OK"| RENDER_QR["Return data:image/png Base64 QR -> Scan with Phone"]:::ok
  QR_OK -->|"404 or 422"| CHK_STAT["HttpWahaClient.getStatus"]:::warn
  CHK_STAT -->|"WORKING"| ERR_409["Return HTTP 409: Already WORKING"]:::ok
  CHK_STAT -->|"STOPPED or FAILED"| AUTO_START["POST /api/sessions/default/start or POST /api/sessions"]:::step
  AUTO_START --> POLL_LOOP["Retry QR up to 4x Every qrRetryDelayMs"]:::step
  POLL_LOOP -->|"200 OK"| RENDER_QR
  POLL_LOOP -->|"Still STARTING"| ERR_RETRY["Return Clear Status Message: Click QR Again in 3-5s"]:::warn

  STATE_WORKING --> DOWN_SAFE{"How Operator Stops Stack?"}
  DOWN_SAFE -->|"PC Shutdown or compose down without -v"| PRESERVED["Sessions + SQLite DB Intact for Next Boot"]:::ok
  DOWN_SAFE -->|"compose down -v"| WIPED["Volumes Deleted - Must Re-Seed & Re-Scan QR"]:::stop
```

---

## 3. Web PWA Authentication, JWT Rotation & RBAC Enforcement

```mermaid
sequenceDiagram
  autonumber
  participant Browser as Vue 3 PWA + Router Guard
  participant Nginx as Nginx Reverse Proxy :8080
  participant API as Fastify API :4000
  participant DB as SQLite users & refresh_tokens

  Browser->>Nginx: Navigate to Protected Route (/opname, /wpl, /faq, /admin)
  Nginx->>API: GET /api/auth/me (HttpOnly Access Cookie)
  alt Access Token Valid
    API-->>Browser: 200 OK { user, role, allowOpname, allowWpl }
  else 401 Missing or Expired Access Token
    Browser->>Nginx: Redirect to /login?redirect=...
    Browser->>API: POST /api/auth/login { username, password }
    API->>DB: SELECT user WHERE LOWER(username) = ? AND active = 1
    API->>API: Argon2id.verify(password, password_hash)
    alt Invalid User or Password
      API->>DB: INSERT audit_events (auth.login, ok=0)
      API-->>Browser: 401 UNAUTHORIZED
    else Valid Credentials
      API->>API: Sign Access JWT (15m) + Refresh JWT (7d)
      API->>DB: Save SHA-256(refreshToken) in refresh_tokens + audit_events (ok=1)
      API-->>Browser: 200 OK + Set-Cookie (HttpOnly, SameSite=Lax, Secure in Prod)
    end
  end

  Note over Browser,DB: Silent Token Refresh & Theft Detection
  Browser->>API: POST /api/auth/refresh (Refresh Cookie)
  API->>DB: Lookup SHA-256(refreshToken)
  alt Token Already Revoked (Replay / Theft)
    API->>DB: Revoke ALL refresh_tokens for userId
    API-->>Browser: 401 Clear Cookies -> Force Re-Login
  else Valid Unrevoked Refresh Token
    API->>DB: Mark old token revokedAt + Insert new SHA-256 hash
    API-->>Browser: 200 OK + Rotated Access & Refresh Cookies
  end

  Note over Browser,API: RBAC Enforcement Matrix
  Browser->>API: Route Request (/api/opname/*, /api/wpl/*, /api/admin/*)
  API->>API: Check requireRole + allowOpname / allowWpl Flags
  API-->>Browser: admin=All | gudang=Opname+WPL(opt) | teknisi=WPL | viewer=Read-Only
```

---

## 4. Signed GAS Webhook Bridge, Idempotency & Read-Cache Fallback

```mermaid
sequenceDiagram
  autonumber
  participant Caller as PWA Client or Bot Worker
  participant API as apps/api GasBridge
  participant SQLite as SQLite idempotency & read_cache
  participant Signer as @app/shared Signer + Fetch
  participant GAS as Opname/WPL Webhook.gs /exec
  participant Sheet as Google Sheet + LockService

  alt Read Operation (callReadWithCache: list, bootstrap, rekap)
    Caller->>API: Request Read Data
    API->>Signer: POST Signed Payload { v:1, auth:{ts,nonce,sig}, action, payload }
    Signer->>GAS: HTTPS POST (Follow 302 Redirect, AbortController 25s)
    GAS->>GAS: verifyAppSignature() + Timestamp <= 300s + Nonce Anti-Replay + HMAC Match
    alt GAS Responds 200 ok:true
      GAS-->>Signer: { ok:true, data }
      Signer-->>API: Normalized ApiEnvelope
      API->>SQLite: setReadCache(cacheKey, data, ttl=300s)
      API-->>Caller: 200 OK (meta.source = "gas-live")
    else GAS Timeout or Offline
      API->>SQLite: getReadCache(cacheKey)
      alt Cached Entry Available
        API-->>Caller: 200 OK (meta.source = "api-cache")
      else Cache Miss
        API-->>Caller: 504 GATEWAY TIMEOUT / OFFLINE
      end
    end
  else Write Mutation (executeIdempotentWrite: opname.apply, opname.add, wpl.submit)
    Caller->>API: Request Mutation with Unique txnId
    API->>SQLite: getIdempotencyEntry(txnId, action)
    alt Already Cached in SQLite
      API-->>Caller: 200 OK Cached Response (meta.source = "api-cache", GAS Not Called)
    else New txnId
      API->>Signer: Sign & POST Payload to /exec (45s Timeout on Photo Upload)
      Signer->>GAS: doPost(e)
      alt Forbidden Action (opnameSetup, opnamePrintCards, wplSetup, format)
        GAS-->>Signer: { ok:false, error: ACTION_FORBIDDEN }
      else Valid Allowed Action
        GAS->>Sheet: Acquire LockService.tryLock(20s) + Batch setValues() + Upload Drive Photo
        alt Duplicate txnId Caught in Sheet Cache
          Sheet-->>GAS: DUPLICATE_TXN / DUPLICATE_SUBMIT
          GAS-->>API: Error -> Check SQLite cache or return HTTP 409 Conflict
        else Mutation Committed
          Sheet-->>GAS: { ok:true, data }
          API->>SQLite: saveIdempotencyEntry(txnId, action, data, 24h) + audit_events
          API-->>Caller: 200 OK (meta.source = "gas-live")
        end
      end
    end
  end
```

---

## 5. WhatsApp Inbound Pipeline, HMAC, Deduplication & `@lid` Resolution

```mermaid
flowchart TD
  classDef sec fill:#7f1d1d,stroke:#f87171,color:#ffffff
  classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
  classDef proc fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef store fill:#4c1d95,stroke:#c4b5fd,color:#ffffff

  WA_IN["WAHA GOWS Webhook Event -> POST http://bot:4100/webhook/waha"]:::proc --> VERIFY_HMAC{"Verify X-Webhook-Hmac Against Raw Body?"}
  VERIFY_HMAC -->|"Mismatch"| REJECT_401["Return HTTP 401 Invalid HMAC"]:::sec
  VERIFY_HMAC -->|"Valid"| CHK_MSG{"Event=message, Not fromMe, Not Status Broadcast?"}

  CHK_MSG -->|"No or Group Disallowed (WA_ALLOW_GROUPS=false)"| IGNORE["Acknowledge & Ignore Event"]:::proc
  CHK_MSG -->|"Yes"| DEDUP{"claimMessageOnce(messageId) Within 10m TTL?"}
  DEDUP -->|"Duplicate Retry"| SKIP_DUP["Return deduplicated:true - Zero Double Reply"]:::ok
  DEDUP -->|"First Seen"| RESOLVE["Bot Calls API: POST /internal/bot/identity/resolve { rawFrom, pushName }"]:::proc

  RESOLVE --> CHK_ID_TYPE{"rawFrom Format?"}
  CHK_ID_TYPE -->|"Ends with @c.us or @s.whatsapp.net"| EXT_DIGITS["Normalize Digits to 628..."]:::proc
  CHK_ID_TYPE -->|"Ends with @lid"| CHK_LID_MAP["Query SQLite lid_mappings"]:::store

  CHK_LID_MAP -->|"Found"| EXT_DIGITS
  CHK_LID_MAP -->|"Not Found"| WAHA_LID["Query WAHA GET /api/default/lids/id"]:::proc
  WAHA_LID -->|"Resolved"| SAVE_LID["Save in lid_mappings"]:::store --> EXT_DIGITS
  WAHA_LID -->|"Unresolved"| SAVE_PENDING["Save in pending_lids Table for Admin /admin Linking"]:::store --> UNAUTH

  EXT_DIGITS --> CHK_BIND["Lookup SQLite phone_bindings WHERE phone_e164=? AND active=1"]:::store
  CHK_BIND -->|"Found Active Operator"| AUTH_OK["Authorized Operator Context { role, allowOpname, allowWpl } -> CommandRouter"]:::ok
  CHK_BIND -->|"Not Listed or Inactive"| UNAUTH["Send Polite Unauthorized View to envelope.rawFrom"]:::sec
```

---

## 6. Multi-Channel Non-Trapping Command Router (`U1`)

```mermaid
flowchart TD
  classDef win fill:#065f46,stroke:#34d399,color:#ffffff
  classDef info fill:#0f766e,stroke:#5eead4,color:#ffffff
  classDef route fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef wizard fill:#4c1d95,stroke:#c4b5fd,color:#ffffff

  START["Authorized Message - WhatsApp or Telegram -> CommandRouter.handleEnvelope"]:::route --> NORM["Normalize !cmd and /cmd@Bot -> Canonical !cmd"]:::route
  NORM --> STEP1{"Step 1: Global Escape Command? !menu / !start / !batal / !help / !status"}

  STEP1 -->|"!menu or !start"| DO_MENU["Delete Active Wizard Session -> Send Main Menu + Keyboards"]:::win
  STEP1 -->|"!batal or !cancel"| DO_CANCEL["Delete Active Wizard Session -> Send Cancel Confirmation"]:::win
  STEP1 -->|"!help or !bantuan"| DO_HELP["Keep Session -> Send Help View"]:::win
  STEP1 -->|"!status"| DO_STATUS["Probe Opname + WPL + Active Session -> Send Status View"]:::win
  STEP1 -->|"No"| STEP2{"Step 2: Non-Destructive Lookup? !faq / faq / ?"}

  STEP2 -->|"Yes"| DO_FAQ["Keep Active Wizard Session Intact! Query POST /internal/bot/faq/search -> Send FAQ"]:::info
  STEP2 -->|"No"| STEP3{"Step 3: Module Switch? !cari !opname !tambah !lapor !lanjut !rekap"}

  STEP3 -->|"Yes"| CLR_OLD["Cancel Any Active Session -> Verify allowOpname / allowWpl -> Start Target Flow"]:::route
  STEP3 -->|"No"| STEP4{"Step 4: Active Wizard Session Exists in SQLite?"}

  STEP4 -->|"module = stock"| FLOW_STOCK["Verify allowOpname -> handleStockStep(ctx, session)"]:::wizard
  STEP4 -->|"module = wpl & WPL_LANJUT_PICK"| FLOW_LANJUT["Verify allowWpl -> handleWplLanjutPick(ctx, session)"]:::wizard
  STEP4 -->|"module = wpl & Other Step"| FLOW_WPL["Verify allowWpl -> handleWplStep(ctx, session)"]:::wizard

  STEP4 -->|"No Active Session - Step 5 IDLE"| CHK_MEDIA{"Message Has Photo Media?"}
  CHK_MEDIA -->|"Yes & allowOpname"| FLOW_PHOTO["handlePhotoScan -> Sharp + ZXing + OCR -> Opname Search"]:::info
  CHK_MEDIA -->|"No & Text & allowOpname"| FLOW_TEXT["Treat Text as Search Query -> startCari(ctx, text)"]:::info
  CHK_MEDIA -->|"No Opname Access"| SEND_MENU["Show Allowed Main Menu View"]:::route
```

---

## 7. WhatsApp & Telegram Stock Opname Wizard & Barcode/OCR Photo Pipeline

### 7A. Opname Wizard State Machine

```mermaid
stateDiagram-v2
  [*] --> IDLE

  state "IDLE - Text/Command or Photo" as IDLE
  state "OPNAME_AWAIT_QUERY - Waiting search keyword" as AWAIT_Q
  state "OPNAME_SELECT_ITEM - Pick 1..10 matching items" as SEL_ITEM
  state "OPNAME_AWAIT_ACTION - Enter +N, -N, =N, rusak, normal" as AWAIT_ACT
  state "OPNAME_CONFIRM_MOVE - Confirm movement (+/-/=) + optional note" as CONF_MOVE
  state "OPNAME_CONFIRM_BAD - Confirm good <-> bad flag toggle" as CONF_BAD

  IDLE --> AWAIT_Q : !opname or !cari without query
  IDLE --> SEL_ITEM : !cari keyword or Photo Scan > 1 match
  IDLE --> AWAIT_ACT : Scan exact 1 match (selected directly)
  IDLE --> CONF_MOVE : Direct !opname id qty shortcut
  IDLE --> ADD_LOKASI : !tambah

  AWAIT_Q --> SEL_ITEM : Search returns 1..10 items
  SEL_ITEM --> AWAIT_ACT : Pick valid index 1..N
  AWAIT_ACT --> CONF_BAD : Input rusak or normal
  AWAIT_ACT --> CONF_MOVE : Input +N / -N / =N

  CONF_MOVE --> IDLE : Confirm Y -> opname.apply (idempotent WA txnId)
  CONF_BAD --> IDLE : Confirm Y -> opname.setBad (idempotent WA txnId)

  state "ADD_LOKASI - Shelf / Location" as ADD_LOKASI
  state "ADD_SPEC - Material Name & Spec" as ADD_SPEC
  state "ADD_KODE - Material Code or -" as ADD_KODE
  state "ADD_QTY - Initial Quantity >= 0" as ADD_QTY
  state "ADD_UOM - Unit (default Pcs)" as ADD_UOM
  state "ADD_NOTE_PHOTO - Note or Photo Attachment or -" as ADD_NP
  state "ADD_CONFIRM - Review & Save New Item" as ADD_CONF

  ADD_LOKASI --> ADD_SPEC
  ADD_SPEC --> ADD_KODE
  ADD_KODE --> ADD_QTY
  ADD_QTY --> ADD_UOM
  ADD_UOM --> ADD_NP
  ADD_NP --> ADD_CONF
  ADD_CONF --> IDLE : Confirm Y -> opname.add -> Generate 5-digit Id
```

### 7B. Photo Barcode & OCR Pipeline (`barcodePipeline.ts` & `compressImage.ts`)

```mermaid
flowchart LR
  classDef img fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef dec fill:#065f46,stroke:#34d399,color:#ffffff
  classDef fb fill:#92400e,stroke:#fbbf24,color:#ffffff

  MEDIA_IN["Inbound WA Photo Buffer"]:::img --> SHARP_PREP["Sharp Resize <= 1200px + Rotate + JPEG <= 500 KB"]:::img
  SHARP_PREP --> ZXING["Fast Path: @zxing/library QR & Code128 Decoder"]:::dec
  ZXING -->|"Code Found (e.g. 00042 or Part Code)"| SEARCH_GAS["Call opname.search -> OPNAME_SELECT_ITEM"]:::dec
  ZXING -->|"NotFoundException"| OCR_PREP["Sharp Grayscale + Contrast Boost for Label Text"]:::fb
  OCR_PREP --> TESSERACT["Fallback: tesseract.js OCR Token Extraction"]:::fb
  TESSERACT -->|"Tokens Found"| SEARCH_GAS
  TESSERACT -->|"Empty / Unreadable"| ASK_MANUAL["Prompt Operator to Type Name / ID Manually"]:::fb
```

---

## 8. WhatsApp & Telegram WPL Progress Wizard (`!lapor`, `!lanjut`, `!rekap`)

```mermaid
stateDiagram-v2
  [*] --> WPL_IDLE

  state "IDLE - Ready for WPL Commands" as WPL_IDLE
  state "WPL_GEDUNG - Pick Building from Master" as GDG
  state "WPL_SUB - Pick Mekanikal / Elektrikal" as SUB
  state "WPL_TITIK - Pick or Search Titik Lokasi (with Alias & Kode)" as TTK
  state "WPL_PEKERJAAN - Confirm/Edit Job Name & ID WI-xxxx" as PKJ
  state "WPL_LANJUT_PICK - Pick Ongoing Work Item (< 100%)" as LNJ
  state "WPL_PROGRES - Enter 0..100% or Volume done/total" as PRG
  state "WPL_STATUS - Status (Selesai / Progress / Pending)" as STS
  state "WPL_KETERANGAN - Notes / Issues or -" as KET
  state "WPL_FOTO - Photo (Sharp <=1200px <=500KB JPEG) or -" as FOT
  state "WPL_CONFIRM - Preview Summary -> Confirm Submit" as CNF

  WPL_IDLE --> GDG : !lapor -> wpl.bootstrap
  WPL_IDLE --> LNJ : !lanjut -> List Ongoing Items
  WPL_IDLE --> WPL_IDLE : !rekap -> wpl.rekap Direct Table View

  GDG --> SUB : Pick Building
  SUB --> TTK : Pick Mekanikal / Elektrikal
  TTK --> PKJ : Pick Point
  PKJ --> PRG : Confirm Work Item & Optional Volume Target
  LNJ --> PRG : Pick Existing WI-xxxx Item

  PRG --> STS : Direct % (e.g. 75%) or Ratio (3/4 -> computeVolumePercent 75%)
  STS --> KET : Pick Job Status
  KET --> FOT : Enter Notes or -
  FOT --> CNF : Upload Photo Base64 or - (Skip)
  CNF --> WPL_IDLE : Confirm Y -> wpl.submit (Idempotent WA txnId + Drive SHA-256)
```

---

## 9. PWA Offline-First IndexedDB Outbox & Auto-Sync Replay

```mermaid
sequenceDiagram
  autonumber
  participant UI as PWA Form / CountModal
  participant Store as Pinia outboxStore + Network Listener
  participant IDB as IndexedDB Outbox Store
  participant API as Fastify API + GasBridge

  Note over UI,API: User Submits Stock Movement or WPL Progress
  UI->>UI: Generate Client ULID txnId
  alt Browser Online & API Reachable
    UI->>API: POST /api/opname/move | /api/opname/items | /api/wpl/reports { txnId, ... }
    alt 200 OK
      API-->>UI: { ok:true, data, meta:{source:"gas-live"} }
    else Network Error / Navigator Offline
      UI->>IDB: enqueueOutboxEntry({ txnId, module, action, payload, status:"pending" })
      IDB-->>Store: Update Outbox Badge Count
    end
  else Navigator Offline
    UI->>IDB: enqueueOutboxEntry({ txnId, module, action, payload, status:"pending" })
    IDB-->>Store: Show Saved Locally Badge on /outbox
  end

  Note over UI,API: Auto-Sync on window "online" Event or Manual "Kirim Sekarang"
  Store->>IDB: listOutboxEntries (Sorted Chronologically)
  loop For Each Queued Entry
    Store->>IDB: Set status = "syncing", attempts + 1
    Store->>API: Replay Exact Same Payload + Original txnId
    alt 200 OK
      API-->>Store: Committed (or Served from SQLite idempotency_cache)
      Store->>IDB: removeOutboxEntry(txnId) (synced++)
    else 409 DUPLICATE_TXN / DUPLICATE_SUBMIT
      API-->>Store: Already Processed Previously in GAS
      Store->>IDB: removeOutboxEntry(txnId) (reconciled++)
    else OFFLINE / TIMEOUT Error
      API-->>Store: Still Disconnected
      Store->>IDB: Reset status = "pending" & BREAK Loop (pausedOffline=true)
    else Permanent Validation / RBAC 4xx Error
      API-->>Store: Reject Reason
      Store->>IDB: Set status = "failed" + lastError (Isolate Entry, Continue Queue)
    end
  end
```

---

## 10. A4 Material Print Cards (4/A4 T-Card) Dual-Path Flow

```mermaid
flowchart TD
  classDef pwa fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef shared fill:#065f46,stroke:#34d399,color:#ffffff
  classDef gas fill:#92400e,stroke:#fbbf24,color:#ffffff
  classDef sec fill:#7f1d1d,stroke:#f87171,color:#ffffff

  subgraph sg_pwa["Path A: PWA Offline Print (/opname/print)"]
    PWA_LIST["OpnameListView -> Cetak Kartu A4"]:::pwa --> PWA_VIEW["OpnamePrintView.vue"]:::pwa
    PWA_VIEW --> RANGE_PWA["@app/shared: parsePrintRange('1-4, 7') or IDs"]:::shared
    RANGE_PWA --> PAD_PWA["@app/shared: normalizeTCardPages(items, 4) + Blank Cut-Line Slots"]:::shared
    PAD_PWA --> CODE128_PWA["@app/shared: encodeCode128 (ISO/IEC 15417 Code128B, Canonical 5-digit ID or Kode)"]:::shared
    CODE128_PWA --> SVG_PWA["Render Declarative SVG rect Bars + 15-Row Ledger - Zero CDN, Zero v-html"]:::shared
    SVG_PWA --> PRINT_A4["window.print() -> A4 Portrait Grid (margin 0)"]:::pwa
  end

  subgraph sg_gas["Path B: Google Sheets Menu (Sheet-Native Parity)"]
    MENU["Menu: Data Item -> Cetak Kartu Material (4/A4)"]:::gas --> OPN_PC["PrintCard.gs: opnamePrintCards()"]:::gas
    OPN_PC --> SIG_CHK{"verifyAppSignature() Passes?"}
    SIG_CHK -->|"Tampered"| SEAL_BLOCK["Fail SIGNATURE_INVALID"]:::sec
    SIG_CHK -->|"Valid"| BUILD_DATA["opnameBuildPrintCardsData(range, mode) - readAllItems_ + Logo Cache"]:::gas
    BUILD_DATA --> MODAL["PrintCardDialog.html: DOM createElementNS SVG + textContent - Zero innerHTML/CDN"]:::gas
    MODAL --> PRINT_GAS["window.print() -> Identical 4/A4 Portrait Cut Grid"]:::gas
    WEBHOOK["Remote Webhook Call: opnamePrintCards / opname.print"]:::sec -->|"Blocked in Webhook.gs"| FORBID["Reject ACTION_FORBIDDEN"]:::sec
  end
```

---

## 11. Dual-Engine FAQ & Procurement Tracker (`!faq` + `/faq`)

```mermaid
flowchart LR
  classDef src fill:#92400e,stroke:#fbbf24,color:#ffffff
  classDef api fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef db fill:#4c1d95,stroke:#c4b5fd,color:#ffffff
  classDef out fill:#065f46,stroke:#34d399,color:#ffffff

  subgraph sg_ingest["1. Ingestion & SOP Management"]
    XLSX["OLD/ppo/faq.xlsx (721 Rows)"]:::src --> CLI["Zero-Dep CLI: importFaqXlsx.ts (node:zlib OOXML ZIP/XML)"]:::api
    CSV["Admin CSV Export of faq.xlsx"]:::src --> CSV_PARSE["parseProcurementCsv.ts -> POST /api/admin/faq/import-procurement"]:::api
    ADMIN_SOP["Admin UI Section 5: Add / Edit / Delete SOP"]:::src --> SOP_API["POST / PATCH / DELETE /api/admin/faq/sop"]:::api
  end

  subgraph sg_sqlite["2. Unified SQLite Storage (Migration 002)"]
    TBL_SOP["Table: faq_sop_items (7 Seeded Current SOPs - Zero Old !login)"]:::db
    TBL_PROC["Table: procurement_items (Indexed: kode_material, bangunan, status_po)"]:::db
  end

  subgraph sg_query["3. Dual-Channel Fast Search (Sub-5ms Multi-Token)"]
    ENGINE["faqRepo.searchDualFaq(query, limit)"]:::api
    PWA_FAQ["Web PWA /faq: Building & PO Filters + Safe CSV Export"]:::out
    BOT_FAQ["WhatsApp !faq query: Non-Destructive Mid-Wizard Lookup -> faqView.ts"]:::out
  end

  CLI -->|"Atomic Replace"| TBL_PROC
  CSV_PARSE -->|"Atomic Replace"| TBL_PROC
  SOP_API --> TBL_SOP

  TBL_SOP --> ENGINE
  TBL_PROC --> ENGINE

  ENGINE -->|"GET /api/faq/search"| PWA_FAQ
  ENGINE -->|"POST /internal/bot/faq/search"| BOT_FAQ
```

---

## 12. Google Sheets Sheet-Native `onEdit`, Batch Lock & Integrity Seal

```mermaid
flowchart TD
  classDef edit fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef lock fill:#92400e,stroke:#fbbf24,color:#ffffff
  classDef seal fill:#7f1d1d,stroke:#f87171,color:#ffffff
  classDef ok fill:#065f46,stroke:#34d399,color:#ffffff

  USER_EDIT["Operator Types Directly in Google Sheet Row"]:::edit --> SHEET_BRANCH{"Which Spreadsheet?"}

  SHEET_BRANCH -->|"OpName - Main-Interface"| OPN_CHK{"Both Lokasi & Spesification Filled?"}
  OPN_CHK -->|"Incomplete"| OPN_ALLOC["Allocate Monotonic 5-Digit Id (OPN_ID_COUNTER) + Track Pending Row"]:::edit
  OPN_CHK -->|"Complete"| OPN_FLUSH["onEdit Flush: Compute Status (good/low/empty) -> Batch setValues() Under LockService"]:::lock
  OPN_FLUSH --> OPN_LOG["Append History Row to Log-Interface (Never Re-Sorted) + Deferred Row Sort"]:::ok

  SHEET_BRANCH -->|"WaBot - Laporan (17 Cols)"| WPL_EDIT["Normalize Progres 0..100% + Lookup Status Master + Stamp _Audit Tab"]:::lock
  WPL_EDIT --> WPL_MASTER["Admin Runs Master Sync via SpreadsheetApp.openByUrl()"]:::ok

  subgraph sg_seal["About.gs Tamper Seal Guard"]
    SEAL_CHECK["verifyAppSignature(): SHA-256 of ABOUT_CONFIG + Seed Chunks vs _SYSTEM_SEAL + AboutDialog"]:::seal
    SEAL_CHECK -->|"Mismatch"| LOCK_ALL["Lock Dialogs, Menus & All Webhook.gs HTTP Endpoints (SIGNATURE_INVALID)"]:::seal
    SEAL_CHECK -->|"Verified"| ALLOW_ALL["Permit Normal Execution Across Sheet UI & Webhooks"]:::ok
  end
```

---

## 13. Telegram Bot Inbound, `/start` Approval & Dual-Channel Routing

```mermaid
flowchart TD
  classDef sec fill:#7f1d1d,stroke:#f87171,color:#ffffff
  classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
  classDef proc fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef store fill:#4c1d95,stroke:#c4b5fd,color:#ffffff

  TG_MODE{"TELEGRAM_MODE?"}
  TG_MODE -->|"polling (No Domain)"| POLL["TelegramPoller: deleteWebhook -> getUpdates Loop"]:::proc
  TG_MODE -->|"webhook (HTTPS)"| WH["Nginx /webhook/telegram -> POST bot:4100/webhook/telegram"]:::proc
  WH --> WH_SEC{"verifyTelegramSecretToken\nX-Telegram-Bot-Api-Secret-Token?"}
  WH_SEC -->|"Invalid"| REJ_401["Return HTTP 401 Invalid Secret"]:::sec
  WH_SEC -->|"Valid"| PARSE

  POLL --> PARSE["parseTelegramUpdate: Text, Photo <=8MB, callback_query, Strip @Bot"]:::proc
  PARSE --> DEDUP{"claimMessageOnce(channel + messageId)?"}
  DEDUP -->|"Duplicate"| SKIP["Skip Double Reply"]:::ok
  DEDUP -->|"First Seen"| RESOLVE["API POST /internal/bot/identity/resolve { channel: 'telegram', telegramUserId }"]:::proc

  RESOLVE --> CHK_TG{"In SQLite telegram_bindings\nAND active=1?"}
  CHK_TG -->|"Yes"| ROUTE["CommandRouter (transports.telegram) + Inline Keyboards -> Reply & GAS (TG_ txnId)"]:::ok
  CHK_TG -->|"No"| PENDING["Upsert telegram_pending_users -> Admin /admin 1-Click Setujui"]:::store
  PENDING --> UNAUTH["Send Polite Unauthorized Notice with Telegram User ID"]:::sec
```

---

## 14. Telegram Live Token Hot-Reload, Bot Admin Control Center & Mini App Auth

```mermaid
flowchart TD
  classDef sec fill:#7f1d1d,stroke:#f87171,color:#ffffff
  classDef ok fill:#065f46,stroke:#34d399,color:#ffffff
  classDef proc fill:#1e3a5f,stroke:#60a5fa,color:#ffffff
  classDef store fill:#4c1d95,stroke:#c4b5fd,color:#ffffff

  subgraph sg_live_token["1. Live Telegram Token & Mini App Config (Zero Container Restart)"]
    ADM_WEB["Admin Opens Web /admin -> Saves Token / HTTPS Mini App URL"]:::proc
    PUT_CFG["API PUT /api/admin/telegram/config -> Live Telegram getMe Verification"]:::proc
    ENC_DB[("SQLite bot_runtime_config\nAES-256-GCM Encrypted\n(Migration 004)")]:::store
    RELOAD["API POST bot:4100/internal/telegram/reload + X-Internal-Bot-Secret"]:::proc
    HOT_SWAP["TelegramRuntimeManager: Stop Old Poller -> Start New Token + setChatMenuButton"]:::ok

    ADM_WEB --> PUT_CFG --> ENC_DB --> RELOAD --> HOT_SWAP
  end

  subgraph sg_bot_admin["2. Bot Admin Control Center (/admin & Multi-Level Sub-Menus)"]
    BOT_CMD["Admin Taps Panel Admin / Pending Approval / Stock & WPL Sub-Menus"]:::proc
    BOT_RBAC{"Verify binding.role === admin\nin Bot AND API verifyAdminBotActor?"}:::sec
    BOT_ACT["Summary · Health (Masked Token) · 1-Tap Approve/Dismiss · TG/WA Bindings · Audit Log"]:::ok

    BOT_CMD --> BOT_RBAC
    BOT_RBAC -->|"Non-Admin"| DENY_ADM["HTTP 403 / Polite Denial"]:::sec
    BOT_RBAC -->|"Active Admin"| BOT_ACT
  end

  subgraph sg_miniapp["3. Optional Telegram Mini App 1-Tap Login (/app & Buka App Button)"]
    TG_OPEN["User Opens Mini App Web (HTTPS URL Required by Telegram)"]:::proc
    INIT_DATA["Web SDK Sends window.Telegram.WebApp.initData -> POST /api/auth/telegram-webapp"]:::proc
    VERIFY_HMAC{"HMAC-SHA256 WebAppData\n& auth_date <= 300s?"}:::sec
    CHK_BIND{"Active in telegram_bindings?"}:::store
    ISSUE_JWT["Issue Access JWT + Set HttpOnly Cookie + Live Binding Check on Requests"]:::ok

    TG_OPEN --> INIT_DATA --> VERIFY_HMAC
    VERIFY_HMAC -->|"Invalid / Expired"| REJ_401["HTTP 401 Rejected"]:::sec
    VERIFY_HMAC -->|"Valid"| CHK_BIND
    CHK_BIND -->|"Bound & Active"| ISSUE_JWT
    CHK_BIND -->|"Unbound"| PEND_CAP["Capture to telegram_pending_users + HTTP 403"]:::sec
  end
```
