# 02 — Kontrak Integrasi Google Apps Script (`Webhook.gs`)

> **Cakupan:** Spesifikasi persis jembatan HTTP (`Webhook.gs`) yang akan dipasang pada kedua proyek GAS yang sudah ada: [`Opname/`](../../Opname/README.md) dan [`WPL/`](../../WPL/apps-script/README.md).  
> **Prinsip Utama:** Zero duplikasi logika domain — `Webhook.gs` hanya memverifikasi autentikasi HMAC, memeriksa *allowlist* action, menormalisasi payload, lalu memanggil fungsi inti yang sudah teruji di `Opname.gs`/`Search.gs`/`Dialogs.gs` dan `Service.gs`.

---

## 1. Proyek GAS Target yang Dihubungkan

| Properti | Target 1: `Opname` (`v1.0.0`) | Target 2: `WPL` (`v1.0.0`) |
|---|---|---|
| **Spreadsheet Name** | `OpName` | `WaBot` |
| **Spreadsheet ID** | `1eBnKw6JZKfa9UbncITRow1vn6qcAYsPzeamFezDrU6s` | `1IUY3Y-LN5ht2gtwJOlBJq_YUiBaFcfR2ehTsRaCpbWw` |
| **GAS Project / Script ID** | `1Eokj-PrYT1tXshQznLV4Qpc6PMEpnfqkfXG-RFk99ZIvfwENGG0SEkg9` | `ProgressLogger` (`1siIruRfNeCskJer3x0AC9Rq6RAaiVSmpXPS7IfUE2bQjh3DcUEtUURIh`) |
| **Jenis Proyek** | Container-bound | Container-bound |
| **Lokasi File Baru** | `D:\MyCode\PKL\Opname\Opname\src\Webhook.gs` | `D:\MyCode\PKL\Opname\WPL\apps-script\src\Webhook.gs` |
| **OAuth Scopes (`appsscript.json`)** | `spreadsheets.currentonly`, `script.container.ui`, `drive.file`, `script.external_request`, `userinfo.email` | `spreadsheets`, `drive`, `script.container.ui`, `script.external_request`, `userinfo.email` |
| **Execute As** | `USER_DEPLOYING` (`Me`) | `USER_DEPLOYING` (`Me`) |
| **Access Policy** | `ANYONE_ANONYMOUS` *(dijaga oleh HMAC wajib)* | `ANYONE_ANONYMOUS` *(dijaga oleh HMAC wajib)* |

### 1.1 Kenapa Scope `Opname` Tetap `spreadsheets.currentonly`
Di `Opname/src/Config.gs`, sistem sengaja **tidak pernah** memanggil `SpreadsheetApp.openById()` atau `openByUrl()`, melainkan selalu `SpreadsheetApp.getActiveSpreadsheet()`. Ketika `Webhook.gs` berada di proyek container-bound yang sama dan di-deploy sebagai **`Execute as: Me`**, pemanggilan `doPost(e)` tetap mendapatkan objek spreadsheet `OpName` dari `getActiveSpreadsheet()` tanpa meminta scope OAuth tambahan yang dapat mengganggu otorisasi sheet.

---

## 2. Protokol Transport & Autentikasi HMAC-SHA256

### 2.1 Masalah Teknis Khusus Google Apps Script Web App
1. **`doPost(e)` Tidak Membaca Custom HTTP Headers:**  
   Objek event `e` pada Apps Script hanya menyediakan `e.parameter`, `e.parameters`, `e.queryString`, `e.postData.contents`, dan `e.postData.type`. Tidak ada properti `e.headers`. Oleh karena itu, header seperti `Authorization: Bearer ...` **tidak bisa dibaca** oleh `Webhook.gs`.
2. **HTTP `302 Found` Redirect Setelah `POST`:**  
   Google Apps Script selalu merespons permintaan `POST` ke `/exec` dengan status `302 Found` menuju domain `script.googleusercontent.com` yang mengembalikan output `ContentService.createTextOutput(...)`. Pada Node `fetch()` (`undici`), gunakan `redirect: 'follow'` dan **jangan** mengirim header `Authorization` sensitif agar tidak memicu penolakan redirect cross-origin.

### 2.2 Format Request JSON Body
Semua permintaan `POST` menggunakan `Content-Type: application/json; charset=utf-8` (atau `text/plain; charset=utf-8` jika dari browser, meski pada arsitektur `app/` pemanggilnya selalu backend Node `apps/api`):

