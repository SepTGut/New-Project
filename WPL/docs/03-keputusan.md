# 03 — Keputusan Sebelum Menulis Kode

> **Status (2026-12-11 — Superseded):** Rekomendasi awal di bawah (Web App + SQLite + filesystem + login terpisah) telah digantikan oleh arsitektur **sheet-native Google Sheets + Drive + link Google Sheet Master eksternal** yang diimplementasikan di `v1.0.0` (lihat [`08-v1-sheet-native.md`](08-v1-sheet-native.md)). Namun seluruh lima aturan *"Yang tidak boleh diulang"* pada bagian akhir tetap dipertahankan penuh.

Empat keputusan ini belum diambil. Semuanya menentukan arsitektur, jadi harus dijawab lebih dulu — bukan sambil jalan.

Untuk setiap keputusan: pilihan yang ada, bukti dari sistem lama, dan rekomendasi.

---

## Keputusan 1 — Antarmuka: web app, WhatsApp, atau hybrid?

### Pilihan

**A. Tetap WhatsApp (wizard chat)**

Cocok karena teknisi sudah memakainya dan tidak perlu instal apa pun. Tapi 7 langkah wizard di chat itu menyiksa: nama titik lokasi mencapai 150+ karakter, tidak muat di satu baris, dan pengguna harus mengetik angka sambil berdiri di lapangan.

**B. Web app (seperti Opname)**

Form lebih baik: dropdown bertingkat, input angka dengan satuan, upload foto dengan preview. Tapi butuh sinyal — dan area proyek sering blank.

**C. Hybrid — WhatsApp sebagai kanal masuk, web sebagai kanal input**

WhatsApp untuk trigger cepat + kirim foto (sudah jadi kebiasaan), web untuk isian terstruktur saat sinyal ada. Ini menambah kompleksitas: dua frontend, satu backend, satu model data.

### Bukti dari data lama

33 laporan nyata menunjukkan di mana wizard gagal:

- **`Progres` diisi 22 nilai berbeda** — `'30%'`, `'10'`, `'cek'`, `'1'`, `'- pemasangan bracket kipas ceiling'`. Orang mengetik apa saja karena tidak ada yang membimbing format.
- **Foto gagal total** — 0 dari 33 tersemat. Kirim foto lewat chat terasa mudah, tapi pipeline-nya yang rusak.
- **Nama pengirim kacau** — hanya 3 dari 33 dari login sungguhan. Sisanya nama profil WhatsApp.
- **7 langkah terlalu panjang** — beberapa laporan punya "jam selesai" 6 jam sebelum waktu input, tanda wizard ditinggal lalu dilanjutkan belakangan.

### Rekomendasi

**Web app untuk input, WhatsApp opsional nanti.** Alasan:

1. Field yang paling rusak (`Progres`) adalah field yang butuh **input terstruktur** — angka + satuan, atau `2/10`. Chat tidak bisa memaksa itu; web bisa.
2. Foto butuh pipeline yang bisa diverifikasi (upload → cek tersimpan → konfirmasi). Di web, itu satu request dengan respons nyata.
3. Login terintegrasi — hilangkan masalah identitas pengirim sepenuhnya.
4. Offline-first di web (service worker + antrian lokal) menyelesaikan kekhawatiran sinyal **tanpa** mengorbankan struktur. Ini justru lebih baik daripada WhatsApp, yang juga butuh sinyal untuk mengirim.

WhatsApp bisa ditambahkan belakangan sebagai kanal baca (notifikasi, rekap) tanpa mengubah model data.

---

## Keputusan 2 — Penyimpanan: Google Sheets, SQLite, atau Postgres?

### Pilihan

**A. Google Sheets** — konsisten dengan Opname, tanpa server, bisa dilihat langsung.

**B. SQLite** — satu file, tanpa server, transaksi ACID, query nyata.

**C. Postgres** — paling kuat, tapi butuh server dan operasi.

### Bukti dari data lama

Sistem lama menyimpan laporan di **file Excel lokal**, bukan Google Sheets. Konsekuensinya terdokumentasi:

- **Tanpa lock** → dua laporan bersamaan saling menghapus baris
- **Read-modify-write penuh** setiap submit → makin lambat seiring file membesar (file asli 4,8 MB)
- **Tidak ada backup** — webhook "cloud sync" ternyata no-op
- **Tidak bisa di-query** — agregasi progres dilakukan manual di Excel

Perhatikan: bagian gudang memakai Google Sheets **dengan** `LockService`, dan bagian itu tidak punya masalah korupsi. Bagian progres memakai Excel **tanpa** lock, dan itulah yang rusak.

### Rekomendasi

**SQLite untuk laporan, Google Sheets hanya untuk master yang sudah ada.**

Alasan:

1. Laporan progres adalah **data transaksional append-only** — pola yang persis cocok untuk database, bukan spreadsheet.
2. Agregasi ("berapa persen gedung X selesai?") butuh `GROUP BY`, bukan formula Excel.
3. SQLite = satu file, tanpa server, tanpa biaya operasi. Cukup untuk 36 gedung × 1.050 titik.
4. Foto disimpan di luar database (lihat Keputusan 3), database hanya menyimpan path.
5. Google Sheets tetap dipakai kalau ada kebutuhan melihat data mentah — tapi sebagai **ekspor**, bukan sumber kebenaran.

