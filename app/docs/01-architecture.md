# 01 — Arsitektur Sistem `app/` (`wabot` + Web/Mobile PWA Companion)

> **Cakupan:** Arsitektur lintas-proses, kepemilikan data (*source of truth*), model TypeScript kanonik tunggal, alur *idempotency* & sinkronisasi offline, serta struktur monorepo `app/`.  
> **Prasyarat Baca:** [`../PLAN.md`](../PLAN.md) dan [`../../BLUEPRINT.md`](../../BLUEPRINT.md) §1, §4, §7.

---

## 1. Tujuan & Mengapa Terpisah dari Sheet-Native GAS

Aplikasi [`Opname/`](../../Opname/README.md) dan [`WPL/`](../../WPL/README.md) telah dirancang dan didorong (*pushed*) sebagai sistem **sheet-native** yang berdiri sendiri (*container-bound* Google Apps Script). Keduanya tetap dapat dipakai langsung di Google Sheets kapan saja, bahkan jika server Node mati.

`app/` berfungsi sebagai **antarmuka lapangan cepat** (WhatsApp Bot & PWA Mobile/Desktop) di atas kedua GAS tersebut tanpa mengulang empat kesalahan fatal sistem lama (`BLUEPRINT.md` §1 & §4):

1. **Pemisahan Proses (*Process Isolation*) di Rootless Podman:**
   - Gateway protokol pesan diserahkan ke kontainer opsional **`waha`** (`devlikeapro/waha`, engine `GOWS`, aktif via `COMPOSE_PROFILES=waha` bila `WA_ENABLED=true`) dan/atau modul **Telegram Bot (`@BotFather`)**, terpisah dari **`apps/bot`** (router, wizard, Barcode/OCR), **`apps/api`** (HTTP auth + SQLite), dan **`apps/web`** (aset statis PWA Nginx).
   - Tidak ada pembacaan sinkron XLSX (`XLSX.readFile`) yang pernah memblokir *event loop* bot seperti di sistem lama.
2. **Tidak Ada Dua Penulis ke Satu Excel Lokal:**
   - Semua penulisan data operasional **langsung** memanggil GAS melalui `LockService.getScriptLock()` ke spreadsheet `OpName` (`Opname/`) dan `WaBot` (`WPL/`).
   - Tidak ada file `laporan-progress.xlsx` sebagai basis data bersama (`D1` tereliminasi total).
3. **Satu Sumber Identitas & Otorisasi Bot (WhatsApp & Telegram):**
   - *Binding* operator WhatsApp (`phone_bindings` + `lid_mappings`) maupun Telegram (`telegram_bindings` + `telegram_pending_users`) dikelola di database SQLite milik `apps/api` — tidak disimpan di sheet User yang dapat terhapus oleh `setupUsersSheet()` (`B3`, `B4`).
4. **Satu Adaptor & Satu Model Kanonik (`packages/shared`):**
   - Antarmuka Web dan Bot memakai DTO kanonik yang sama sehingga tidak ada lagi "empat bentuk item berbeda" (`BLUEPRINT.md` §5.1).

---

## 2. Diagram Topologi Sistem

