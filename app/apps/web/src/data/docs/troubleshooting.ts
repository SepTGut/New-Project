export interface TroubleshootingItem {
  id: string;
  systemId: string;
  systemName: string;
  symptom: string;
  causes: string[];
  steps: string[];
  escalateWhen: string;
}

export const TROUBLESHOOTING_ITEMS: TroubleshootingItem[] = [
  {
    "id": "kpm-status-locked",
    "systemId": "kpm",
    "systemName": "KPM / Line Feeding",
    "symptom": "Status pengiriman di menu Monitoring KPM terkunci (ikon gembok 🔒) dan tidak bisa diubah Admin",
    "causes": [
      "Ini bukan error: sistem sengaja mengunci tombol ubah status manual untuk Admin biasa.",
      "Status pengiriman hanya boleh bergerak lewat alur nyata di lapangan (Driver mengajukan berangkat → Security Pos Checker menyetujui → Penerima Workshop mengonfirmasi tiba)."
    ],
    "steps": [
      "Minta Driver menyelesaikan langkah pengajuan berangkat di Portal Driver.",
      "Minta Security di pos gerbang scan QR tengah pada kertas KPM lalu klik Setujui.",
      "Minta Penerima di workshop tujuan scan QR dari HP Driver atau QR kanan lalu konfirmasi terima.",
      "Setelah status berubah menjadi Tiba, tombol arsip Selesai akan aktif untuk Admin."
    ],
    "escalateWhen": "Jika ada kesalahan input fatal saat truk sudah terlanjur berangkat atau dokumen batal, hubungi Super Admin untuk mengubah atau memperbaiki baris terkait."
  },
  {
    "id": "kpm-qr-scan-fail",
    "systemId": "kpm",
    "systemName": "KPM / Line Feeding",
    "symptom": "QR Code kertas KPM tidak bisa dibuka / link QR mengarah ke halaman lama atau error",
    "causes": [
      "Cetak kertas KPM dilakukan sebelum alamat web portal diperbarui oleh Admin di pengaturan spreadsheet.",
      "Kamera HP belum diizinkan membuka browser, atau sinyal internet HP sedang mati."
    ],
    "steps": [
      "Pastikan paket data / Wi-Fi HP menyala lalu coba scan ulang QR di tempat yang terang.",
      "Jika halaman terbuka tertulis error atau 404, jangan panik: buka langsung alamat web portal KPM di browser HP, pilih menu Pos Checker (Gate Out) atau Konfirmasi Penerima, lalu ketik atau pilih Nomor KPM secara manual dari daftar.",
      "Laporkan ke Admin agar memperbarui pengaturan URL web di spreadsheet sebelum mencetak lembar KPM berikutnya."
    ],
    "escalateWhen": "Jika nomor KPM juga tidak muncul saat dicari manual di halaman Pos Checker / Konfirmasi Penerima, hubungi Admin."
  },
  {
    "id": "kpm-gps-not-moving",
    "systemId": "kpm",
    "systemName": "KPM / Line Feeding",
    "symptom": "Posisi truk Driver tidak bergerak atau tidak muncul di Live Radar Armada",
    "causes": [
      "Status KPM belum berstatus Jalan (masih Baru Dibuat / Belum Berangkat / Menunggu Gerbang).",
      "Izin Lokasi (GPS) di browser HP Driver ditolak atau mode Hemat Baterai menghentikan pelacakan."
    ],
    "steps": [
      "Pastikan KPM sudah disetujui Security gerbang sehingga statusnya bertuliskan Jalan.",
      "Di HP Driver, nyalakan GPS/Lokasi pada pengaturan cepat HP.",
      "Ketuk ikon gembok/setelan di sebelah alamat web browser HP → pastikan Izin Lokasi (Location) disetel Izinkan (Allow), lalu muat ulang halaman Portal Driver.",
      "Pastikan Admin menekan tombol Refresh atau tunggu pembaruan otomatis di halaman Live Radar Armada."
    ],
    "escalateWhen": "Jika GPS sudah diizinkan dan status sudah Jalan namun titik tetap hilang lebih dari 5 menit, laporkan ke Admin / IT."
  },
  {
    "id": "kpm-photo-or-signal-fail",
    "systemId": "kpm",
    "systemName": "KPM / Line Feeding",
    "symptom": "Gagal upload foto di Portal Driver atau Konfirmasi Penerima / pesan terlalu lambat",
    "causes": [
      "Sinyal internet di area workshop lemah atau paket data habis.",
      "Browser HP tidak diberi izin kamera untuk memotret."
    ],
    "steps": [
      "Tunggu sampai foto selesai dikecilkan (loading indikator berhenti) sebelum menekan tombol kirim.",
      "Jika gagal kirim karena sinyal, pindah sebentar ke area dengan sinyal lebih baik lalu tekan kirim ulang.",
      "Pastikan izin Kamera pada browser HP disetel Izinkan, atau pilih foto dari Galeri HP jika kamera web lambat merespons."
    ],
    "escalateWhen": "Jika muncul pesan \"API authentication is not configured\" atau error server merah berulang pada semua HP, segera hubungi Admin / IT."
  },
  {
    "id": "kpm-forgot-pin",
    "systemId": "kpm",
    "systemName": "KPM / Line Feeding",
    "symptom": "Lupa PIN / Password atau salah ketik akun hingga login terkunci sementara",
    "causes": [
      "Salah memasukkan username/PIN sebanyak 5 kali berturut-turut akan memicu pengamanan jeda 15 menit.",
      "Akun berstatus Nonaktif di tabel Users."
    ],
    "steps": [
      "Jangan menebak password lagi — tunggu 15 menit jika muncul pesan terlalu banyak percobaan login.",
      "Gunakan Kartu QR Login pribadi Anda jika punya agar langsung masuk tanpa mengetik password.",
      "Minta Admin membuka sheet Users di Google Sheets KPM untuk mengecek PIN/Username Anda dan memastikan kolom Status bertuliskan Aktif."
    ],
    "escalateWhen": "Hubungi Admin Logistik atau IT bila akun Anda belum terdaftar atau statusnya masih Nonaktif."
  },
  {
    "id": "sttpp-ref-error",
    "systemId": "sttpp",
    "systemName": "STTPP",
    "symptom": "Di sheet DataBase atau Log Kedatangan muncul tulisan #REF! (\"You need to connect these sheets\")",
    "causes": [
      "Spreadsheet sumber katalog material belum diizinkan terhubung oleh akun Google pemilik sheet (normal terjadi saat pertama kali membuka salinan file baru)."
    ],
    "steps": [
      "Klik tab DataBase atau Log Kedatangan yang menampilkan tulisan #REF!.",
      "Klik sekali pada sel A1 di pojok kiri atas.",
      "Akan muncul kotak peringatan kecil dengan tombol biru bertuliskan Izinkan Akses (Allow Access) — klik tombol biru tersebut.",
      "Tunggu 5–10 detik hingga daftar material muncul otomatis."
    ],
    "escalateWhen": "Jika tombol Izinkan Akses tidak muncul atau tertulis tidak punya izin ke file sumber, hubungi Admin pembuat spreadsheet."
  },
  {
    "id": "sttpp-number-not-incrementing",
    "systemId": "sttpp",
    "systemName": "STTPP",
    "symptom": "Saat input barang baru di Google Sheets STTPP, Nomor Urut Tahun & Bulan tidak muncul otomatis",
    "causes": [
      "Angka 1 belum diketik pada kolom M (ITEM), atau diisi pada baris header (baris 1–3).",
      "Koneksi rumus/skrip sedang memuat atau ada baris kosong di tengah tabel."
    ],
    "steps": [
      "Pastikan Anda mulai mengetik di baris data (baris ke-4 ke bawah) dengan klik menu ⬇️ Baris Terakhir → ➕ Loncat ke Baris Baru Kosong (Siap Ketik).",
      "Isi angka 1 pada kolom M (ITEM) lalu tekan Enter dan tunggu 2–3 detik agar kolom B sampai K terisi otomatis.",
      "Jika masih kosong, gunakan formulir dialog lewat ⚡ Menu STTPP → 📝 Buat / Input STTPP Baru (Form Dialog) supaya sistem mengisi baris secara langsung."
    ],
    "escalateWhen": "Jika menu ⚡ Menu STTPP tidak muncul sama sekali di Google Sheets setelah halaman di-refresh, minta pemilik spreadsheet mengecek otorisasi Apps Script."
  },
  {
    "id": "sttpp-invalid-camera-link",
    "systemId": "sttpp",
    "systemName": "STTPP",
    "symptom": "Saat scan QR Kamera HP Pekerja muncul tulisan \"Link Kamera Tidak Valid\" atau \"Akses Ditolak\"",
    "causes": [
      "QR yang dipindai adalah QR lama setelah Admin menekan tombol 🔁 Reset Link Kamera.",
      "Link kamera dibuka tidak utuh (kode ?k= di ujung link terpotong saat disalin)."
    ],
    "steps": [
      "Minta staf kantor membuka Google Sheets STTPP lalu klik ⚡ Menu STTPP → 📱 Link / QR Kamera HP Pekerja.",
      "Scan ulang QR Code terbaru langsung dari layar komputer.",
      "Simpan atau bookmark halaman baru tersebut bila sering dipakai pada hari yang sama."
    ],
    "escalateWhen": "Jika QR baru dari menu spreadsheet langsung memunculkan tulisan Google \"Akses Ditolak\" (403), hubungi Admin untuk memeriksa izin publikasi Web App Apps Script."
  },
  {
    "id": "sttpp-photo-missing-on-print",
    "systemId": "sttpp",
    "systemName": "STTPP",
    "symptom": "Foto barang tidak ikut muncul pada layar Cetak Dokumen STTPP",
    "causes": [
      "Link foto belum tersimpan di kolom U (FOTO DOKUMENTASI) pada baris STTPP yang sama.",
      "Kursor berada di baris nomor STTPP yang berbeda saat menekan tombol cetak."
    ],
    "steps": [
      "Periksa kolom U (paling kanan pada sheet STTPP) di baris nomor STTPP Anda — pastikan ada link atau chip file Drive.",
      "Klik satu sel pada baris STTPP tersebut, lalu buka ulang ⚡ Menu STTPP → 🖨️ Cetak Dokumen STTPP.",
      "Cara cepat alternatif dari PC: copy gambar, klik layar pratinjau cetak STTPP, tekan Ctrl+V lalu klik 💾 Simpan Foto Baru ke Drive."
    ],
    "escalateWhen": "Jika link ada di kolom U tetapi foto terus gagal dimuat, cek di Google Drive apakah file gambarnya terhapus atau masih bersifat privat."
  },
  {
    "id": "bot-no-reply",
    "systemId": "opname",
    "systemName": "Stock Opname & WPL (Bot/PWA)",
    "symptom": "Pesan ke Bot WhatsApp atau Telegram tidak dibalas sama sekali",
    "causes": [
      "Layanan container Bot di komputer/server kantor sedang berhenti atau sesi WhatsApp terputus.",
      "Di WhatsApp, Anda mengetik perintah memakai garis miring (/menu) padahal WhatsApp memakai tanda seru (!menu) — catatan: di Telegram bisa memakai garis miring (/menu)."
    ],
    "steps": [
      "Pastikan pesan diawali dengan ! (contoh: !menu) di WhatsApp atau / (contoh: /menu) di Telegram.",
      "Coba buka Aplikasi Web PWA di browser HP; jika PWA bisa dibuka normal, minta Admin masuk ke menu Panel Admin untuk memeriksa status Bot WA (harus WORKING) dan status Telegram Bot (harus Aktif).",
      "Jika status WhatsApp terputus, minta Admin klik Tampilkan QR Pairing di Panel Admin lalu scan ulang dengan WhatsApp."
    ],
    "escalateWhen": "Jika halaman Web PWA juga tidak bisa dibuka sama sekali, komputer/server Podman di kantor sedang mati — hubungi Admin / IT."
  },
  {
    "id": "bot-unauthorized",
    "systemId": "opname",
    "systemName": "Stock Opname & WPL (Bot/PWA)",
    "symptom": "Bot membalas \"⛔ Akses Belum Diotorisasi\" atau \"Akses Telegram Belum Diotorisasi\"",
    "causes": [
      "Nomor WhatsApp atau ID Telegram Anda belum didaftarkan Admin ke daftar operator resmi.",
      "Anda mengganti HP atau memakai nomor WA baru (perangkat LID belum ditautkan ke nomor WA)."
    ],
    "steps": [
      "Untuk Telegram: pastikan Anda sudah mengirim /start sekali ke bot. Akun Anda otomatis masuk ke antrean Admin.",
      "Catat nomor WhatsApp (atau ID Telegram yang dibalas oleh bot) lalu kirim ke Admin.",
      "Minta Admin membuka Panel Admin → Binding Nomor Operator (WA) atau Persetujuan User Telegram untuk mengaktifkan akses Opname dan/atau WPL bagi Anda.",
      "Setelah disetujui Admin, ketik !menu atau /menu kembali."
    ],
    "escalateWhen": "Jika Admin sudah mengaktifkan nama Anda tetapi balasan tetap \"Belum Diotorisasi\" (khusus WhatsApp dengan ID LID), minta Admin menautkan pending LID ke nomor WA Anda di Panel Admin."
  },
  {
    "id": "bot-trapped-wizard",
    "systemId": "wpl",
    "systemName": "WPL & Bot WA/Telegram",
    "symptom": "Bot terus meminta jawaban langkah sebelumnya / salah memilih menu di tengah pengisian",
    "causes": [
      "Sesi pengisian interaktif (wizard) sebelumnya belum selesai sehingga chat Anda masih dianggap jawaban langkah tersebut."
    ],
    "steps": [
      "Ketik !batal (di WhatsApp) atau /batal (di Telegram) lalu kirim — bot langsung membatalkan pengisian yang menggantung.",
      "Atau langsung ketik !menu / /menu untuk kembali ke menu utama.",
      "Jika butuh mengecek stok/pengadaan sebentar di tengah pengisian laporan WPL, ketik !faq <kata kunci> — fitur FAQ tidak akan menghapus progres isian Anda."
    ],
    "escalateWhen": "Jika balasan bot selalu gagal dengan kode error sistem setelah !batal, ketik !status lalu kirimkan tangkapan layarnya ke Admin."
  },
  {
    "id": "pwa-offline-outbox",
    "systemId": "opname",
    "systemName": "Stock Opname & WPL (PWA)",
    "symptom": "Sudah simpan hitungan Opname atau laporan WPL di PWA, tapi data belum muncul di Google Sheets",
    "causes": [
      "HP kehilangan koneksi Wi-Fi / seluler saat menekan Simpan sehingga PWA menampungnya sementara di Antrean Offline (IndexedDB Outbox)."
    ],
    "steps": [
      "Di PWA, buka menu Antrean Offline (Outbox).",
      "Lihat apakah ada daftar transaksi tertunda. Jika status jaringan sudah Online, klik tombol Kirim Sekarang.",
      "Jangan takut stok bertambah dua kali: setiap item di Outbox membawa kode unik txnId sehingga sistem otomatis mencegah duplikasi bila terkirim ulang."
    ],
    "escalateWhen": "Jika ada item di Outbox berstatus failed dengan pesan error merah, baca pesannya (mis. barang tidak ditemukan) dan perbaiki atau hapus antrean tersebut lalu hubungi Admin."
  },
  {
    "id": "opname-barcode-not-found",
    "systemId": "opname",
    "systemName": "Stock Opname",
    "symptom": "Barcode kartu tidak terbaca kamera PWA atau foto ke Bot menghasilkan \"Barang tidak ditemukan\"",
    "causes": [
      "Label barcode kertas terlipat, basah, buram, atau memantul cahaya lampu.",
      "Kartu masih memakai barcode lama sebelum barang memiliki ID 5 digit di kolom Main-Interface."
    ],
    "steps": [
      "Bersihkan lensa kamera HP, miringkan sedikit agar tidak memantulkan cahaya neon gudang, dan posisikan barcode di tengah kotak kamera.",
      "Jika tetap gagal scan, ketik ID 5 digit (yang tertulis tepat di bawah garis barcode pada kartu, misal 10001) atau nama barang di kotak pencarian FIND.",
      "Untuk kartu yang rusak/buram, cetak kartu baru lewat menu Cetak Kartu A4 di PWA."
    ],
    "escalateWhen": "Jika ID 5 digit yang tercetak di kartu tidak ditemukan sama sekali di aplikasi maupun Google Sheets, laporkan ke Admin Gudang untuk mengecek kolom Id di sheet Main-Interface."
  },
  {
    "id": "kpm-batch-rejected",
    "systemId": "kpm",
    "systemName": "KPM / Line Feeding",
    "symptom": "Keberangkatan KPM ditolak oleh Security di Pos Checker (Gate Out)",
    "causes": [
      "Muatan fisik di atas truk belum sesuai daftar material atau jumlah pada KPM.",
      "Keterangan atau foto muatan kurang jelas sehingga Checker memilih Tolak Keberangkatan."
    ],
    "steps": [
      "Baca alasan penolakan yang tampil di halaman Pos Checker atau Portal Driver.",
      "Perbaiki muatan di kendaraan (atau minta Admin mengedit daftar material di Monitoring KPM selama belum Jalan).",
      "Ambil ulang foto muatan yang jelas lalu ajukan ulang keberangkatan dari Portal Driver."
    ],
    "escalateWhen": "Jika barang memang tidak jadi dikirim sama sekali, minta Admin mencatat pembatalan di Monitoring KPM."
  },
  {
    "id": "sttpp-multiline-edit",
    "systemId": "sttpp",
    "systemName": "STTPP",
    "symptom": "Banyak barang menumpuk dalam satu sel (Alt+Enter) di sheet STTPP dan sulit diedit per baris",
    "causes": [
      "Data lama atau hasil penggabungan format menggabungkan beberapa item menjadi 1 sel teks multiline."
    ],
    "steps": [
      "Klik satu sel pada baris STTPP tersebut di Google Sheets STTPP.",
      "Pilih menu ⚡ Menu STTPP → 🛠️ Pemeliharaan & Format → 🔓 Pecah Baris STTPP Aktif (Edit per Item).",
      "Edit baris barang secara terpisah, lalu bila perlu gabung kembali saat selesai dengan 📐 Gabungkan ke Multiline & Perbaiki Format Sheet (Fix Format)."
    ],
    "escalateWhen": "Jika ingin memecah banyak baris sekaligus, minta Admin memakai menu 🔀 Pecah Semua Baris Multiline (Bulk Split)."
  },
  {
    "id": "wpl-dropdown-empty",
    "systemId": "wpl",
    "systemName": "WPL (Work Progress Log)",
    "symptom": "Daftar Gedung atau Titik Lokasi kosong di WPL Progress PWA atau Bot !lapor",
    "causes": [
      "Master Data titik lokasi di spreadsheet WaBot belum disinkronkan dari Google Sheet Master sumber."
    ],
    "steps": [
      "Di Web PWA WPL Progress, klik tombol Muat Ulang terlebih dahulu.",
      "Jika masih kosong, minta Admin membuka Google Sheets WaBot lalu klik ⚡ WPL → 📚 Master Data → 🔄 Sync Master Sekarang (atau dari Panel Admin PWA)."
    ],
    "escalateWhen": "Jika setelah sinkronisasi daftar masih kosong atau muncul error izin, pastikan Admin sudah menautkan URL Master Sheet yang aktif."
  },
  {
    "id": "telegram-miniapp-error",
    "systemId": "wpl",
    "systemName": "Bot Telegram & Mini App",
    "symptom": "Tombol /app atau Buka App di Telegram menampilkan \"Telegram Mini App Belum Dikonfigurasi\"",
    "causes": [
      "Telegram mewajibkan alamat HTTPS publik untuk membuka Mini App di dalam Telegram.",
      "Jika server berjalan lokal di laptop tanpa tunnel HTTPS (hanya localhost), Mini App dalam Telegram tidak bisa dibuka."
    ],
    "steps": [
      "Anda tetap bisa menggunakan seluruh perintah bot langsung di chat Telegram (/menu, /opname, /lapor, /lanjut, /rekap, /faq).",
      "Jika terhubung ke Wi-Fi kantor yang sama, buka langsung Web PWA lewat browser Chrome/Safari di HP.",
      "Untuk mengaktifkan tombol /app, Admin perlu mengisi Mini App URL HTTPS (dari tunnel atau domain HTTPS resmi) di Panel Admin — Telegram Bot."
    ],
    "escalateWhen": "Hubungi Admin sistem jika organisasi sudah memiliki domain HTTPS resmi namun tombol /app masih menolak dibuka."
  }
];