```json
{
  "v": 1,
  "action": "opname.apply",
  "auth": {
    "ts": 1796985600,
    "nonce": "9f2b1c8d7a4e6f1023456789abcdef01",
    "sig": "<64-char lowercase hex HMAC-SHA256>"
  },
  "payload": {
    "id": "00042",
    "qty": "+5",
    "by": "Budi",
    "txnId": "WA_3EB0XYZ987"
  }
}
```

### 2.3 Spesifikasi Perhitungan `sig` (Signing String)
Agar identik persis antara Node.js (`crypto`) dan Google Apps Script (`Utilities.computeHmacSha256Signature`), kedua sisi menyusun *canonical string* berikut:

```text
payloadCanonical = stableStringify(payload)   // atau JSON.stringify dari raw payload string yang dikirim
signingInput     = String(auth.ts) + "." + String(auth.nonce) + "." + String(action) + "." + rawPayloadJson
```

**Implementasi Praktis Tanpa Masalah Perbedaan Urutan Key JSON:**  
Agar Node dan GAS tidak pernah berbeda hanya karena urutan key `JSON.stringify`, Node mengirim `payloadJson` atau `Webhook.gs` memverifikasi terhadap **`payloadCanonical` deterministik** (key diurutkan alfabetis secara rekursif) ATAU mengirim stringifikasi terkanonik dari `@app/shared/src/gas/signer.ts` dan fungsi helper `canonicalJson_(obj)` identik di `Webhook.gs`.

**Aturan Verifikasi Wajib di `Webhook.gs` (secara berurutan):**
1. **Parse JSON body** dari `e.postData.contents` — gagal → `{ code: 'INVALID_JSON' }`.
2. **Cek `WEBHOOK_HMAC_SECRET`** dari `PropertiesService.getScriptProperties().getProperty('WEBHOOK_HMAC_SECRET')`. Jika kosong / `< 32` karakter → tolak semua request (`WEBHOOK_NOT_CONFIGURED`). Jangan pernah fallback ke mode tanpa auth!
3. **Validasi Timestamp (`auth.ts`):** `Math.abs(nowEpochSec - auth.ts) <= 300` (toleransi clock skew ±5 menit) — gagal → `TIMESTAMP_EXPIRED`.
4. **Cek Nonce Format & Replay (`auth.nonce`):** min 16 karakter `[A-Za-z0-9_-]+`; cek `CacheService.getScriptCache().get('nonce_' + nonce)`. Jika sudah ada → `NONCE_REPLAYED`. Simpan ke cache dengan TTL `600` detik setelah signature tervalidasi.
5. **Constant-Time Signature Check:** bandingkan `computedSig` vs `auth.sig` dengan loop XOR/length check konstan (bukan `===` biasa) — gagal → `SIGNATURE_INVALID`.
6. **Validasi Segel Integritas (`About.gs`):** dipanggil otomatis oleh `guarded_` pada kedua proyek (`SIGNATURE_INVALID` bila metadata PKL dimodifikasi).

### 2.4 Contoh Perilaku `doGet(e)`
`doGet(e)` hanya mengembalikan status minimal publik:
```json
{
  "service": "opname-webhook",
  "version": "1.0.0",
  "status": "ready"
}
```
Tidak boleh mengembalikan isi sheet, daftar user, atau versi token rahasia di `doGet`.

---

## 3. Normalisasi Envelope Respons (`Webhook.gs` → `@app/shared`)

Saat ini kedua proyek memiliki bentuk envelope berbeda:
- `Opname`: `{ success: true|false, data: ..., error: { code, message } | null }`
- `WPL`: `{ ok: true|false, data: ..., code?: string, message?: string }`

`Webhook.gs` (dan dilindungi ulang di `@app/shared/src/gas/normalizer.ts`) membungkus hasil ke format **Seragam V1**:

```json
{
  "ok": true,
  "data": { ... },
  "error": null,
  "meta": {
    "service": "opname" ,
    "action": "opname.apply",
    "gasCode": null,
    "executedAt": "2026-12-11T16:00:00+07:00"
  }
}
```
Dan saat gagal:
```json
{
  "ok": false,
  "data": null,
  "error": {
    "code": "DUPLICATE_TXN",
    "message": "Transaksi ini sudah pernah diproses sebelumnya. Data tidak diubah lagi."
  },
  "meta": {
    "service": "opname",
    "action": "opname.apply",
    "gasCode": "DUPLICATE_TXN",
    "executedAt": "2026-12-11T16:00:00+07:00"
  }
}
```