```mermaid
flowchart TD
    WA["Petugas Gudang & Teknisi<br/>WhatsApp (HP)"]
    TG["Petugas Gudang & Teknisi<br/>Telegram Bot (@BotFather)"]
    PWA["Petugas & Koordinator<br/>Web / Mobile PWA<br/>(Service Worker + IndexedDB)"]
    SHEET_USER["Admin / Operator Sheet<br/>Google Sheets Langsung<br/>(Dialog Modal + onEdit)"]

    CF["Cloudflare Tunnel<br/>(cloudflared)"]
    WEB["apps/web<br/>Nginx unprivileged + Vue 3 PWA"]
    API["apps/api<br/>Fastify BFF + Auth JWT + SQLite<br/>(:4000 internal)"]
    BOT["apps/bot<br/>Router · Wizard · ZXing/Sharp/OCR<br/>BotTransport (WAHA & Telegram) (:4100 internal)"]
    WAHA["waha (profile: waha, opsional)<br/>Engine: GOWS · :3000 internal<br/>(0 port publik)"]
    TG_API["Telegram Bot API<br/>(polling outbound / HTTPS webhook)"]

    DB[("SQLite app.db<br/>users · refresh_tokens<br/>phone_bindings · lid_mappings<br/>telegram_bindings · telegram_pending_users<br/>bot_runtime_config · faq_sop_items · procurement_items · audit_events")]
    AUTH[("Volume waha_sessions/<br/>Sesi WhatsApp WAHA<br/>(gitignored)")]

    GAS_OPN["Opname GAS Web App<br/>Webhook.gs (HMAC-SHA256)<br/>Script ID: 1Eokj-Pr..."]
    GAS_WPL["WPL GAS Web App<br/>Webhook.gs (HMAC-SHA256)<br/>Script ID: 1siIruRf..."]

    SS_OPN[("Google Sheet: OpName<br/>1eBnKw6J...<br/>Main-Interface · Log-Interface")]
    SS_WPL[("Google Sheet: WaBot<br/>1IUY3Y-L...<br/>Laporan · Master · Operator<br/>_Pekerjaan · _Audit")]
    SS_MST[("Master Data Eksternal<br/>(Google Sheet Link)")]
    DRV[("Google Drive<br/>Opname Foto<br/>WPL-Foto-Laporan")]

    PWA -->|HTTPS| CF
    CF --> WEB
    WEB -->|/api/* proxy| API
    WEB -->|/webhook/telegram| BOT
    WA <-->|WhatsApp WebSocket| WAHA
    TG <-->|Telegram HTTPS| TG_API
    WAHA <-->|Webhook HMAC & REST X-Api-Key| BOT
    TG_API <-->|getUpdates polling / Webhook| BOT
    API <-->|Proxy Pairing/Status X-Api-Key| WAHA
    BOT <-->|IPC Internal Ber-Secret<br/>& Identity / GAS Bridge| API

    API --> DB
    WAHA --> AUTH

    API -->|HTTPS POST JSON + HMAC| GAS_OPN
    API -->|HTTPS POST JSON + HMAC| GAS_WPL
    BOT -->|HTTPS POST JSON + HMAC<br/>atau via API| GAS_OPN
    BOT -->|HTTPS POST JSON + HMAC<br/>atau via API| GAS_WPL

    GAS_OPN --> SS_OPN
    GAS_OPN --> DRV
    GAS_WPL --> SS_WPL
    GAS_WPL --> DRV
    GAS_WPL -->|SpreadsheetApp.openByUrl| SS_MST

    SHEET_USER --> SS_OPN
    SHEET_USER --> SS_WPL
```

> **Catatan Pilihan Jalur Bot → GAS:**  
> Pada Phase 4, `apps/bot` memanggil `GAS_OPN` & `GAS_WPL` menggunakan `OpnameGasClient` / `WplGasClient` dari `@app/shared` (langsung ke GAS Web App) dan membaca otorisasi/LID/audit lewat `apps/api` Internal IPC, **atau** seluruh panggilan GAS disalurkan melalui endpoint internal `apps/api` agar HMAC secret GAS hanya berada di satu kontainer (`api`). **Rekomendasi Arsitektur:** salurkan panggilan domain GAS dari `apps/bot` melalui internal endpoint `apps/api` *(single egress gatekeeper)* sehingga:
> - `WEBHOOK_HMAC_SECRET` hanya disimpan di `apps/api` (mengurangi permukaan serangan bila kontainer bot terkompromi),
> - seluruh *cache*, *rate throttling* GAS, dan *audit log* terpusat di `apps/api`,
> - serta `packages/shared` tetap membungkus client GAS tersebut secara bersih.

---

## 3. Matriks Kepemilikan Data (*Source of Truth*)

Agar tidak pernah terjadi split-brain data, setiap entitas hanya memiliki **satu** *source of truth*:

| Entitas Data | Penyimpanan Resmi (*Authoritative*) | Cache / Salinan Turunan | Catatan Konsistensi |
|---|---|---|---|
| **Item Stok & Saldo (`Id` 5-digit `00000`–`99999`)** | Sheet `OpName` → tab `Main-Interface` | IndexedDB & cache singkat di `apps/api` | Semua perubahan qty masuk melalui `applyMovementToItem_` / `addItemCore_` di bawah `LockService` (`Opname.gs`). |
| **Riwayat Mutasi Stok** | Sheet `OpName` → tab `Log-Interface` | — | *Append-only*; setiap aksi `ADD`/`REMOVE`/`SET`/`NEW` menambah tepat 1 baris log. |
| **Foto Material Opname** | Google Drive folder `Opname Foto` | — | Diunggah & dibagikan oleh `Photos.gs` milik `Opname/`. |
| **Master Titik Lokasi WPL (1.050+ titik)** | Google Sheet Eksternal milik User/Operator | Tab `Master` di sheet `WaBot` (disync via `svcSyncMaster`) | `app/` hanya membaca `Master` dari WPL GAS atau memicu `wpl.master.sync` (khusus Admin). |
| **Daftar Pekerjaan Terbuka (`WI-0001..`)** | Sheet `WaBot` → tab tersembunyi `_Pekerjaan` | — | Diperbarui otomatis oleh `svcSubmitReport`. |
| **Laporan Progres Harian** | Sheet `WaBot` → tab `Laporan` (17 kolom, col G `Workshop`) | — | *Append-only*, dilengkapi `Progres` numerik `0–100`. |
| **Jejak Audit & Hash Foto WPL** | Sheet `WaBot` → tab tersembunyi `_Audit` | — | Menyimpan `Txn ID`, `Source` (`whatsapp`/`telegram`/`web`/`dialog`/`manual`), dan `Foto Mulai/Selesai SHA256`. |
| **Foto Bukti Kerja WPL** | Google Drive folder `WPL-Foto-Laporan` | — | Wajib diverifikasi read-back SHA-256 (`Photos.gs` WPL). |
| **Daftar Operator (`Astatus ✅`)** | Sheet `WaBot` → tab `Operator` | `phone_bindings.operator_name` & `telegram_bindings.operator_name` di SQLite | Menentukan penandaan otomatis `✅` di sheet `Laporan`. |
| **Akun Web, JWT, Binding WA & Telegram, Konfigurasi Runtime Bot, Map LID, FAQ** | SQLite `app.db` (`apps/api`) | — | Migrasi `001`–`004` (`users`, `phone_bindings`, `lid_mappings`, `telegram_bindings`, `telegram_pending_users`, `bot_runtime_config` terenkripsi AES-256-GCM untuk token & Mini App URL Telegram dari `/admin`, `faq_sop_items`, `procurement_items`, `audit_events`). |
| **Antrean Submit Offline Browser** | IndexedDB per perangkat (`apps/web`) | — | Bersifat sementara sampai ter-replay sukses (atau terkonfirmasi duplikat aman `DUPLICATE_*`). |
| **Sesi Autentikasi WhatsApp** | Volume `waha_sessions/` (`waha`) | — | Hanya dibaca & ditulis oleh kontainer `waha`; dikelola secara aman via Web Admin proxy di `apps/api`. |

---

## 4. Model Domain Kanonik (`packages/shared`)

