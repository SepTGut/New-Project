# Fase 2 — Backend & Web App

> **Status (2026-12-11 — Superseded oleh `v1.0.0`):** Prototipe Web App standalone, login password (`Auth.gs`), dan `MasterData.gs` statis pada Fase 2 telah digantikan oleh sistem **sheet-native `v1.0.0`** yang terhubung ke link Master Data eksternal, modal *Warm Stone & Ivory*, `onEdit`, segel integritas `About.gs`, serta lapisan `Service.gs` siap `wabot`. Rincian terkini ada di [`08-v1-sheet-native.md`](08-v1-sheet-native.md).

Tanggal: 2026-12-06
Status: **backend terverifikasi end-to-end. Satu langkah butuh klik Anda (izin Drive).**

---

## Keputusan yang dipakai

| # | Keputusan | Implementasi |
|---|---|---|
| D1 | **Progres = persen saja** | `normalizeProgres_()` hanya menerima 0–100. Teks seperti `"15 meter"` / `"2/10"` **ditolak**; kuantitas masuk `Keterangan`. |
| D2 | **`Tanggal` (kolom C) = tanggal pekerjaan pertama di-assign/diinput** | Disimpan di `_Pekerjaan.Tanggal Assign`, dipakai ulang untuk setiap laporan lanjutan pada pekerjaan yang sama. |
| D3 | **`IdLaporan` = sequence global** | 1, 2, 3, … unik lintas pekerjaan. |

### Konsekuensi D1 (jujur)

Progres sekarang **selalu** angka. Artinya `AVG(Progres)` selalu bisa dihitung — inilah yang tidak mungkin di sistem lama (22 nilai teks untuk 33 baris).

Tapi: kuantitas mentah seperti "15 meter" tidak lagi machine-readable. Itu trade-off yang Anda pilih, dan sudah didokumentasikan di `Progress.gs`.

---

## Struktur: 17 kolom terlihat, sisanya tersembunyi

Sheet `Laporan` tetap **persis 17 kolom** milik Anda. Hal yang tidak muat disimpan di sheet tersembunyi:

| Sheet | Isi | Terlihat? |
|---|---|---|
| `Laporan` | 17 kolom Anda | ✅ |
| `Master` | 1.050 titik + ID | ✅ |
| `Catatan` | dokumentasi format | ✅ |
| `User` | akun (salted SHA-256) | ✅ |
| `_Pekerjaan` | induk pekerjaan: `WI-0001`, tanggal assign, status, total laporan | 🙈 tersembunyi |
| `_Audit` | hash SHA-256 foto, waktu input, txnId | 🙈 tersembunyi |

**Kenapa `_Audit` ada:** 17 kolom tidak punya tempat untuk hash foto. Tanpa hash, tidak ada cara membuktikan foto benar tersimpan — bug yang menghapus 11 foto di sistem lama.

---

## Alur submit (10 langkah, 1 lock)

```
1. verify token          identitas nyata, bukan nama profil WA
2. claim txnId           double-tap tidak membuat 2 baris
3. validate lokasi       harus ada di master 1.050 titik
4. validate persen       0-100 (D1)
5. validate waktu        selesai >= mulai
6. resolve/buat pekerjaan + tanggal assign (D2)
7. simpan foto verified  hash dibaca ulang dari Drive
8. append Laporan        append-only, dibaca ulang & dicek
9. append _Audit         hash + input time + txn
10. update ringkasan pekerjaan
```

Langkah 6–10 dalam **satu lock** — laporan dan fotonya tidak bisa berbeda.

---

## Hasil uji end-to-end (nyata, bukan mock)

Dijalankan lewat deployment sementara, memakai akun uji:

```
login ok, role=admin
SUBMIT1  ok=true   idLaporan=5  idPekerjaan=WI-0003  progres=35  tanggal=2026-12-06
SUBMIT2  ok=false  code=DUPLICATE_SUBMIT          ← double-tap ditolak
SUBMIT3  ok=true   idLaporan=6  progres=55  totalLaporan=2   ← lanjut pekerjaan sama
RECENT   count=6, semua tanggal = "2026-12-06" (string, bukan Date)
REKAP    G.GSG: 6 laporan, avg=45
```

Yang terbukti:
- login → token → submit → baris masuk sheet
- **idempotency bekerja** (submit kedua ditolak)
- **IdLaporan global** (5, 6 — lanjut dari sebelumnya)
- **IdPekerjaan mengikat** beberapa laporan (WI-0003 dipakai 2×)
- **totalLaporan** bertambah 1 → 2
- **rekap rata-rata** benar (35 + 55 = 90 / 2 = 45)

Data uji sudah **dibersihkan**: `Laporan` 0 baris data, `_Pekerjaan`/`_Audit` kosong, `IdLaporan` kembali ke 1, `testadmin` dihapus.

---

## Tiga bug yang ditemukan & diperbaiki saat uji

| Bug | Gejala | Perbaikan |
|---|---|---|
| **Verifikasi tulis salah kolom** | `WRITE_UNVERIFIED` pada submit pertama | Membaca kolom B dan F **terpisah**, bukan menganggapnya bersebelahan |
| **`Tanggal` jadi objek Date** | API mengembalikan `Sun Dec 06 2026 00:00:00 GMT+0700…` | `normalizeDateCell_()` — Sheets mengubah string tanggal jadi Date saat dibaca |
| **Drive scope kurang** | `createFolder` / `getFoldersByName` ditolak | Scope dinaikkan `drive.file` → `drive` |

Bug ke-3 **belum bisa saya selesaikan sendiri** — lihat di bawah.

---

## ⚠️ Satu langkah yang butuh Anda

`setupAll()` melaporkan:

```
[GAGAL] Folder foto: Izin yang diperlukan: https://www.googleapis.com/auth/drive
```

Manifest sudah memakai scope `drive`, tapi **Google harus meminta izin itu ke Anda lewat browser** — tidak bisa disetujui lewat API.

**Cara menyelesaikan (30 detik):**

```
1. Buka spreadsheet → Extensions → Apps Script
2. Pilih fungsi: setupAll
3. Run
4. Muncul dialog izin → Review permissions → Allow
```

Setelah itu folder `WPL-Foto-Laporan` dibuat dan foto bisa disimpan.

Sampai langkah ini selesai, **laporan tetap bisa masuk** — hanya fotonya yang belum tersimpan.

---

## Isi GAS project sekarang

| File | Baris | Isi |
|---|---|---|
| `Config.gs` | 150 | kolom, konstanta, keputusan D1–D3 |
| `Util.gs` | 260 | string/date/hash/ID, `normalizeDateCell_` |
| `Progress.gs` | 150 | persen-only + parser legacy |
| `Repository.gs` | 540 | semua IO, lock, append-only, verifikasi |
| `Photos.gs` | 190 | Drive upload + verifikasi SHA-256 |
| `Auth.gs` | 290 | login, token, user management |
| `Api.gs` | 350 | 7 fungsi untuk web app |
| `Setup.gs` | 200 | `setupAll()`, `healthCheck()` |
| `Sheet.gs` | 640 | formatter, seed master, health |
| `MasterData.gs` | 1.054 | 1.050 titik (generated) |
| `Menu.gs` | 40 | menu WPL |
| `Index/Styles/AppJs.html` | ~1.100 | web app UI |

**Tes: 55 lulus, 0 gagal.**

---

## Yang belum dikerjakan (Fase 3–4)

| Fase | Isi |
|---|---|
| 3 | Deploy web app publik + uji dari HP |
| 4 | Impor 33 laporan lama (parser siap) |

**Web app UI sudah ada dan sudah di-deploy**, tapi deployment-nya masih `MYSELF` — perlu diubah ke `Anyone with Google account` supaya teknisi bisa membukanya.