---

## 4. Kontrak Lengkap Endpoint `Opname` (`Opname/src/Webhook.gs`)

| Action | Fungsi GAS yang Dipanggil | Payload Request (`payload`) | Output `data` | Kemungkinan `gasCode` Error |
|---|---|---|---|---|
| `opname.health` | `verifyAppSignature()`, `inspectSchema_()`, `readAllItems_().length`, `getSortMode_()`, `describePhotoFolder_()`, `ABOUT_CONFIG` | `{}` | `{ healthy, schemaOk, totalItems, sortMode, photoFolderOk, about }` | `SIGNATURE_INVALID` |
| `opname.list` | `flushPendingEdit_()` → `apiListItems()` | `{}` | `{ total, items: OpnameItem[], sortMode }` | `SIGNATURE_INVALID` |
| `opname.get` | `flushPendingEdit_()` → `apiGetItem(key)` | `{ key: string }` *(5-digit id atau `no`)* | `{ item: OpnameItem }` | `KEY_REQUIRED`, `ITEM_NOT_FOUND` |
| `opname.search` | `flushPendingEdit_()` → `opnameSearchItems(query, limit)` | `{ query: string, limit?: number }` *(maks 200)* | `{ query, total, count, items: OpnameItem[] }` | `UNHANDLED` |
| `opname.logs` | `flushPendingEdit_()` → `opnameGetLogEntries(limit)` (`Log.gs`) | `{ limit?: number }` *(default 300)* | `{ total, entries: OpnameLogEntry[] }` | `SIGNATURE_INVALID` |
| `opname.apply` | `apiApplyMovement(payload)` (`applyMovementToItem_`) | `{ id?, key?, no?, qty: "+N"\|"-N"\|"N", by: string, txnId: string, photo?: string, photoMime?: string, note?: string }` | `{ item, beforeQty, afterQty, delta, clamped, changeLabel, photoWarning, txnId }` | `BY_REQUIRED`, `INVALID_QTY`, `DUPLICATE_TXN`, `NO_ITEMS`, `ITEM_NOT_FOUND`, `PHOTO_FAILED` |
| `opname.add` | `apiAddItem(payload)` (`addItemCore_`) | `{ lokasi, spesification, kodeMaterial?, qty, uom?, description?, by, txnId, photo?, photoMime? }` | `{ item, placedAtRow, photoWarning, txnId }` | `SPEC_REQUIRED`, `LOKASI_REQUIRED`, `BY_REQUIRED`, `INVALID_QTY`, `DUPLICATE_TXN`, `ID_EXHAUSTED`, `PHOTO_FAILED` |
| `opname.setBad` | `apiSetBadFlag(payload)` (`opnameSetBadFlag`) | `{ id?, key?, no?, by: string, bad: boolean }` | `{ changed, item, message }` | `BY_REQUIRED`, `ITEM_NOT_FOUND` |
| `opname.rememberOperator` | `apiRememberOperator(name)` | `{ name: string }` | `{ recentOperators: string[] }` | `UNHANDLED` |
| `opname.sort` | `flushPendingEdit_()` → `apiSortMain()` | `{}` *(khusus role `admin`)* | `{ mode, count, message }` | `NO_ITEMS` |
| `opname.refreshStatus` | `flushPendingEdit_()` → `apiRefreshStatus()` | `{}` *(khusus role `admin`)* | `{ total, changed, message }` | `NO_ITEMS` |

> **Catatan Implementasi `Opname` `Webhook.gs`:**
> - Berbeda dengan `WPL` yang memanggil `assertAppIntegrity_()` di dalam `guarded_()`, fungsi `guarded_()` di `Opname/src/Util.gs` **belum** memanggil `verifyAppSignature()`. Oleh karena itu, `Webhook.gs` di `Opname` **wajib** memanggil `verifyAppSignature()` sebelum dispatch action apa pun.
> - Sebelum membaca/mengubah item lewat HTTP (`list`, `get`, `search`, `logs`, `apply`, `add`, `setBad`, `sort`, `refreshStatus`), `Webhook.gs` memanggil `flushPendingEdit_()` (`ManualEdit.gs`) agar baris yang sedang diketik manual di sheet ikut tersimpan dan tidak hilang (`Dialogs.gs:47`).
> - `opnameSetBadFlag()` bersifat idempoten secara alami berdasarkan nilai `bad: true|false` (tidak memanggil `claimTxn_()`), namun `Webhook.gs` boleh mencatat/menjaga `txnId` opsional bila dikirim.