Seluruh `apps/api`, `apps/bot`, dan `apps/web` mengimpor tipe ini dari `@app/shared` tanpa menulis adaptor ad-hoc di komponen UI (`BLUEPRINT.md` §7.2 #1):

```ts
// packages/shared/src/types/common.ts

export type AppRole = 'admin' | 'gudang' | 'teknisi' | 'viewer';

export type BotChannel = 'whatsapp' | 'telegram';

export type MutationSource = 'whatsapp' | 'telegram' | 'web';

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION'
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'SIGNATURE_INVALID'
  | 'ACTION_FORBIDDEN'
  | 'DUPLICATE_TXN'
  | 'NOT_FOUND'
  | 'LOCK_TIMEOUT'
  | 'PHOTO_FAILED'
  | 'INTERNAL_ERROR';

export interface ApiEnvelope<T> {
  ok: boolean;
  data: T | null;
  error: {
    code: ApiErrorCode | string;
    message: string;
    gasCode?: string; // kode asli dari Opname/WPL GAS jika ada
  } | null;
  meta: {
    source: 'gas-live' | 'api-cache' | 'offline-outbox';
    requestId: string;
    timestamp: string;
  };
}

export interface OperatorBinding {
  phoneE164: string;        // contoh: "6281234567890"
  operatorName: string;     // nama baku untuk kolom By / User
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  active: boolean;
}

export interface TelegramBinding {
  telegramUserId: string;   // angka 4-20 digit
  username?: string | null;
  displayName?: string | null;
  operatorName: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  active: boolean;
}

export interface BotOperatorBinding extends OperatorBinding {
  channel?: BotChannel;
  telegramUserId?: string;
  telegramUsername?: string | null;
}
```

### 4.1 Model Stock Opname (Memetakan `Opname/src/Search.gs` & `Opname.gs`)

```ts
// packages/shared/src/types/opname.ts

export type OpnameStatus = 'good' | 'low' | 'empty' | 'bad';

export interface OpnameItem {
  rowIndex: number;         // posisi baris di Main-Interface (baris data >= 6)
  no: number;
  id: string;               // 5 digit zero-padded ("00042"), PRIMARY KEY
  key: string;              // sama dengan id ("00042")
  lokasi: string;
  kodeMaterial: string;     // "-" jika kosong di sheet
  spesification: string;
  status: OpnameStatus;
  statusLabel: string;
  qty: number;
  uom: string;              // default "Pcs"
  description: string;
  latestUpdate: string;     // "yyyy-MM-dd HH:mm:ss" Asia/Jakarta
  by: string;
  foto: string;             // Drive URL atau ""
}

export interface OpnameMovementInput {
  id: string;               // 5-digit Id ("00042")
  qty: string;              // "+3" | "-2" | "50" (sesuai parser parseQuantityInput GAS)
  by: string;               // operatorName yang sudah terautentikasi
  txnId: string;            // WA messageId ("WA_...") atau ULID outbox (8..64 alfanumerik/_/-)
  photo?: string;           // data URL / base64 JPEG terkompresi
  photoMime?: string;
  note?: string;
}

export interface OpnameCreateItemInput {
  lokasi: string;
  spesification: string;
  kodeMaterial?: string;
  qty: number;
  uom?: string;
  description?: string;
  by: string;
  txnId: string;
  photo?: string;
  photoMime?: string;
}
```

### 4.2 Model Work Progress Log (Memetakan `WPL/apps-script/src/Service.gs` & `Config.gs`)

```ts
// packages/shared/src/types/wpl.ts

export type WplStatusPerday = 'Open' | 'Closed';
export type WplJobStatus = 'InProgress' | 'Selesai' | 'Ditunda';

export interface WplMasterPoint {
  id: string;               // ID Titik ("GSG-ELE-001", dst.)
  gedung: string;           // nama Workshop / Gedung
  sub: string;              // "Mekanikal" | "Elektrikal" | custom sub-pekerjaan
  titik: string;            // Titik Lokasi
  label: string;            // "Gedung | Sub | Titik"
  target: number | null;
  satuan: string;
  aktif: boolean;
}

export interface WplWorkItem {
  idPekerjaan: string;      // "WI-0001"
  lokasi: string;           // ID Titik Master
  bangunan: string;         // Workshop / Gedung
  job: string;              // Sub Pekerjaan
  pekerjaan: string;
  tanggalAssign: string;    // "yyyy-MM-dd"
  status: WplJobStatus;
  progres: number;          // 0..100
  totalLaporan: number;
  dibuatAt: string;
  dibuatOleh: string;
}

export interface WplReportInput {
  txnId: string;
  idPekerjaan?: string;     // "" untuk pekerjaan baru, "WI-xxxx" untuk lanjutan
  user: string;             // operatorName
  astatus?: '' | '✅' | '⚠️' | '❌';
  lokasi: string;           // ID Titik Master
  pekerjaan?: string;
  tanggalMulai: string;     // ISO datetime atau "yyyy-MM-dd HH:mm"
  tanggalSelesai?: string;
  progres: number;          // 0..100 (bisa hasil hitung Volume/Target)
  statusPerday: WplStatusPerday;
  keterangan?: string;
  jobStatus: WplJobStatus;
  fotoMulai?: string;       // base64 data URL JPEG terkompresi
  fotoSelesai?: string;     // base64 data URL JPEG terkompresi
  source: MutationSource;   // 'whatsapp' | 'telegram' | 'web'
}

export interface WplBuildingRekap {
  gedung: string;
  totalTitik: number;
  titikDilaporkan: number;
  laporan: number;
  rataRataProgres: number | null;
  latestProgresAvg: number | null;
}
```

---

## 5. Alur Kritis End-to-End

### 5.1 Mutasi Stok Opname dari WhatsApp dengan Idempotency

```mermaid
sequenceDiagram
    actor User as Petugas Gudang (WA)
    participant WAHA as waha (GOWS Gateway)
    participant Bot as apps/bot (Router/Transport)
    participant API as apps/api (BFF + Auth)
    participant GAS as Opname Webhook.gs
    participant Sheet as Sheet OpName

    User->>WAHA: "!opname 00042 +5" (msg.id = "3EB0XYZ")
    WAHA->>Bot: POST /webhook/waha + X-Webhook-Hmac
    Bot->>Bot: Verify X-Webhook-Hmac & normalize InboundEnvelope
    Bot->>API: Internal GET /identity?jid=...
    API-->>Bot: { phone: "62812...", operatorName: "Budi", allowOpname: true }
    Bot->>API: Internal POST /gas/opname/apply<br/>{ id: "00042", qty: "+5", by: "Budi", txnId: "WA_3EB0XYZ" }
    API->>API: Generate auth { ts, nonce, sig }
    API->>GAS: HTTPS POST (redirect: follow)
    GAS->>GAS: Verify HMAC + Nonce + About Seal
    GAS->>GAS: applyMovementToItem_() → claimTxn_("WA_3EB0XYZ")
    GAS->>Sheet: withLock_ → Re-read row → Qty + 5 → Write Main + Log
    Note over API,GAS: Simulasi timeout jaringan 25 detik saat respons balik!
    API--xBot: Timeout
    Bot->>API: Retry otomatis dengan txnId SAMA ("WA_3EB0XYZ")
    API->>GAS: HTTPS POST ulang (ts/nonce baru, txnId tetap "WA_3EB0XYZ")
    GAS-->>API: failResult('DUPLICATE_TXN')
    API-->>Bot: Normalisasi status: sudah diproses / cegah hitung ganda!
    Bot->>WAHA: POST /api/sendText { chatId: rawFrom, text: ... } + X-Api-Key
    WAHA->>User: Reply terkirim aman ke rawFrom
```

> **Pelajaran `D3` `BLUEPRINT.md`:** Agar pesan balasan saat *retry* karena timeout jaringan tetap ramah bagi operator, `apply` pada `apps/api` dapat mengecek `opname.get(id)` setelah mendapat `DUPLICATE_TXN` (atau menyimpan *idempotency response cache* di SQLite `apps/api` dengan kunci `txnId` selama 24 jam!) sehingga `apps/api` mengembalikan hasil transaksi aslinya yang sukses tanpa menakuti operator atau mengulang penambahan stok!

### 5.2 Laporan WPL Offline dari PWA Mobile (IndexedDB Outbox)

```mermaid
sequenceDiagram
    actor Tech as Teknisi Lapangan (HP)
    participant PWA as apps/web (Vue 3 + SW)
    participant IDB as IndexedDB Outbox
    participant API as apps/api
    participant GAS as WPL Webhook.gs

    Tech->>PWA: Isi Lapor Progres + Foto Mulai/Selesai (Kompresi 400KB)
    Note over PWA: Sinyal HP hilang di basement / gedung baru
    PWA->>PWA: Generate txnId = "WEB_01JF..." (ULID)
    PWA->>IDB: Simpan item status "pending" + snapshot timestamp nyata
    PWA-->>Tech: "Tersimpan di Antrean Offline (1 item)"
    Note over PWA: Teknisi keluar gedung → sinyal 4G kembali (`online` event)
    PWA->>IDB: Ambil antrean "pending" berurutan
    PWA->>API: POST /api/wpl/reports { ..., txnId: "WEB_01JF...", source: "web" }
    API->>GAS: POST action "wpl.report.submit"
    GAS->>GAS: svcSubmitReport() → Lock + Upload Foto SHA-256 + Laporan + _Audit + _Pekerjaan
    GAS-->>API: { ok: true, data: { idLaporan, idPekerjaan, fotoMulaiSha } }
    API-->>PWA: HTTP 200 ApiEnvelope { ok: true }
    PWA->>IDB: Tandai "synced" & tampilkan notifikasi sukses
```

---

## 6. Struktur Monorepo Target (`D:\MyCode\PKL\Opname\app\`)

```text
app/
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── PLAN.md
├── README.md
├── docs/
│   └── 01..05-*.md
├── packages/
│   └── shared/
│       ├── package.json
│       └── src/
│           ├── env.ts                  # Skema Zod fail-fast
│           ├── types/                  # common.ts, opname.ts, wpl.ts, bot.ts
│           ├── gas/                    # signer.ts, client.ts, normalizer.ts
│           └── validators/             # qtyParser.ts, progress.ts, sanitize.ts
├── apps/
│   ├── api/
│   │   ├── package.json
│   │   └── src/
│   │       ├── server.ts
│   │       ├── db/migrations/          # 001_init.sql, 002_faq_and_procurement.sql, 003_telegram_integration.sql
│   │       ├── modules/auth/           # login, refresh, argon2id, jwt
│   │       ├── modules/gas/            # bridge ke Opname & WPL + idempotency cache
│   │       ├── modules/bot-bridge/     # internal IPC, wahaClient.ts, telegramAdminClient.ts
│   │       └── routes/                 # /api/opname, /api/wpl, /api/faq, /api/admin, /internal/bot
│   ├── bot/
│   │   ├── Containerfile
│   │   ├── package.json
│   │   └── src/
│   │       ├── main.ts                 # dns.setDefaultResultOrder('ipv4first') + WAHA/Telegram startup
│   │       ├── transport/
│   │       │   ├── interface.ts        # BotTransport (+ alias WhatsAppTransport) & buildBotTxnId()
│   │       │   ├── waha/               # webhook.ts (HMAC), client.ts (X-Api-Key), lidResolver.ts
│   │       │   └── telegram/           # client.ts, parser.ts, poller.ts, webhook.ts
│   │       ├── router/                 # commandRouter.ts (global escapes first, !cmd & /cmd)
│   │       ├── session/                # wizardStore.ts (persisten + TTL 15m)
│   │       ├── modules/stock/          # opnameFlow.ts, barcodePipeline.ts (ZXing+Sharp+OCR)
│   │       ├── modules/wpl/            # wplLaporFlow.ts, wplLanjutFlow.ts, wplRekapFlow.ts
│   │       └── views/                  # opnameView.ts, wplView.ts, menuView.ts, faqView.ts, keyboards.ts
│   └── web/
│       ├── Containerfile
│       ├── package.json
│       ├── vite.config.ts              # VitePWA Workbox configuration
│       └── src/
│           ├── styles/tokens.css       # Warm Stone & Ivory (#F6F3EC, #1B3A4B, #000000)
│           ├── api/httpClient.ts       # JWT refresh + AbortController
│           ├── outbox/idbOutbox.ts     # Antrean offline IndexedDB + auto-replay
│           ├── domain/                 # compressPhoto.ts, sanitizeCsv.ts, volumeCalc.ts
│           ├── views/                  # Home, OpnameSearch, OpnameCount, WplForm, WplRekap, Admin, About
│           └── components/             # BarcodeScannerModal, OutboxDrawer, AboutModal
└── infra/
    ├── compose.yaml                    # 5 service OCI: waha · bot · api · web · cloudflared
    ├── quadlet/                        # Template unit systemd Podman (.container)
    ├── nginx.conf
    ├── .env.example
    └── scripts/
        ├── backup-sqlite.ps1
        └── verify-bundle.ps1
```