Kalau nanti butuh multi-user bersamaan dari banyak lokasi, SQLite bisa naik ke Postgres tanpa mengubah model data.

---

## Keputusan 3 — Foto: Drive, object storage, atau filesystem?

### Pilihan

**A. Google Drive** — konsisten dengan Opname, akses dari mana saja.

**B. Object storage (S3/R2)** — murah, cepat, skalabel.

**C. Filesystem lokal** — paling sederhana, tapi hilang kalau container dihapus.

### Bukti dari data lama

Sistem lama **mengklaim** menyimpan foto, tapi:

- 10 dari 33 baris punya nama file, **0 dari 33** benar-benar tersemat
- `xl/media/` dan `xl/drawings/` tidak ada di dalam zip
- `foto-laporan/` hanya berisi `.gitkeep`
- Bot tetap membalas *"Tersimpan & Tersemat"*

Kegagalannya **tidak terdeteksi** karena tidak ada verifikasi setelah simpan. Ini pelajaran utama: apa pun pilihannya, **verifikasi bahwa foto benar-benar tersimpan sebelum bilang sukses**.

### Rekomendasi

**Filesystem lokal untuk MVP, dengan abstraksi storage.**

Alasan:

1. Mulai sederhana — satu folder, path di database.
2. Bungkus di balik interface (`Storage.put()`, `Storage.get()`) supaya bisa pindah ke Drive/S3 tanpa mengubah domain logic.
3. **Wajib:** setelah `put()`, baca balik dan bandingkan ukuran/hash. Jangan pernah melaporkan sukses tanpa bukti.
4. Kompres di klien sebelum upload (foto lapangan bisa 3–5 MB; target <500 KB).

Drive masuk akal kalau foto harus diakses dari luar aplikasi. Tapi Drive punya kuota dan latensi — untuk 1.050 titik × banyak laporan, object storage lebih tepat.

---

## Keputusan 4 — Login: satu identitas dengan Opname, atau terpisah?

### Pilihan

**A. Satu identitas** — pengguna yang sama bisa akses Opname dan WPL.

**B. Terpisah** — WPL punya daftar penggunanya sendiri.

### Bukti dari data lama

- `!lapor` **tidak mengecek login sama sekali** — berbeda dari `!opname` yang mewajibkan
- Akibatnya `Nama Pengirim` = nama profil WhatsApp, bukan identitas terverifikasi
- `kendala` teks bebas masuk `innerHTML` dashboard tanpa escaping → **stored XSS** yang bisa mengambil alih nomor bot

### Rekomendasi

**Satu identitas, dipisah secara teknis.**

Alasan:

1. Pengguna nyatanya berbeda: petugas gudang vs teknisi lapangan. Tapi ada orang yang melakukan keduanya.
2. Sistem lama punya 2 akun (`admin`, `user1`) — dan **password tersimpan plaintext** di sheet `User` yang dipublikasikan sebagai CSV. Jangan tiru.
3. Kalau memakai ulang akun Opname, perbaiki dulu penyimpanan kredensialnya (hash, jangan plaintext; jangan publikasikan sheet-nya).
4. Minimal: WPL **wajib** punya autentikasi sendiri sebelum bisa menulis. Ini perbaikan wajib #5.

Untuk MVP, tabel `user` sederhana dengan password ter-hash sudah cukup. Jangan bagikan database user dengan Opname sebelum kredensial Opname diperbaiki.

---

## Ringkasan rekomendasi

| Keputusan | Rekomendasi | Alasan utama |
|---|---|---|
| Antarmuka | **Web app**, WhatsApp nanti | `Progres` butuh input terstruktur; offline-first menyelesaikan masalah sinyal |
| Penyimpanan | **SQLite** | Laporan = data transaksional; Excel/Sheets tidak bisa lock & query dengan benar |
| Foto | **Filesystem + abstraksi**, verifikasi wajib | Sederhana, tapi jangan ulangi bug "klaim sukses tanpa cek" |
| Login | **Terpisah dulu**, satu identitas nanti | Kredensial Opname belum layak dipakai bersama |

---

## Yang tidak boleh diulang

Terlepas dari keputusan di atas, lima hal ini adalah bug, bukan pilihan desain:

1. **Jangan klaim sukses tanpa verifikasi.** Bot lama bilang "foto tersemat" padahal tidak. Setiap operasi tulis harus membaca balik dan memastikan.
2. **Jangan simpan `Progres` sebagai teks bebas.** Butuh tipe eksplisit: `percentage | volume | ratio | freeText`.
3. **Jangan cap waktu selesai di awal.** `Jam Selesai` harus diisi saat submit, atau tidak ada sama sekali.
4. **Jangan menulis file bersama tanpa lock.** Kalau tetap pakai file, pakai journal append-only (NDJSON), bukan read-modify-write.
5. **Jangan render input pengguna ke HTML tanpa escaping.** `kendala` adalah vektor XSS di sistem lama.