---

## 5. Kontrak Lengkap Endpoint `WPL` (`WPL/apps-script/src/Webhook.gs`)

| Action | Fungsi `Service.gs` yang Dipanggil | Payload Request (`payload`) | Output `data` | Kemungkinan `gasCode` Error |
|---|---|---|---|---|
| `wpl.health` | Probe khusus di `Webhook.gs` (`verifyAppSignature()`, `loadMaster_().all.length`, `getMasterConfig_()`, `describePhotoFolder_().ok`, `ABOUT_CONFIG`) | `{}` | `{ healthy, masterStats, masterConfig, photoFolderOk, about }` | `SIGNATURE_INVALID` |
| `wpl.bootstrap` | `svcGetBootstrap()` | `{}` | `{ gedung, subPekerjaan, statusPerday, jobStatus, astatus, photoMaxBytes, timezone, today, nowLocal, recentOperators, registeredOperators, masterStats, masterConfig, about }` | `SIGNATURE_INVALID` |
| `wpl.master.list` | `svcGetMasterPoints(gedung, sub, query)` | `{ gedung?: string, sub?: string, query?: string }` | `WplMasterPoint[]` | `SIGNATURE_INVALID` |
| `wpl.master.config` | `svcGetMasterConfig()` | `{}` | `{ url, id, tabName, lastSync, total, active, buildings, subJobs }` | `SIGNATURE_INVALID` |
| `wpl.master.sync` | `svcSyncMaster(urlOrId, tabName)` | `{ urlOrId: string, tabName?: string }` *(khusus role `admin`)* | `{ total, active, autoGenerated, buildings, subJobs, url, tabName, lastSync }` | `MASTER_EMPTY_SOURCE`, `MASTER_HEADER_INVALID`, `LOCK_TIMEOUT` |
| `wpl.operators.list` | `svcListOperators()` *(wrapper `listOperators_()`, ditambah di Phase 1)* | `{}` *(khusus role `admin`)* | `Array<{ nama, role, aktif }>` | `SIGNATURE_INVALID` |
| `wpl.jobs.list` | `svcGetPekerjaanList(onlyOpen)` | `{ onlyOpen?: boolean }` *(default `true`)* | `WplWorkItem[]` | `SIGNATURE_INVALID` |
| `wpl.jobs.detail` | `svcGetPekerjaanDetail(idPekerjaan)` | `{ idPekerjaan: string }` | `{ pekerjaan: WplWorkItem, laporan: WplReportRow[] }` | `PEKERJAAN_UNKNOWN` |
| `wpl.volume.calc` | `svcComputeVolumePercent(done, target)` | `{ done: number\|string, target: number\|string }` | `{ percent, done, target, rawRatio, clamped }` | `VOLUME_INVALID`, `TARGET_INVALID` |
| `wpl.report.submit` | `svcSubmitReport(payload)` | `{ txnId, idPekerjaan?, user, astatus?, lokasi, pekerjaan?, tanggalMulai, tanggalSelesai?, progres, statusPerday, keterangan?, jobStatus, fotoMulai?, fotoSelesai?, source: "whatsapp"\|"telegram"\|"web" }` | `{ idLaporan, idPekerjaan, row, no, tanggal, user, astatus, progres, fotoMulaiTersimpan, fotoSelesaiTersimpan, fotoMulaiUrl, fotoSelesaiUrl, fotoMulaiSha, fotoSelesaiSha, totalLaporan, warnings }` | `DUPLICATE_SUBMIT`, `USER_REQUIRED`, `STATUS_INVALID`, `JOB_STATUS_INVALID`, `ASTATUS_INVALID`, `LOKASI_REQUIRED`, `MASTER_EMPTY`, `LOKASI_UNKNOWN`, `PROGRES_REQUIRED`, `PROGRES_OUT_OF_RANGE`, `TANGGAL_MULAI_REQUIRED`, `WAKTU_TIDAK_VALID`, `PEKERJAAN_UNKNOWN`, `LOCK_TIMEOUT`, `PHOTO_*`, `DRIVE_UNAVAILABLE` |
| `wpl.report.recent` | `svcGetRecentReports(limit)` | `{ limit?: number }` *(default `50`)* | `WplReportRow[]` *(diperkaya `idPekerjaan`, `source`, `fotoMulaiSha`, `fotoSelesaiSha`, `inputAt`)* | `SIGNATURE_INVALID` |
| `wpl.report.search` | `svcSearchLaporan(query, limit)` | `{ query: string, limit?: number }` | `WplReportRow[]` | `SIGNATURE_INVALID` |
| `wpl.rekap` | `svcGetRekapGedung()` | `{}` | `WplBuildingRekap[]` | `SIGNATURE_INVALID` |

---

## 6. Action yang DILARANG Keras Dibuka Lewat HTTP

Untuk menutup temuan `BLUEPRINT.md` `S4` dan §7.2 #2, `Webhook.gs` **wajib menolak** dengan error `ACTION_FORBIDDEN` untuk segala pemanggilan fungsi administrasi destruktif maupun pengujian:

- **Opname (Hanya Menu Sheet):** `opnameSetup`, `opnameFormat`, `opnameRunTests`, `opnamePrintCards`, `opname.print`, `opnameResetIdCounter`, `opnameResetIdCounterPrompt`, `opname.resetId`, `opnameBackfillIds`, `opnameInspectIds`, `opnameGenerateDummy`, `opnameRemoveDummy`, `opname.tests`, `opname.dummy`, `opname.clean`, `clean_sheets`, `setup_user_sheet`, `setup_log_sheet`, `opnameAbout`.
- **WPL (Hanya Menu Sheet):** `wplSetup`, `wplFormatSheet`, `wplSeedDummyData`, `wplClearDummyData`, `wplRunTests`, `svcCreateMasterTemplate`.

---

## 7. Batasan Kuota, Ukuran Foto & Manifest `appsscript.json`

### 7.1 Anggaran Foto & Timeout Google Apps Script
- **Batas eksekusi sinkron GAS:** 6 menit per panggilan, batas ukuran POST request ~50 MB, serta batas praktis Google Apps Script Properties / Cache.
- **Anggaran aplikasi `app/`:**
  - Semua foto dari `apps/bot` (melalui `sharp`) dan `apps/web` (melalui Canvas/OffscreenCanvas) wajib dikecilkan menjadi JPEG sisi terpanjang maks `1200px`, kualitas `0.75`, ukuran target **`<= 500 KB` (`PHOTO_MAX_BYTES` di WPL)** sebelum dikirim lewat JSON base64 (~670 KB dalam string base64).
  - Pada laporan WPL yang mengirim **dua foto sekaligus** (`fotoMulai` + `fotoSelesai`), total JSON body tetap `< 1.5 MB` sehingga proses upload + verifikasi SHA-256 read-back selesai dalam 2–5 detik.
  - HTTP client `@app/shared` menetapkan timeout `25.000 ms` untuk aksi baca/mutasi tanpa foto, dan `60.000 ms` untuk aksi dengan payload foto (`opname.apply`, `opname.add`, `wpl.report.submit`).

### 7.2 Tambahan Konfigurasi `appsscript.json` Saat Phase 1
Saat Phase 1 siap men-deploy web app, kedua `appsscript.json` akan ditambahkan blok `webapp` standar Apps Script:

```json
"webapp": {
  "executeAs": "USER_DEPLOYING",
  "access": "ANYONE_ANONYMOUS"
}
```
> **Catatan Keamanan:** Walaupun `"access"` di manifest Apps Script bernilai `"ANYONE_ANONYMOUS"` agar server backend `apps/api` di luar Google Workspace dapat mengirim `POST` tanpa login OAuth interaktif browser, **permintaan tanpa HMAC valid akan langsung ditolak di baris pertama `doPost(e)`** sebelum menyentuh `LockService` maupun spreadsheet.

---

## 8. Audit Kesiapan & Checklist Setup Implementasi Phase 1 (`Opname/` & `WPL/`)

Kode bridge Phase 1 untuk kedua proyek GAS (`Webhook.gs`, konfigurasi secret, manifest `"webapp"`, unit test kontrak, serta skrip [`../scripts/verify-gas-webhooks.mjs`](../scripts/verify-gas-webhooks.mjs)) **sudah diimplementasikan, lulus tes lokal, di-push via `clasp push --force`, dideploy sebagai Web App, dan lulus 12/12 probe live HTTPS**.

### 8.1 Status Kesiapan `Opname/` vs `WPL/`

| Komponen / Fungsi | Status di `Opname/` | Status di `WPL/` | Status Phase 1 |
|---|---|---|---|
| **Logika Bisnis Inti (Headless)** | ✅ **Sudah ada:** `opnameSearchItems`, `apiListItems`, `apiGetItem`, `opnameGetLogEntries`, `applyMovementToItem_`, `addItemCore_`, `opnameSetBadFlag`, `apiRememberOperator`, `opnameSortMain`, `opnameRefreshStatus` | ✅ **Sudah ada (`Service.gs`):** `svcGetBootstrap`, `svcGetMasterPoints`, `svcGetPekerjaanList`, `svcComputeVolumePercent`, `svcSubmitReport` (`source: 'whatsapp' \| 'web'`, `txnId`, SHA-256 foto), `svcGetRecentReports`, `svcGetPekerjaanDetail`, `svcGetRekapGedung`, `svcSearchLaporan`, `svcSyncMaster`, `svcGetMasterConfig` | ✅ Selesai |
| **Kunci Integritas `About.gs`** | ✅ `Webhook.gs` memanggil `verifyAppSignature()` sebelum dispatch | ✅ Otomatis via `guarded_()` + `verifyAppSignature()` di `Webhook.gs` | ✅ Selesai & teruji |
| **Flush Baris Ketik Manual** | ✅ `Webhook.gs` memanggil `flushPendingEdit_()` sebelum baca/mutasi | ✅ `Laporan` bersifat append-only (aman) | ✅ Selesai |
| **Daftar Operator Terstruktur** | Mengandalkan `apiRememberOperator` / `RECENT_OPERATORS` | ✅ **`svcListOperators()`** (`Service.gs`) mengekspos `listOperators_()` sebagai `wpl.operators.list` | ✅ Selesai & teruji |
| **Health Probe Ringan** | ✅ `opname.health` di `Webhook.gs` | ✅ `wpl.health` di `Webhook.gs` | ✅ Selesai & teruji |
| **HTTP Dispatcher + HMAC (`Webhook.gs`)** | ✅ `Opname/src/Webhook.gs` (`doPost(e)`, `doGet(e)`, HMAC-SHA256, nonce, `ACTION_FORBIDDEN`) | ✅ `WPL/apps-script/src/Webhook.gs` (`doPost(e)`, `doGet(e)`, HMAC-SHA256, nonce, `ACTION_FORBIDDEN`) | ✅ Pushed via `clasp` (25 & 23 file) |
| **Konfigurasi Secret & Deploy Web App** | ✅ Dideploy `/exec` + `WEBHOOK_HMAC_SECRET` teruji | ✅ Dideploy `/exec` + `WEBHOOK_HMAC_SECRET` teruji | ✅ Selesai *(rotasi secret sebelum produksi)* |
| **Contract Tests Webhook** | ✅ Lulus di `Opname/tests/integration_harness.js` (**411/411 pass**) | ✅ Lulus di `WPL/apps-script/tests/run_tests.js` (**147/147 pass**) | ✅ Selesai & terverifikasi |

### 8.2 Checklist Langkah Setup Phase 1
1. ✅ **Tambahkan kode Phase 1 & tes lokal:** selesai (`Webhook.gs`, `Config.gs`, `Service.gs`, `appsscript.json`, `.clasp.json`, `.env.example`, contract tests, serta [`../scripts/verify-gas-webhooks.mjs`](../scripts/verify-gas-webhooks.mjs)).
2. ✅ **Jalankan tes lokal kedua proyek sebelum push:** selesai (`411/411` Opname, `147/147` WPL, `--self-test` smoke script).
3. ✅ **Push ke Google Apps Script:** selesai (`clasp push --force` — 25 file `Opname`, 23 file `WPL`).
4. ✅ **Deploy Web App di browser:** selesai (`Execute as: Me`, `Who has access: Anyone`) untuk **OpName** dan **ProgressLogger (WPL)**. *(Sebelum produksi, rotasi ulang `WEBHOOK_HMAC_SECRET` di kedua Script Properties ke secret baru yang tidak pernah muncul di log/chat, lalu simpan ke `app/infra/.env`.)*
5. ✅ **Verifikasi HTTPS end-to-end:** `node app/scripts/verify-gas-webhooks.mjs` lulus **12 / 12** melawan `/exec` live (`GET` ping, `SIGNATURE_INVALID`, `ACTION_FORBIDDEN` untuk `opnameSetup`/`wplSetup`, serta `opname.health`, `opname.search`, `opname.logs`, `wpl.health`, `wpl.bootstrap`, `wpl.operators.list`).
