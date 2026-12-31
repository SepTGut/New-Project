export interface GlossaryTerm {
  term: string;
  system: string;
  aliases: string[];
  meaning: string;
}

export interface AtomicQaPair {
  id: string;
  system: string;
  category: string;
  question: string;
  aliases: string[];
  short_answer: string;
  steps?: string[];
  ui_labels?: string[];
}

export const GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    "term": "KPM (Kartu Pengiriman Material)",
    "system": "KPM / Line Feeding",
    "aliases": [
      "kpm",
      "line feeding",
      "linefeeding",
      "surat jalan workshop",
      "kpp"
    ],
    "meaning": "Formulir pengiriman material antar workshop di Sistem KPM / Line Feeding (dari workshop asal ke workshop tujuan). Satu KPM kertas memiliki 3 QR Code."
  },
  {
    "term": "QR 1, QR 2, QR 3 pada Kertas KPM",
    "system": "KPM / Line Feeding",
    "aliases": [
      "qr kpm",
      "3 qr",
      "qr tengah",
      "qr kanan",
      "qr kiri"
    ],
    "meaning": "Kertas KPM punya 3 QR Code: QR 1 (kiri) untuk cetak/cek dokumen, QR 2 (tengah) untuk Security di Pos Checker (Gate Out) saat truk keluar gerbang, dan QR 3 (kanan) untuk Penerima di workshop tujuan saat serah terima barang."
  },
  {
    "term": "Pos Checker (Gate Out)",
    "system": "KPM / Line Feeding",
    "aliases": [
      "checker",
      "gate out",
      "pos gerbang",
      "security gerbang"
    ],
    "meaning": "Halaman verifikasi tanpa login di Web KPM yang dibuka Security pos gerbang dengan cara memindai QR 2 (tengah) untuk menyetujui atau menolak keberangkatan truk."
  },
  {
    "term": "Live Radar Armada",
    "system": "KPM / Line Feeding",
    "aliases": [
      "live radar",
      "peta gps",
      "tracking truk",
      "radar armada"
    ],
    "meaning": "Peta langsung di Web KPM Admin yang menampilkan keempat lokasi workshop (Candi Sewu, Tiron, Sukosari, Remul) serta pergerakan GPS truk Driver yang sedang berstatus Jalan."
  },
  {
    "term": "Status Terkunci 🔒 di KPM",
    "system": "KPM / Line Feeding",
    "aliases": [
      "status terkunci",
      "gembok kpm",
      "ubah status kpm"
    ],
    "meaning": "Pengaman di menu Monitoring KPM agar Admin biasa tidak bisa mengubah status secara manual. Status harus berjalan dari proses nyata Driver → Pos Checker (Gate Out) → Konfirmasi Penerima."
  },
  {
    "term": "STTPP (Surat Tanda Terima Penyerahan Produk)",
    "system": "STTPP",
    "aliases": [
      "sttpp",
      "sttp",
      "surat terima produk",
      "tanda terima"
    ],
    "meaning": "Dokumen resmi penyerahan produk yang dibuat di Google Sheets STTPP, dilengkapi penomoran otomatis tahunan/bulanan dan cetakan lanskap A4 berisi hingga 15 item beserta foto barang."
  },
  {
    "term": "Komat (Kode Material)",
    "system": "KPM & STTPP & Opname",
    "aliases": [
      "komat",
      "kode material",
      "kode barang",
      "part number"
    ],
    "meaning": "Kode unik identifikasi material/komponen. Di STTPP, mengetik Komat di kolom N otomatis mengisi Deskripsi Barang (kolom O) dan Satuan (kolom S)."
  },
  {
    "term": "UoM (Satuan Barang)",
    "system": "Semua Sistem",
    "aliases": [
      "uom",
      "satuan",
      "unit of measure",
      "pcs",
      "unit",
      "roll"
    ],
    "meaning": "Unit of Measure alias satuan jumlah barang, misalnya PCS, M (meter), UNIT, SET, PSG (pasang), SHT (lembar), L (liter), ROLL, atau STK (batang)."
  },
  {
    "term": "No. SJN (Surat Jalan)",
    "system": "STTPP",
    "aliases": [
      "sjn",
      "no sjn",
      "surat jalan vendor",
      "log kedatangan"
    ],
    "meaning": "Nomor Surat Jalan dari vendor/ekspedisi pengiriman barang yang dapat disinkronkan dari tab Log Kedatangan dan diedit langsung di layar cetak STTPP."
  },
  {
    "term": "Link / QR Kamera HP Pekerja",
    "system": "STTPP",
    "aliases": [
      "qr kamera sttpp",
      "upload foto sttpp",
      "kamera pekerja"
    ],
    "meaning": "QR Code khusus dari menu ⚡ Menu STTPP → 📱 Link / QR Kamera HP Pekerja yang membuka halaman upload foto browser HP tanpa login untuk mengisi kolom U (FOTO DOKUMENTASI)."
  },
  {
    "term": "#REF! / IMPORTRANGE",
    "system": "STTPP & KPM (Google Sheets)",
    "aliases": [
      "#ref!",
      "importrange",
      "izinkan akses",
      "allow access"
    ],
    "meaning": "Rumus Google Sheets yang menarik daftar material dari file master eksternal. Jika muncul #REF!, klik sel A1 lalu tekan tombol biru Izinkan Akses (Allow Access)."
  },
  {
    "term": "Stock Opname",
    "system": "Stock Opname",
    "aliases": [
      "opname",
      "stok opnam",
      "opnam",
      "hitung stok",
      "main-interface"
    ],
    "meaning": "Sistem penghitungan dan pencatatan mutasi stok barang gudang di Google Sheets OpName (tab Main-Interface & Log-Interface) beserta Web PWA dan Bot WA/Telegram."
  },
  {
    "term": "ID 5-Digit (Stock Opname)",
    "system": "Stock Opname",
    "aliases": [
      "id 5 digit",
      "id barang",
      "10001",
      "00001"
    ],
    "meaning": "Kode identifikasi permanen sepanjang 5 angka (contoh: 00001 atau 10001) pada tiap barang di Stock Opname. Tidak berubah meskipun baris sheet diurutkan ulang atau Kode Material bernilai minus (-)."
  },
  {
    "term": "Kartu Stok Material A4 (4/A4 T-Card)",
    "system": "Stock Opname",
    "aliases": [
      "kartu a4",
      "t-card",
      "kartu rak",
      "cetak kartu",
      "barcode rak"
    ],
    "meaning": "Kartu label barang siap tempel di rak gudang berukuran 4 kartu per lembar A4, dilengkapi barcode Code128 ID 5-Digit dan 15 baris tabel catat tangan."
  },
  {
    "term": "WPL (Work Progress Log)",
    "system": "WPL",
    "aliases": [
      "wpl",
      "progres kerja",
      "laporan teknisi",
      "work progress"
    ],
    "meaning": "Sistem pelaporan progres harian pekerjaan teknisi lapangan (persentase 0–100%, kendala, dan foto Mulai/Selesai) yang tersimpan di Google Sheets WaBot."
  },
  {
    "term": "WI-xxxx (ID Pekerjaan WPL)",
    "system": "WPL",
    "aliases": [
      "wi-",
      "id pekerjaan",
      "lanjutkan pekerjaan",
      "!lanjut"
    ],
    "meaning": "Kode nomor pekerjaan terbuka di WPL. Teknisi memakai kode ini lewat perintah !lanjut (di Bot) atau mode Lanjutkan Pekerjaan (di PWA/Sheet) untuk menyambung progres hari sebelumnya."
  },
  {
    "term": "PWA (Progressive Web App)",
    "system": "Opname & WPL (Web/Mobile)",
    "aliases": [
      "pwa",
      "web app",
      "aplikasi web",
      "add to home screen"
    ],
    "meaning": "Aplikasi web modern yang dapat dibuka langsung lewat browser HP atau dipasang ke layar utama HP seperti aplikasi biasa, mendukung kamera scan barcode dan penyimpanan offline."
  },
  {
    "term": "Antrean Offline (IndexedDB Outbox)",
    "system": "Opname & WPL (PWA)",
    "aliases": [
      "outbox",
      "antrean offline",
      "sinkronisasi offline",
      "txnid"
    ],
    "meaning": "Tempat penyimpanan sementara di memori browser HP saat sinyal internet hilang ketika mengirim Stock Opname atau WPL. Saat sinyal kembali, antrean otomatis terkirim tanpa menggandakan data berkat kode unik txnId."
  },
  {
    "term": "Bot WA (WAHA) & Bot Telegram",
    "system": "Opname & WPL (Bot)",
    "aliases": [
      "bot wa",
      "wabot",
      "waha",
      "bot telegram",
      "telegram mini app"
    ],
    "meaning": "Asisten chat di WhatsApp (memakai awalan ! seperti !menu) dan Telegram (memakai awalan / seperti /menu) untuk mencatat Stock Opname, melapor WPL, scan foto barcode, dan mencari !faq."
  },
  {
    "term": "Dual-Engine FAQ (!faq / /faq)",
    "system": "Opname & WPL (Bot/PWA)",
    "aliases": [
      "faq",
      "!faq",
      "/faq",
      "pengadaan",
      "bom pr po"
    ],
    "meaning": "Pencarian terpadu yang mencari jawaban dari dua sumber sekaligus: Panduan SOP Operasional dan status Pengadaan Material (BOM / PR / PO / ETA kedatangan) secara instan."
  },
  {
    "term": "Binding Operator & Pending Telegram",
    "system": "Opname & WPL (Admin)",
    "aliases": [
      "binding",
      "belum diotorisasi",
      "approve telegram",
      "lid"
    ],
    "meaning": "Daftar izin resmi di Panel Admin PWA yang menghubungkan nomor WhatsApp atau akun Telegram staf agar bot mau merespons dan mengetahui peran staf tersebut."
  },
  {
    "term": "Batch Departure (Berangkat Gabungan)",
    "system": "KPM / Line Feeding",
    "aliases": [
      "batch",
      "gabungan",
      "multi kpm",
      "sekaligus"
    ],
    "meaning": "Fitur di Portal Driver KPM agar 1 truk yang membawa beberapa surat KPM sekaligus cukup sekali foto muatan dan sekali persetujuan Security Pos Checker."
  },
  {
    "term": "Mode Satelit (Live Radar Armada)",
    "system": "KPM / Line Feeding",
    "aliases": [
      "satelit",
      "peta satelit",
      "layer peta"
    ],
    "meaning": "Tombol Satelit di halaman Live Radar Armada KPM untuk mengganti peta jalan biasa menjadi foto udara bangunan dan atap workshop."
  },
  {
    "term": "Foto Mulai & Foto Selesai (Before / After)",
    "system": "WPL",
    "aliases": [
      "foto mulai",
      "foto selesai",
      "before after",
      "sha-256 drive"
    ],
    "meaning": "Dua slot foto bukti di laporan progres WPL: kondisi sebelum pengerjaan (Mulai) dan kondisi sesudah pengerjaan (Selesai) yang disimpan otomatis ke Google Drive."
  },
  {
    "term": "Status Perday (Open / Closed)",
    "system": "WPL",
    "aliases": [
      "open",
      "closed",
      "inprogress",
      "ditunda",
      "job status"
    ],
    "meaning": "Penanda di laporan WPL apakah pekerjaan pada hari tersebut masih berlanjut (Open / InProgress) sehingga bisa disambung pakai !lanjut, atau sudah tuntas (Closed / Selesai)."
  },
  {
    "term": "Segel Integritas (About.gs)",
    "system": "Google Sheets (Semua Sistem)",
    "aliases": [
      "segel integritas",
      "about.gs",
      "sistem terkunci"
    ],
    "meaning": "Pengaman otomatis di Google Apps Script pada KPM, STTPP, dan WPL agar nama pembuat/instansi resmi tidak dimodifikasi sembarangan. Jika diubah ilegal, menu spreadsheet otomatis terkunci."
  }
];

export const ATOMIC_QA_PAIRS: AtomicQaPair[] = [
  {
    "id": "qa-01",
    "system": "Umum / Semua Sistem",
    "category": "Memilih Sistem",
    "question": "Apa bedanya KPM, STTPP, Stock Opname, dan WPL?",
    "aliases": [
      "beda kpm sttpp opname wpl",
      "kapan pakai sistem apa",
      "fungsi masing masing sistem"
    ],
    "short_answer": "Ada 4 sistem dengan tugas berbeda: (1) KPM / Line Feeding untuk mengirim barang antar workshop dan melacak truk di peta GPS. (2) STTPP untuk membuat dokumen cetak resmi Surat Tanda Terima Penyerahan Produk lengkap dengan foto barang. (3) Stock Opname untuk menghitung jumlah stok fisik barang di rak gudang. (4) WPL untuk mencatat persentase progres pekerjaan teknisi lapangan (0–100%).",
    "steps": [
      "Kirim barang antar workshop dengan truk dan verifikasi gerbang -> pakai KPM / Line Feeding.",
      "Buat surat tanda terima penyerahan produk resmi A4 -> pakai STTPP.",
      "Hitung stok barang gudang masuk/keluar/opname -> pakai Stock Opname.",
      "Lapor progres pekerjaan teknisi di gedung/bengkel -> pakai WPL."
    ],
    "ui_labels": [
      "Buat KPM Baru",
      "⚡ Menu STTPP",
      "Stock Opname",
      "WPL Progress"
    ]
  },
  {
    "id": "qa-02",
    "system": "Umum / Semua Sistem",
    "category": "Akses Aplikasi",
    "question": "Apakah pekerja lapangan harus menginstal aplikasi APK Android dari Play Store?",
    "aliases": [
      "install apk",
      "aplikasi hp",
      "download aplikasi",
      "perlu install app"
    ],
    "short_answer": "Tidak wajib menginstal APK untuk semua sistem. Untuk KPM, STTPP, Stock Opname, dan WPL, pekerja cukup membuka browser HP (Chrome/Safari) atau memakai chat WhatsApp/Telegram. Pada KPM, Driver juga punya aplikasi Android opsional tetapi semua fitur utamanya sudah tersedia di Web Portal Driver.",
    "steps": [
      "KPM Security & Penerima: cukup scan QR Code dengan kamera HP (tanpa login, tanpa instal).",
      "KPM Driver: cukup buka Portal Driver di browser HP.",
      "STTPP Pekerja Foto: cukup scan QR dari ⚡ Menu STTPP di browser HP.",
      "Opname & WPL: cukup chat Bot WA/Telegram atau buka PWA di browser (opsional pilih Tambah ke Layar Utama)."
    ],
    "ui_labels": [
      "Portal Driver",
      "📱 Link / QR Kamera HP Pekerja",
      "Stock Opname",
      "WPL Progress"
    ]
  },
  {
    "id": "qa-03",
    "system": "Umum / Semua Sistem",
    "category": "Keamanan & Login",
    "question": "Bagaimana cara mendapatkan Username, PIN, atau Password untuk login?",
    "aliases": [
      "lupa password",
      "lupa pin",
      "cara daftar akun",
      "minta akun baru"
    ],
    "short_answer": "Semua Username, PIN/Password, dan Kartu QR Login diatur dan dibuatkan langsung oleh Admin atau Super Admin di masing-masing sistem. Tidak ada pendaftaran mandiri tanpa persetujuan Admin.",
    "steps": [
      "Untuk KPM: minta Admin mengecek atau menambahkan akun Anda di Google Sheets KPM tab Users (atau lewat menu Kelola Pengguna di web).",
      "Untuk Opname & WPL PWA: minta Admin membuatkan akun di Panel Admin (/admin).",
      "Untuk Bot WhatsApp & Telegram: hubungi Admin untuk menyetujui nomor WA atau ID Telegram Anda (di Telegram, kirim /start dulu lalu tunggu persetujuan Admin)."
    ],
    "ui_labels": [
      "Kelola Pengguna",
      "Panel Admin"
    ]
  },
  {
    "id": "qa-04",
    "system": "KPM / Line Feeding",
    "category": "Alur Kerja KPM",
    "question": "Bagaimana urutan status pengiriman di sistem KPM dari awal sampai selesai?",
    "aliases": [
      "status kpm",
      "tahapan kpm",
      "baru dibuat belum berangkat jalan tiba selesai",
      "linefeeding"
    ],
    "short_answer": "KPM memiliki 5 urutan status resmi: (1) Baru Dibuat (saat Admin membuat KPM) → (2) Belum Berangkat / Menunggu Verifikasi Gerbang (Driver siap berangkat & foto muatan) → (3) Jalan (setelah Security Pos Checker menyetujui keberangkatan) → (4) Tiba (setelah Penerima workshop tujuan mengonfirmasi penerimaan + foto) → (5) Selesai (diarsipkan oleh Admin).",
    "steps": [
      "Admin membuat KPM baru → status Baru Dibuat.",
      "Driver memilih tugas dan mengajukan berangkat dengan foto muatan → Menunggu Pos Checker.",
      "Security Pos Checker scan QR 2 (tengah) dan menyetujui → status Jalan (GPS aktif).",
      "Penerima workshop scan QR HP Driver atau QR 3 (kanan) dan mengirim foto terima → status Tiba.",
      "Admin klik tombol arsip Selesai di Monitoring KPM → status Selesai."
    ],
    "ui_labels": [
      "Buat KPM Baru",
      "Portal Driver",
      "Pos Checker (Gate Out)",
      "Konfirmasi Penerima",
      "Monitoring KPM"
    ]
  },
  {
    "id": "qa-05",
    "system": "KPM / Line Feeding",
    "category": "Admin KPM",
    "question": "Bagaimana cara Admin membuat KPM baru di Web Portal?",
    "aliases": [
      "buat kpm",
      "cara bikin kpm",
      "tambah kpm baru",
      "terbitkan surat penugasan"
    ],
    "short_answer": "Masuk sebagai Admin ke Web Portal KPM, pilih menu Buat KPM Baru di sidebar kiri, isi Rute & Penugasan Lapangan (lokasi asal, tujuan, PIC, dan nama proyek), isi baris material (maksimal 15 item per lembar KPM), lalu klik tombol Terbitkan Surat Penugasan KPM.",
    "steps": [
      "Buka Web Portal KPM dan masuk dengan akun Admin dari Admin/IT.",
      "Klik Buat KPM Baru di sidebar kiri.",
      "Pilih Lokasi Berangkat (Asal), Lokasi Tiba (Tujuan), PIC Penanggung Jawab, dan isi Nama Proyek.",
      "Isi deskripsi material, jumlah, dan satuan pada Daftar Material Muatan (klik + Tambah Baris jika lebih dari 1 item, maksimal 15 baris).",
      "Klik Terbitkan Surat Penugasan KPM."
    ],
    "ui_labels": [
      "Buat KPM Baru",
      "Rute & Penugasan Lapangan",
      "+ Tambah Baris",
      "Terbitkan Surat Penugasan KPM"
    ]
  },
  {
    "id": "qa-06",
    "system": "KPM / Line Feeding",
    "category": "Cetak & QR KPM",
    "question": "Apa fungsi 3 QR Code yang tercetak di kertas KPM?",
    "aliases": [
      "3 qr code kpm",
      "qr kiri tengah kanan",
      "scan qr kpm mana"
    ],
    "short_answer": "Pada kertas KPM fisik tercetak 3 QR Code: QR Kiri untuk verifikasi dokumen/Admin, QR Tengah (QR 2) dipindai oleh Security di Pos Checker (Gate Out) saat truk keluar gerbang, dan QR Kanan (QR 3) dipindai oleh Penerima di workshop tujuan saat barang datang.",
    "steps": [
      "Saat truk mau keluar gerbang: Security scan QR Tengah.",
      "Saat truk sampai di workshop tujuan: Penerima scan QR di HP Driver atau QR Kanan pada kertas KPM."
    ],
    "ui_labels": [
      "⚡ Menu KPM",
      "🖨️ Cetak Dokumen KPM",
      "Pos Checker (Gate Out)",
      "Konfirmasi Penerima"
    ]
  },
  {
    "id": "qa-07",
    "system": "KPM / Line Feeding",
    "category": "Admin KPM",
    "question": "Kenapa Admin tidak bisa mengganti status KPM menjadi Jalan atau Tiba di Monitoring KPM?",
    "aliases": [
      "status kpm terkunci",
      "gembok monitoring kpm",
      "tidak bisa ubah status kpm"
    ],
    "short_answer": "Kolom status di Monitoring KPM sengaja dikunci (ikon gembok 🔒) bagi Admin biasa agar status Jalan hanya berubah setelah verifikasi Security Pos Checker, dan status Tiba hanya berubah setelah konfirmasi Penerima di tujuan. Admin biasa hanya bisa menekan tombol arsip Selesai setelah barang Tiba.",
    "steps": [
      "Cek status saat ini di Monitoring KPM.",
      "Jika masih menunggu gerbang, minta Security scan QR Tengah dan menyetujui keberangkatan.",
      "Jika sudah di lokasi tujuan, minta Penerima scan QR HP Driver atau QR Kanan.",
      "Setelah status menjadi Tiba, klik tombol Selesai untuk menutup KPM."
    ],
    "ui_labels": [
      "Monitoring KPM",
      "Selesai"
    ]
  },
  {
    "id": "qa-08",
    "system": "KPM / Line Feeding",
    "category": "Driver KPM",
    "question": "Bagaimana cara Driver membawa beberapa surat KPM sekaligus dalam satu kali jalan?",
    "aliases": [
      "batch kpm",
      "multi kpm driver",
      "kirim beberapa kpm sekaligus"
    ],
    "short_answer": "Di Portal Driver, Driver dapat mencentang lebih dari satu surat KPM yang siap berangkat (mode batch/gabungan), mengambil foto muatan sekali, lalu mengajukan keberangkatan bersama sehingga Security Pos Checker cukup sekali klik untuk menyetujui seluruh KPM dalam truk tersebut.",
    "steps": [
      "Buka Portal Driver di HP.",
      "Centang beberapa KPM yang berstatus Belum Berangkat / siap kirim.",
      "Ambil foto muatan dan ajukan keberangkatan.",
      "Security Pos Checker akan melihat daftar seluruh KPM dalam batch tersebut dan menyetujuinya sekaligus."
    ],
    "ui_labels": [
      "Portal Driver",
      "Pos Checker (Gate Out)"
    ]
  },
  {
    "id": "qa-09",
    "system": "KPM / Line Feeding",
    "category": "Peta & GPS KPM",
    "question": "Apa saja 4 workshop yang dipantau di Live Radar Armada KPM?",
    "aliases": [
      "workshop kpm",
      "lokasi kpm",
      "candi sewu tiron sukosari remul"
    ],
    "short_answer": "Live Radar Armada KPM memantau 4 titik workshop resmi PT Rekaindo Global Jasa beserta armada di jalannya: Candi Sewu, Tiron, Sukosari, dan Remul (Rejomulyo).",
    "steps": [
      "Buka menu Live Radar Armada di sidebar Admin.",
      "Lihat pin posisi keempat workshop serta ikon truk bergerak untuk KPM berstatus Jalan.",
      "Gunakan tombol pengubah lapisan peta jika ingin beralih ke tampilan satelit."
    ],
    "ui_labels": [
      "Live Radar Armada"
    ]
  },
  {
    "id": "qa-10",
    "system": "KPM / Line Feeding",
    "category": "Driver & Admin KPM",
    "question": "Bagaimana cara mencetak Kartu QR Login untuk Driver atau Staf KPM?",
    "aliases": [
      "kartu qr login kpm",
      "cetak id card kpm",
      "login scan qr"
    ],
    "short_answer": "Admin atau Super Admin dapat mencetak Kartu QR Login dari Google Sheets lewat menu ⚡ Menu KPM → 📇 Cetak Kartu QR Pengguna (ID Card), atau dari menu Kelola Pengguna di Web Portal KPM.",
    "steps": [
      "Pastikan staf sudah terdaftar dan berstatus Aktif di sheet Users.",
      "Buka Google Sheets KPM dan klik ⚡ Menu KPM → 📇 Cetak Kartu QR Pengguna (ID Card), atau buka Kelola Pengguna di Web Portal.",
      "Cetak kartu lalu serahkan ke masing-masing Driver/staf untuk scan login cepat dengan kamera HP."
    ],
    "ui_labels": [
      "⚡ Menu KPM",
      "📇 Cetak Kartu QR Pengguna (ID Card)",
      "Kelola Pengguna"
    ]
  },
  {
    "id": "qa-11",
    "system": "STTPP",
    "category": "Penomoran & Input STTPP",
    "question": "Bagaimana cara membuat dokumen STTPP baru di Google Sheets STTPP?",
    "aliases": [
      "buat sttpp baru",
      "input sttpp",
      "cara isi sttp",
      "nomer sttpp otomatis"
    ],
    "short_answer": "Ada dua cara membuat STTPP baru: (1) Ketik angka 1 di kolom M (ITEM) pada baris kosong mulai baris 4 di sheet STTPP — sistem langsung mengisi Tanggal serta menaikkan No Urut Tahun dan No Urut Bulan otomatis; atau (2) Klik menu ⚡ Menu STTPP → 📝 Buat / Input STTPP Baru (Form Dialog) untuk mengisi lewat formulir.",
    "steps": [
      "Klik ⬇️ Baris Terakhir → ➕ Loncat ke Baris Baru Kosong (Siap Ketik) agar berada di baris paling bawah.",
      "Ketik angka 1 di kolom M (ITEM) atau buka ⚡ Menu STTPP → 📝 Buat / Input STTPP Baru (Form Dialog).",
      "Masukkan Kode Material di kolom N agar Deskripsi Barang (kolom O) dan Satuan (kolom S) terisi otomatis.",
      "Isi Proyek (kolom J), PIC (kolom L), dan jumlah Qty."
    ],
    "ui_labels": [
      "⚡ Menu STTPP",
      "📝 Buat / Input STTPP Baru (Form Dialog)",
      "⬇️ Baris Terakhir"
    ]
  },
  {
    "id": "qa-12",
    "system": "STTPP",
    "category": "Penomoran & Input STTPP",
    "question": "Bagaimana aturan penomoran STTPP dan apakah nomor bulanan reset otomatis?",
    "aliases": [
      "format nomor sttpp",
      "reset nomor bulan sttpp",
      "no urut tahun bulan sttpp"
    ],
    "short_answer": "Format cetakan resmi STTPP contohnya 598.04/REKA/STTP/PPO/XI/YYYY. No Urut Tahun terus naik sepanjang tahun, sedangkan No Urut Bulan otomatis kembali (reset) ke 01 setiap berganti bulan kalender baru saat mengisi ITEM = 1.",
    "steps": [
      "Tidak perlu menghitung ulang nomor secara manual.",
      "Saat berganti bulan dan mengetik ITEM = 1 pada baris baru, No Urut Tahun naik +1 dan No Urut Bulan mulai lagi dari 01."
    ],
    "ui_labels": [
      "⚡ Menu STTPP",
      "⚙️ Pengaturan Format Nomor STTPP"
    ]
  },
  {
    "id": "qa-13",
    "system": "STTPP",
    "category": "Foto Dokumentasi STTPP",
    "question": "Bagaimana cara pekerja lapangan upload foto barang ke STTPP lewat HP?",
    "aliases": [
      "upload foto sttpp",
      "kamera hp sttpp",
      "qr foto sttpp",
      "kolom u sttpp"
    ],
    "short_answer": "Staf kantor membuka ⚡ Menu STTPP → 📱 Link / QR Kamera HP Pekerja, lalu pekerja memindai QR Code tersebut dengan kamera HP biasa (tanpa instal aplikasi). Di halaman Kamera Dokumentasi STTPP, pilih nomor urut STTPP, ambil foto barang, dan upload — link foto otomatis masuk ke Google Drive dan kolom U (FOTO DOKUMENTASI).",
    "steps": [
      "Buka Google Sheets STTPP dan klik ⚡ Menu STTPP → 📱 Link / QR Kamera HP Pekerja.",
      "Pekerja memindai QR Code menggunakan kamera HP.",
      "Pilih atau ketik nomor STTPP yang difoto, ambil foto, dan tekan upload.",
      "Periksa kolom U pada baris STTPP di spreadsheet: link Drive akan terisi otomatis."
    ],
    "ui_labels": [
      "⚡ Menu STTPP",
      "📱 Link / QR Kamera HP Pekerja",
      "📸 Kamera Dokumentasi STTPP"
    ]
  },
  {
    "id": "qa-14",
    "system": "STTPP",
    "category": "Cetak & Foto PC STTPP",
    "question": "Bagaimana cara menempel foto langsung dari komputer saat mencetak STTPP?",
    "aliases": [
      "paste foto sttpp",
      "ctrl v foto sttpp",
      "cetak sttpp a4",
      "simpan foto ke drive"
    ],
    "short_answer": "Saat membuka layar pratinjau cetak lewat ⚡ Menu STTPP → 🖨️ Cetak Dokumen STTPP, staf di komputer bisa langsung menekan Ctrl+V (paste gambar) atau drag-and-drop foto ke layar cetak, lalu klik 💾 Simpan Foto Baru ke Drive sebelum mencetak.",
    "steps": [
      "Klik baris nomor STTPP di spreadsheet lalu pilih ⚡ Menu STTPP → 🖨️ Cetak Dokumen STTPP.",
      "Edit No. SJN atau No. Kontrak bila perlu langsung di layar preview.",
      "Jika ingin menambah foto dari komputer: salin gambar lalu tekan Ctrl+V pada layar preview dan klik 💾 Simpan Foto Baru ke Drive.",
      "Klik cetak (ukuran A4 Landscape, otomatis mengisi hingga 15 baris per halaman)."
    ],
    "ui_labels": [
      "🖨️ Cetak Dokumen STTPP",
      "💾 Simpan Foto Baru ke Drive"
    ]
  },
  {
    "id": "qa-15",
    "system": "STTPP",
    "category": "Masalah STTPP",
    "question": "Kenapa muncul tulisan #REF! pada sheet DataBase atau Log Kedatangan di STTPP?",
    "aliases": [
      "#ref! sttpp",
      "importrange ref",
      "izinkan akses database"
    ],
    "short_answer": "Tulisan #REF! (\"You need to connect these sheets\") muncul karena rumus IMPORTRANGE di sel A1 belum diizinkan terhubung ke spreadsheet master. Klik sel A1 pada tab tersebut lalu klik tombol biru Izinkan Akses (Allow Access).",
    "steps": [
      "Buka tab DataBase atau Log Kedatangan yang berisi tulisan #REF!.",
      "Klik sekali sel A1.",
      "Klik tombol biru Izinkan Akses / Allow Access yang muncul.",
      "Jika formula A1 terhapus, jalankan ulang lewat ⚡ Menu STTPP → 📊 Master Data & Konfigurasi."
    ],
    "ui_labels": [
      "🔄 Setup / Sinkronisasi IMPORTRANGE DataBase Material",
      "📥 Setup / Sinkronisasi IMPORTRANGE Log Kedatangan"
    ]
  },
  {
    "id": "qa-16",
    "system": "Stock Opname",
    "category": "Identitas & Sheet Opname",
    "question": "Apa fungsi ID 5-digit pada Stock Opname dan bagaimana formatnya?",
    "aliases": [
      "id 5 digit opname",
      "kolom id opname",
      "kenapa pakai id bukan komat"
    ],
    "short_answer": "ID 5-digit (contoh 10001 atau 00042) adalah kunci pengenal unik untuk setiap barang di Stock Opname karena banyak material belum punya Kode Material (isi masih \"-\"). ID 5-digit tidak pernah berubah walau baris di Google Sheets diurutkan ulang dan dipakai sebagai kode pada barcode Kartu Stok A4.",
    "steps": [
      "Saat mencari barang atau scan barcode, gunakan ID 5-digit agar tepat sasaran.",
      "Jika ada baris manual baru yang ID-nya kosong, Admin dapat klik ⚡ Opname → 📋 Data Item → 🔢 Isi Id yang Kosong."
    ],
    "ui_labels": [
      "⚡ Opname",
      "🔢 Isi Id yang Kosong"
    ]
  },
  {
    "id": "qa-17",
    "system": "Stock Opname",
    "category": "Mutasi Stok (Bot & PWA)",
    "question": "Bagaimana format angka untuk tambah stok, kurangi stok, atau hitung fisik opname?",
    "aliases": [
      "format opname",
      "+5 -2",
      "hitung fisik stok",
      "pergerakan stok"
    ],
    "short_answer": "Di Stock Opname (Bot maupun Sheet/PWA): awali tanda plus (+5) untuk barang masuk / tambah stok, awali tanda minus (-2) untuk barang keluar / kurangi stok, atau ketik angka polos (10) untuk langsung menyetel jumlah hasil hitung fisik terbaru. Kata \"rusak\" atau \"normal\" dipakai untuk menandai status kondisi barang.",
    "steps": [
      "Barang masuk 5 pcs → masukkan +5.",
      "Barang keluar 2 pcs → masukkan -2.",
      "Hasil hitung ulang rak ternyata ada 10 pcs → masukkan 10.",
      "Lewat jalur cepat bot WhatsApp: ketik !opname 10001 +5 (atau /opname 10001 +5 di Telegram)."
    ],
    "ui_labels": [
      "!opname",
      "➕ Stok Masuk",
      "➖ Stok Keluar",
      "✏️ Set Qty (Koreksi)"
    ]
  },
  {
    "id": "qa-18",
    "system": "Stock Opname",
    "category": "Kartu Stok A4",
    "question": "Bagaimana cara mencetak Kartu Stok Material 4 per lembar A4 di Stock Opname?",
    "aliases": [
      "cetak kartu opname",
      "kartu material a4",
      "t-card opname",
      "barcode rak opname"
    ],
    "short_answer": "Ada dua cara mencetak Kartu Stok 4/A4: (1) Di Aplikasi Web PWA buka menu Stock Opname lalu klik tombol Cetak Kartu A4, pilih rentang nomor item (misal 1-4, 7), lalu cetak A4 Portrait; atau (2) Di Google Sheets OpName klik ⚡ Opname → 📋 Data Item → 🏷️ Cetak Kartu Material (4/A4).",
    "steps": [
      "Buka Cetak Kartu A4 di PWA (atau 🏷️ Cetak Kartu Material (4/A4) di Google Sheets).",
      "Pilih sumber barcode ID 5-Digit (disarankan) dan ketik rentang nomor item atau pilih item.",
      "Klik cetak ke kertas A4 Portrait (4 kartu per halaman) lalu tempelkan ke rak gudang."
    ],
    "ui_labels": [
      "Cetak Kartu A4",
      "🏷️ Cetak Kartu Material (4/A4)"
    ]
  },
  {
    "id": "qa-19",
    "system": "Stock Opname",
    "category": "Scan Barcode",
    "question": "Bagaimana cara memindai barcode Kartu Stok memakai HP?",
    "aliases": [
      "scan barcode opname",
      "foto barcode bot",
      "kamera barcode pwa"
    ],
    "short_answer": "Ada dua cara scan barcode: (1) Di Aplikasi Web PWA menu Stock Opname, klik ikon Scan Barcode dan arahkan kamera HP ke kartu rak; atau (2) Di Bot WhatsApp/Telegram, cukup foto kartu barcode dan kirim langsung ke chat bot tanpa perlu mengetik perintah apa pun.",
    "steps": [
      "Pastikan pencahayaan cukup dan kamera tidak memantulkan silau plastik kartu.",
      "Setelah terbaca, masukkan jumlah perubahan stok (+N, -N, atau angka fisik) lalu simpan."
    ],
    "ui_labels": [
      "Stock Opname"
    ]
  },
  {
    "id": "qa-20",
    "system": "Stock Opname",
    "category": "Offline PWA",
    "question": "Apa yang terjadi jika gudang tidak ada sinyal saat petugas menyimpan Stock Opname di PWA?",
    "aliases": [
      "sinyal hilang opname",
      "outbox pwa",
      "antrean offline",
      "stok ganda"
    ],
    "short_answer": "Jika sinyal hilang, Aplikasi Web PWA menyimpan transaksi dengan aman ke menu Antrean Offline (IndexedDB Outbox). Begitu HP terhubung internet kembali, data otomatis dikirim ke Google Sheets dengan ID unik txnId sehingga stok tidak pernah tercatat ganda.",
    "steps": [
      "Tetap lanjutkan pekerjaan mencatat stok di PWA seperti biasa.",
      "Saat kembali ke area bersinyal, buka menu Antrean Offline (Outbox) dan tekan Kirim Sekarang bila belum terkirim otomatis."
    ],
    "ui_labels": [
      "Antrean Offline (IndexedDB Outbox)",
      "Kirim Sekarang"
    ]
  },
  {
    "id": "qa-21",
    "system": "WPL (Work Progress Log)",
    "category": "Lapor Progres WPL",
    "question": "Bagaimana cara teknisi melaporkan progres pekerjaan baru lewat Bot WhatsApp atau Telegram?",
    "aliases": [
      "cara lapor wpl",
      "!lapor",
      "/lapor",
      "lapor progres baru bot"
    ],
    "short_answer": "Untuk pekerjaan baru, teknisi mengetik !lapor di WhatsApp (atau /lapor di Telegram). Bot akan memandu langkah demi langkah: pilih Gedung → Sub Pekerjaan → Titik Lokasi → isi persentase atau volume selesai → Status (Open/Closed) → Kendala → kirim Foto Mulai & Selesai (ketik \"-\" jika lewat).",
    "steps": [
      "Buka chat Bot WhatsApp atau Telegram yang sudah disetujui Admin.",
      "Kirim !lapor (WhatsApp) atau /lapor (Telegram).",
      "Balas dengan angka pilihan Gedung, Sub Pekerjaan, dan Titik Lokasi.",
      "Masukkan progres (0–100 atau volume selesai), status, keterangan kendala, serta foto bukti."
    ],
    "ui_labels": [
      "!lapor",
      "/lapor"
    ]
  },
  {
    "id": "qa-22",
    "system": "WPL (Work Progress Log)",
    "category": "Lapor Progres WPL",
    "question": "Apa bedanya !lapor dan !lanjut di Bot WPL?",
    "aliases": [
      "beda lapor dan lanjut",
      "!lanjut",
      "/lanjut",
      "wi-"
    ],
    "short_answer": "Pakai !lapor untuk memulai pekerjaan baru dari nol (membuat kode pekerjaan WI-xxxx baru). Pakai !lanjut jika ingin melanjutkan update progres dari pekerjaan yang sebelumnya masih berstatus Open agar riwayat progres pekerjaannya menyambung di nomor WI-xxxx yang sama.",
    "steps": [
      "Pekerjaan baru hari ini → ketik !lapor (/lapor di Telegram).",
      "Menyambung pekerjaan kemarin yang belum 100% → ketik !lanjut (/lanjut di Telegram) lalu pilih nomor WI-xxxx."
    ],
    "ui_labels": [
      "!lapor",
      "!lanjut",
      "🆕 Pekerjaan Baru",
      "🔄 Lanjutkan Pekerjaan"
    ]
  },
  {
    "id": "qa-23",
    "system": "WPL (Work Progress Log)",
    "category": "Rekap & Pengisian WPL",
    "question": "Bagaimana cara melihat rekap progres pekerjaan semua gedung?",
    "aliases": [
      "rekap wpl",
      "!rekap",
      "/rekap",
      "lihat progres gedung"
    ],
    "short_answer": "Di Bot WA/Telegram ketik !rekap (atau !rekap GSG untuk gedung tertentu). Di Web PWA buka menu Rekap Gedung. Di Google Sheets WaBot klik ⚡ WPL → 📊 Rekap & Riwayat.",
    "steps": [
      "Via Bot: kirim !rekap atau /rekap.",
      "Via PWA: buka menu WPL Progress atau Rekap Gedung.",
      "Via Spreadsheet: klik ⚡ WPL → 📊 Rekap & Riwayat."
    ],
    "ui_labels": [
      "!rekap",
      "/rekap",
      "WPL Progress",
      "📊 Rekap & Riwayat"
    ]
  },
  {
    "id": "qa-24",
    "system": "Bot WA & Telegram + FAQ",
    "category": "Perintah Bot",
    "question": "Apa perbedaan perintah Bot WhatsApp dan Bot Telegram?",
    "aliases": [
      "tanda seru vs garis miring",
      "! vs /",
      "perintah bot wa telegram"
    ],
    "short_answer": "Fungsi kedua bot sama persis. Bot WhatsApp memakai awalan tanda seru (!) seperti !menu, !opname, !lapor, !faq, !batal. Bot Telegram mendukung awalan garis miring (/) seperti /menu, /opname, /lapor, /faq, /batal sekaligus menyediakan tombol menu interaktif.",
    "steps": [
      "Di WhatsApp ketik: !menu untuk membuka daftar perintah.",
      "Di Telegram ketik: /menu atau tekan tombol di layar chat."
    ],
    "ui_labels": [
      "!menu",
      "/menu",
      "!help",
      "/help"
    ]
  },
  {
    "id": "qa-25",
    "system": "Bot WA & Telegram + FAQ",
    "category": "Perintah Darurat Bot",
    "question": "Bagaimana cara keluar jika salah tekan atau terjebak di tengah langkah formulir Bot?",
    "aliases": [
      "batal bot",
      "keluar wizard bot",
      "!batal",
      "salah input bot"
    ],
    "short_answer": "Ketik !batal (di WhatsApp) atau /batal (di Telegram) atau langsung ketik !menu / /menu kapan saja. Sistem langsung membersihkan langkah yang menggantung tanpa memengaruhi data yang belum dikirim.",
    "steps": [
      "Kirim !batal atau !menu di chat bot.",
      "Bot akan menjawab sesi dibatalkan dan siap menerima perintah baru."
    ],
    "ui_labels": [
      "!batal",
      "/batal",
      "!menu",
      "/menu"
    ]
  },
  {
    "id": "qa-26",
    "system": "Bot WA & Telegram + FAQ",
    "category": "Dual-Engine FAQ",
    "question": "Bagaimana cara mencari jadwal kedatangan material (BOM/PR/PO) lewat Bot atau PWA?",
    "aliases": [
      "cari pengadaan",
      "status po",
      "eta barang",
      "!faq",
      "/faq",
      "faq.xlsx"
    ],
    "short_answer": "Ketik !faq <nama material atau kode> di WhatsApp (atau /faq <kata kunci> di Telegram), misalnya !faq kabel NYY atau !faq MCB. Di Web PWA buka menu FAQ. Hasil akan menampilkan panduan SOP sekaligus status PR, nomor PO, status kedatangan, dan ETA material.",
    "steps": [
      "Di Bot WA/Telegram ketik: !faq <kata kunci material>.",
      "Anda tetap bisa mengetik !faq di tengah pengisian !lapor atau !opname tanpa kehilangan progres.",
      "Di PWA buka menu FAQ untuk filter per Bangunan / Status PO atau klik Ekspor CSV."
    ],
    "ui_labels": [
      "!faq",
      "/faq",
      "FAQ",
      "Ekspor CSV"
    ]
  },
  {
    "id": "qa-27",
    "system": "Bot WA & Telegram + FAQ",
    "category": "Admin Bot Pairing",
    "question": "Bagaimana cara Admin menghubungkan WhatsApp Bot jika sesi terputus?",
    "aliases": [
      "qr pairing wa",
      "bot wa mati",
      "pairing code",
      "waha working"
    ],
    "short_answer": "Admin login ke Web PWA lalu buka Panel Admin (/admin). Pada panel WhatsApp Bot (WAHA), klik Tampilkan QR Pairing dan scan dari HP bot (WhatsApp → Perangkat Tertaut), atau masukkan nomor WA bot dan klik Minta Pairing Code untuk memakai kode 8 digit. Pastikan status kembali menjadi WORKING.",
    "steps": [
      "Buka Panel Admin (/admin) di Web PWA.",
      "Klik Refresh untuk melihat status WAHA.",
      "Klik Tampilkan QR Pairing atau Minta Pairing Code.",
      "Tautkan dari WhatsApp HP khusus bot sampai status menjadi WORKING."
    ],
    "ui_labels": [
      "Panel Admin",
      "Tampilkan QR Pairing",
      "Minta Pairing Code",
      "Refresh"
    ]
  },
  {
    "id": "qa-28",
    "system": "Bot WA & Telegram + FAQ",
    "category": "Admin Telegram",
    "question": "Bagaimana cara menyetujui teknisi baru yang mau memakai Bot Telegram?",
    "aliases": [
      "approve telegram",
      "user telegram baru",
      "persetujuan telegram",
      "bot telegram belum otorisasi"
    ],
    "short_answer": "Minta teknisi mengirim /start sekali ke Bot Telegram. Akunnya langsung muncul di antrean Persetujuan User Telegram pada menu Panel Admin (/admin) di Web PWA (atau lewat perintah /admin di Telegram Admin). Isi Nama Operator, Role, centang izin Opname/WPL, lalu klik Setujui.",
    "steps": [
      "Teknisi mengirim /start ke Bot Telegram.",
      "Admin membuka Panel Admin (/admin) di PWA.",
      "Cari nama teknisi di daftar pending, isi Nama Operator, pilih Role, centang izin WPL/Opname, lalu klik Setujui."
    ],
    "ui_labels": [
      "Panel Admin",
      "Setujui",
      "/admin"
    ]
  },
  {
    "id": "qa-29",
    "system": "Stock Opname & WPL",
    "category": "Cek Kesehatan Sistem",
    "question": "Bagaimana cara cepat memeriksa apakah Bot masih terhubung normal ke Google Sheets Opname dan WPL?",
    "aliases": [
      "cek koneksi bot",
      "!status",
      "/status",
      "bot error"
    ],
    "short_answer": "Ketik !status di WhatsApp atau /status di Telegram. Bot akan membalas status akun Anda, izin modul (Opname/WPL), serta status koneksi ke Google Sheets Opname dan Google Sheets WPL (Terhubung atau Gangguan).",
    "steps": [
      "Kirim !status (WA) atau /status (Telegram).",
      "Pastikan GAS Opname dan GAS WPL keduanya tertulis Terhubung.",
      "Jika tertulis Gangguan, laporkan hasil pesan !status kepada Admin / IT."
    ],
    "ui_labels": [
      "!status",
      "/status"
    ]
  },
  {
    "id": "qa-30",
    "system": "Google Sheets (Semua Sistem)",
    "category": "Integritas & Menu Sheet",
    "question": "Apa yang harus dilakukan jika menu kustom (⚡ Menu KPM / ⚡ Menu STTPP / ⚡ Opname / ⚡ WPL) tidak muncul saat membuka Google Sheets?",
    "aliases": [
      "menu gas tidak muncul",
      "about.gs terkunci",
      "segel integritas",
      "onopen"
    ],
    "short_answer": "Menu kustom Google Sheets butuh 3–5 detik setelah halaman dimuat untuk muncul di sebelah menu Bantuan. Jika tetap tidak muncul setelah muat ulang (refresh) browser, jangan ubah file About.gs atau kode skrip karena pengaman segel integritas akan mengunci seluruh menu otomatis; hubungi Admin pemilik file.",
    "steps": [
      "Tunggu 5 detik setelah spreadsheet terbuka atau muat ulang tab browser (F5).",
      "Pastikan Anda membuka spreadsheet dengan akun Google yang diberi izin edit.",
      "Jika muncul menu bertuliskan Terkunci atau menu tidak tampil sama sekali, hubungi Admin / pembuat sistem."
    ],
    "ui_labels": [
      "⚡ Menu KPM",
      "⚡ Menu STTPP",
      "⚡ Opname",
      "⚡ WPL"
    ]
  },
  {
    "id": "qa-31",
    "system": "KPM / Line Feeding",
    "category": "Cetak & Kertas KPM",
    "question": "Berapa maksimal baris material dalam satu formulir KPM dan bagaimana jika barang lebih banyak?",
    "aliases": [
      "maksimal item kpm",
      "batas baris kpm",
      "lebih dari 15 barang kpm"
    ],
    "short_answer": "Satu formulir KPM di menu Buat KPM Baru dibatasi maksimal 15 baris material agar hasil cetaknya pas dan rapi dalam 1 lembar dokumen fisik beserta tanda tangan dan 3 QR Code. Jika material melebihi 15 jenis, buatlah dokumen KPM kedua dan gunakan mode berangkat gabungan (batch) di Portal Driver.",
    "steps": [
      "Isi maksimal 15 baris material pada dokumen KPM pertama lalu klik Terbitkan Surat Penugasan KPM.",
      "Buat dokumen KPM kedua untuk sisa barang.",
      "Driver mencentang kedua nomor KPM tersebut sekaligus di Portal Driver."
    ],
    "ui_labels": [
      "Buat KPM Baru",
      "+ Tambah Baris",
      "Terbitkan Surat Penugasan KPM"
    ]
  },
  {
    "id": "qa-32",
    "system": "KPM / Line Feeding",
    "category": "Admin KPM",
    "question": "Apakah Admin bisa mengedit daftar barang KPM yang sudah dibuat?",
    "aliases": [
      "edit barang kpm",
      "ubah material kpm",
      "salah input item kpm"
    ],
    "short_answer": "Ya, daftar material pada KPM terbaru masih dapat diedit lewat tombol edit material di menu Monitoring KPM selama barang belum disetujui berangkat (sebelum status menjadi Jalan). Setelah status Jalan, Tiba, atau Selesai, item dikunci demi integritas catatan.",
    "steps": [
      "Buka menu Monitoring KPM.",
      "Cari KPM yang masih berstatus Baru Dibuat atau Belum Berangkat.",
      "Klik ikon edit material pada kartu KPM tersebut lalu simpan perubahannya."
    ],
    "ui_labels": [
      "Monitoring KPM"
    ]
  },
  {
    "id": "qa-33",
    "system": "KPM / Line Feeding",
    "category": "Cetak KPM Kosong",
    "question": "Bagaimana cara mencetak formulir KPM kosong untuk diisi tulis tangan saat darurat?",
    "aliases": [
      "kpm kosong",
      "blank sheet kpm",
      "cetak kpm manual"
    ],
    "short_answer": "Buka Google Sheets KPM lalu klik menu ⚡ Menu KPM → 📄 Cetak Lembar KPM Kosong (Blank Sheet). Sistem menyiapkan template kertas KPM kosong siap cetak.",
    "steps": [
      "Buka Google Sheets KPM di browser PC.",
      "Klik menu ⚡ Menu KPM → 📄 Cetak Lembar KPM Kosong (Blank Sheet).",
      "Cetak hasilnya sebagai cadangan formulir lapangan."
    ],
    "ui_labels": [
      "⚡ Menu KPM",
      "📄 Cetak Lembar KPM Kosong (Blank Sheet)"
    ]
  },
  {
    "id": "qa-34",
    "system": "KPM / Line Feeding",
    "category": "Peran & Hak Akses KPM",
    "question": "Apa beda hak akses Super Admin, Admin Logistik, dan Driver di sistem KPM?",
    "aliases": [
      "peran kpm",
      "bedanya super admin dan admin kpm",
      "role kpm"
    ],
    "short_answer": "Di sistem KPM: (1) Driver hanya melihat Portal Driver untuk tugas jalan, navigasi, foto muatan, dan QR tiba. (2) Admin Logistik dapat membuat KPM, memantau Monitoring KPM, melihat Live Radar Armada, dan mengarsipkan status Tiba → Selesai (tanpa bisa memaksa status). (3) Super Admin punya seluruh akses Admin ditambah menu Kelola Pengguna dan koreksi status darurat.",
    "steps": [
      "Driver login → otomatis masuk ke Portal Driver.",
      "Admin Logistik login → masuk ke Admin Hub (Buat KPM Baru, Monitoring KPM, Live Radar Armada).",
      "Super Admin login → juga dapat membuka Kelola Pengguna dan tombol Beralih ke Mode Driver."
    ],
    "ui_labels": [
      "Portal Driver",
      "Monitoring KPM",
      "Kelola Pengguna",
      "Beralih ke Mode Driver"
    ]
  },
  {
    "id": "qa-35",
    "system": "KPM / Line Feeding",
    "category": "Navigasi KPM",
    "question": "Bagaimana cara Driver membuka petunjuk arah Google Maps menuju workshop tujuan?",
    "aliases": [
      "google maps kpm",
      "arah jalan driver",
      "navigasi workshop kpm"
    ],
    "short_answer": "Di Portal Driver, pilih tugas pengiriman KPM lalu ketuk tombol navigasi menuju workshop tujuan. Browser HP langsung membuka aplikasi Google Maps dengan titik koordinat workshop tujuan (Candi Sewu, Tiron, Sukosari, atau Remul).",
    "steps": [
      "Buka Portal Driver di HP dan pilih kartu KPM aktif.",
      "Tekan tombol navigasi Google Maps.",
      "Aplikasi Google Maps otomatis menyiapkan rute berkendara ke lokasi workshop tujuan."
    ],
    "ui_labels": [
      "Portal Driver"
    ]
  },
  {
    "id": "qa-36",
    "system": "KPM / Line Feeding",
    "category": "Penerima Workshop KPM",
    "question": "Bagaimana jika nama penerima di workshop belum muncul di dropdown halaman Konfirmasi Penerima?",
    "aliases": [
      "nama penerima tidak ada",
      "penerima baru kpm",
      "dropdown penerima"
    ],
    "short_answer": "Di halaman Konfirmasi Penerima (Tanda Terima), penerima dapat memilih opsi ketik nama manual apabila namanya belum terdaftar di sheet Penerima, lalu mengambil foto serah terima dan mengirim konfirmasi.",
    "steps": [
      "Scan QR HP Driver atau QR 3 (kanan) kertas KPM.",
      "Pada daftar Pilih Penerima, pilih opsi input manual jika nama Anda belum ada di daftar.",
      "Ketik nama lengkap Anda dengan huruf jelas, foto barang yang diterima, dan tekan konfirmasi."
    ],
    "ui_labels": [
      "Konfirmasi Penerima",
      "Tanda Terima (Workshop)"
    ]
  },
  {
    "id": "qa-37",
    "system": "KPM / Line Feeding",
    "category": "Pencarian Sheet KPM",
    "question": "Bagaimana cara mencari nomor KPM lama dengan cepat di Google Sheets KPM?",
    "aliases": [
      "cari kpm di sheet",
      "search bar kpm",
      "baris terakhir kpm"
    ],
    "short_answer": "Klik menu ⚡ Menu KPM → 🔎 Pencarian Cepat (Search Bar) untuk mencari nomor KPM atau material. Untuk langsung melompat ke catatan paling baru di bawah sheet, klik menu ⬇️ Baris Terakhir → ⬇️ Loncat ke Baris Terakhir (Berisi Data).",
    "steps": [
      "Buka Google Sheets KPM.",
      "Klik ⚡ Menu KPM → 🔎 Pencarian Cepat (Search Bar) untuk pencarian teks.",
      "Atau klik ⬇️ Baris Terakhir untuk langsung melompat ke baris input paling bawah."
    ],
    "ui_labels": [
      "⚡ Menu KPM",
      "🔎 Pencarian Cepat (Search Bar)",
      "⬇️ Baris Terakhir"
    ]
  },
  {
    "id": "qa-38",
    "system": "KPM / Line Feeding",
    "category": "Peralatan Admin KPM",
    "question": "Apakah Admin Web KPM memiliki pintasan keyboard cepat untuk mencari menu atau KPM?",
    "aliases": [
      "ctrl k kpm",
      "cari menu kpm",
      "command palette kpm"
    ],
    "short_answer": "Ya, di bagian atas Admin Web Portal KPM tersedia kotak pencarian \"Cari KPM / Menu...\" yang juga bisa dibuka seketika dengan menekan Ctrl+K (atau Cmd+K di Mac).",
    "steps": [
      "Tekan Ctrl+K di keyboard saat membuka Admin Hub KPM (atau klik kotak Cari KPM / Menu... di kanan atas).",
      "Ketik nama halaman (mis. Live Radar, Monitoring) atau nomor KPM untuk langsung melompat."
    ],
    "ui_labels": [
      "Cari KPM / Menu..."
    ]
  },
  {
    "id": "qa-39",
    "system": "STTPP",
    "category": "Cetak STTPP",
    "question": "Berapa banyak foto dan baris barang yang bisa dicetak dalam 1 halaman STTPP?",
    "aliases": [
      "jumlah foto cetak sttpp",
      "kapasitas baris sttpp",
      "ukuran kertas sttpp"
    ],
    "short_answer": "Satu lembar cetakan STTPP berukuran A4 Landscape memuat hingga 15 baris barang (baris sisa diisi garis tabel kosong secara otomatis) dan menampilkan kolom KETERANGAN yang digabung berisi catatan beserta hingga 10 foto dokumentasi.",
    "steps": [
      "Pastikan kertas printer atau setelan Save to PDF dipilih A4 Landscape.",
      "Jika lebih dari 15 item, sistem otomatis membagi sisanya ke halaman berikutnya dengan header dan area tanda tangan lengkap."
    ],
    "ui_labels": [
      "🖨️ Cetak Dokumen STTPP",
      "PRINT DOKUMEN"
    ]
  },
  {
    "id": "qa-40",
    "system": "STTPP",
    "category": "Blank Sheet STTPP",
    "question": "Apakah STTPP bisa mencetak lembar formulir kosong tanpa isi data terlebih dahulu?",
    "aliases": [
      "cetak sttpp kosong",
      "blank sheet sttpp",
      "form kosong sttp"
    ],
    "short_answer": "Ya, klik menu ⚡ Menu STTPP → 📄 Cetak Lembar STTPP Kosong (Blank Sheet) di Google Sheets STTPP untuk mencetak formulir A4 Landscape kosong berisi 15 baris tabel dan kolom tanda tangan.",
    "steps": [
      "Buka Google Sheets STTPP.",
      "Klik ⚡ Menu STTPP → 📄 Cetak Lembar STTPP Kosong (Blank Sheet)."
    ],
    "ui_labels": [
      "⚡ Menu STTPP",
      "📄 Cetak Lembar STTPP Kosong (Blank Sheet)"
    ]
  },
  {
    "id": "qa-41",
    "system": "STTPP",
    "category": "Upload Foto STTPP",
    "question": "Bagaimana cara mengunggah foto STTPP langsung dari komputer tanpa memakai QR HP?",
    "aliases": [
      "upload foto sttpp pc",
      "tambah foto sheet sttpp",
      "ctrl v sttpp"
    ],
    "short_answer": "Dari komputer ada dua cara: (1) Klik ⚡ Menu STTPP → 🖼️ Upload / Tambah Foto Dokumentasi (di Sheet), atau (2) Buka 🖨️ Cetak Dokumen STTPP lalu tekan Ctrl+V (tempel gambar) atau drag-and-drop foto langsung ke area Keterangan, kemudian klik 💾 Simpan Foto Baru ke Drive.",
    "steps": [
      "Salin gambar atau pilih file foto di komputer.",
      "Buka 🖨️ Cetak Dokumen STTPP untuk baris terkait, lalu tempel (Ctrl+V) atau klik + Tambah Foto.",
      "Klik tombol hijau Simpan Foto ke Drive agar tersimpan permanen ke Google Drive dan kolom U."
    ],
    "ui_labels": [
      "🖼️ Upload / Tambah Foto Dokumentasi (di Sheet)",
      "Simpan Foto ke Drive"
    ]
  },
  {
    "id": "qa-42",
    "system": "STTPP",
    "category": "Keamanan QR STTPP",
    "question": "Bagaimana jika link/QR Kamera HP Pekerja STTPP tersebar ke orang luar dan perlu diganti?",
    "aliases": [
      "ganti link kamera sttpp",
      "reset link kamera sttpp",
      "kunci qr sttpp"
    ],
    "short_answer": "Admin atau pemilik sheet STTPP cukup mengklik ⚡ Menu STTPP → 🔁 Reset Link Kamera. Kunci rahasia (?k=) langsung diganti dengan token baru sehingga QR lama otomatis tidak berlaku lagi dan menampilkan \"Link Kamera Tidak Valid\".",
    "steps": [
      "Buka Google Sheets STTPP.",
      "Klik ⚡ Menu STTPP → 🔁 Reset Link Kamera.",
      "Buka 📱 Link / QR Kamera HP Pekerja lagi untuk mendapatkan QR baru."
    ],
    "ui_labels": [
      "⚡ Menu STTPP",
      "🔁 Reset Link Kamera",
      "📱 Link / QR Kamera HP Pekerja"
    ]
  },
  {
    "id": "qa-43",
    "system": "STTPP",
    "category": "Komat Lookup STTPP",
    "question": "Bagaimana urutan sumber pencarian otomatis saat mengetik Kode Material di STTPP?",
    "aliases": [
      "lookup komat sttpp",
      "deskripsi barang otomatis sttpp",
      "database log kedatangan"
    ],
    "short_answer": "Saat Anda mengetik Kode Material di kolom N pada sheet STTPP, sistem mencari deskripsi barang dan satuannya berurutan dari: (1) tab DataBase (katalog master), lalu (2) tab Log Kedatangan, lalu (3) riwayat baris STTPP sebelumnya.",
    "steps": [
      "Ketik Kode Material (Komat) pada kolom N di baris STTPP.",
      "Tunggu 1–2 detik: kolom O (DESKRIPSI BARANG) dan kolom S (SATUAN) akan terisi otomatis bila kodenya terdaftar."
    ],
    "ui_labels": [
      "🔄 Setup / Sinkronisasi IMPORTRANGE DataBase Material",
      "📥 Setup / Sinkronisasi IMPORTRANGE Log Kedatangan"
    ]
  },
  {
    "id": "qa-44",
    "system": "STTPP",
    "category": "Multiline STTPP",
    "question": "Kapan memakai \"Pecah Baris STTPP Aktif\" dan \"Gabungkan ke Multiline (Fix Format)\" di STTPP?",
    "aliases": [
      "pecah baris sttpp",
      "gabung multiline sttpp",
      "fix format sttpp"
    ],
    "short_answer": "Gunakan 🔓 Pecah Baris STTPP Aktif (Edit per Item) jika beberapa barang menumpuk dalam satu sel (Alt+Enter) dan Anda ingin mengedit tiap barang di baris terpisah. Setelah rapi, 📐 Gabungkan ke Multiline & Perbaiki Format Sheet (Fix Format) merapikan tampilan kembali. Layar cetak STTPP dapat mencetak keduanya dengan hasil sama persis.",
    "steps": [
      "Klik baris STTPP yang selnya berisi banyak baris (Alt+Enter).",
      "Pilih ⚡ Menu STTPP → 🛠️ Pemeliharaan & Format → 🔓 Pecah Baris STTPP Aktif (Edit per Item).",
      "Untuk merapikan format seluruh sheet, pilih Fix Format di menu yang sama."
    ],
    "ui_labels": [
      "🔓 Pecah Baris STTPP Aktif (Edit per Item)",
      "📐 Gabungkan ke Multiline & Perbaiki Format Sheet (Fix Format)"
    ]
  },
  {
    "id": "qa-45",
    "system": "STTPP",
    "category": "Edit Cetakan STTPP",
    "question": "Bagaimana cara mengisi No. SJN dan No. Kontrak pada dokumen cetak STTPP?",
    "aliases": [
      "no sjn sttpp",
      "no kontrak sttpp",
      "edit cetakan sttpp"
    ],
    "short_answer": "Di bagian atas jendela pratinjau 🖨️ Cetak Dokumen STTPP, tersedia kotak input Tanggal, No. SJN, dan No. Kontrak yang bisa langsung diketik sebelum Anda menekan tombol biru PRINT DOKUMEN.",
    "steps": [
      "Buka ⚡ Menu STTPP → 🖨️ Cetak Dokumen STTPP.",
      "Isi kotak No. SJN dan No. Kontrak di bilah alat paling atas preview.",
      "Teks pada lembar STTPP di bawahnya langsung berubah mengikuti ketikan Anda, lalu klik PRINT DOKUMEN."
    ],
    "ui_labels": [
      "🖨️ Cetak Dokumen STTPP",
      "PRINT DOKUMEN"
    ]
  },
  {
    "id": "qa-46",
    "system": "Stock Opname",
    "category": "Sheet OpName",
    "question": "Apa beda tab Main-Interface dan Log-Interface di Google Sheets OpName?",
    "aliases": [
      "main-interface",
      "log-interface",
      "riwayat log opname"
    ],
    "short_answer": "Tab Main-Interface menyimpan kondisi stok terkini (posisi rak, stok saat ini, status Tersedia/Menipis/Kosong, dan ID 5-digit) untuk setiap barang. Tab Log-Interface adalah catatan sejarah (append-only) yang merekam setiap perubahan (+masuk, -keluar, koreksi), tanggal, dan nama operator.",
    "steps": [
      "Untuk cek sisa stok sekarang → lihat Main-Interface atau menu Stock Opname di PWA.",
      "Untuk audit siapa yang mengubah stok kemarin → lihat Log-Interface atau menu Riwayat Log di PWA / ⚡ Opname → 📋 Data Item → 📜 Lihat Log."
    ],
    "ui_labels": [
      "Stock Opname",
      "Riwayat Log",
      "📜 Lihat Log"
    ]
  },
  {
    "id": "qa-47",
    "system": "Stock Opname",
    "category": "Bot Stock Opname",
    "question": "Bagaimana cara mendaftarkan barang gudang baru lewat Bot WhatsApp atau Telegram?",
    "aliases": [
      "tambah barang baru opname",
      "!tambah",
      "/tambah",
      "+ item baru opname"
    ],
    "short_answer": "Untuk mendaftarkan barang yang belum ada di daftar Stock Opname: ketik !tambah di WhatsApp (atau /tambah di Telegram) lalu ikuti panduan langkah nama barang, lokasi rak, stok awal, satuan, dan foto; atau klik tombol + Item Baru di menu Stock Opname PWA.",
    "steps": [
      "Via Bot: kirim !tambah (WA) atau /tambah (Telegram) dan jawab pertanyaan bot berurutan.",
      "Via PWA: buka Stock Opname → klik + Item Baru → isi detail lalu simpan.",
      "Via Sheet: klik ⚡ Opname → 📋 Data Item → ➕ Tambah Item Baru."
    ],
    "ui_labels": [
      "!tambah",
      "/tambah",
      "+ Item Baru",
      "➕ Tambah Item Baru"
    ]
  },
  {
    "id": "qa-48",
    "system": "Stock Opname",
    "category": "Bot Stock Opname",
    "question": "Bagaimana cara mencari barang di Bot Stock Opname jika lupa ID 5-digit-nya?",
    "aliases": [
      "cari nama barang bot",
      "!cari",
      "/cari",
      "lupa id opname"
    ],
    "short_answer": "Ketik !cari <nama barang atau rak> di WhatsApp (atau /cari <kata> di Telegram), misalnya !cari MCB atau !cari Rak A1. Anda juga bisa langsung mengetik kata kunci barang di chat saat bot dalam posisi diam (IDLE).",
    "steps": [
      "Kirim !cari MCB (WA) atau /cari MCB (Telegram).",
      "Bot menampilkan daftar bernomor lengkap dengan ID 5-digit, rak, dan stok terakhir.",
      "Balas dengan angka urut hasil pencarian bila ingin langsung melanjutkan mutasi."
    ],
    "ui_labels": [
      "!cari",
      "/cari"
    ]
  },
  {
    "id": "qa-49",
    "system": "Stock Opname",
    "category": "Ekspor Data Opname",
    "question": "Bagaimana cara mengunduh daftar stok Stock Opname ke file Excel / CSV?",
    "aliases": [
      "download csv opname",
      "ekspor excel opname",
      "export csv stok"
    ],
    "short_answer": "Di Aplikasi Web PWA, buka menu Stock Opname (filter pencarian dulu bila perlu), lalu klik tombol Ekspor CSV di pojok kanan atas untuk mengunduh laporan stok dalam format CSV yang aman dibuka di Excel.",
    "steps": [
      "Buka menu Stock Opname di PWA.",
      "Ketik filter pencarian di kotak FIND bila hanya ingin mengunduh barang tertentu.",
      "Klik tombol Ekspor CSV."
    ],
    "ui_labels": [
      "Stock Opname",
      "Ekspor CSV"
    ]
  },
  {
    "id": "qa-50",
    "system": "Stock Opname",
    "category": "Edit Manual Sheet OpName",
    "question": "Bolehkah Admin mengedit angka stok langsung di sel Google Sheets Main-Interface?",
    "aliases": [
      "edit manual opname",
      "input manual aktif nonaktif",
      "onedit opname"
    ],
    "short_answer": "Bisa jika fitur input manual sedang aktif. Admin dapat menyalakan atau mematikan fitur tersebut lewat ⚡ Opname → ⚙️ Sistem → ⌨️ Input Manual: Aktif/Nonaktif. Setelah edit manual selesai, klik ✅ Rapikan Baris Manual agar penomoran ID dan urutan rapi kembali.",
    "steps": [
      "Cek status via ⚡ Opname → ⚙️ Sistem → ⌨️ Input Manual: Aktif/Nonaktif.",
      "Jika lebih aman dan anti-salah baris, gunakan dialog ⚡ Opname → 🔎 Cari / Opname Item atau Web PWA Stock Opname."
    ],
    "ui_labels": [
      "⌨️ Input Manual: Aktif/Nonaktif",
      "✅ Rapikan Baris Manual",
      "🔎 Cari / Opname Item"
    ]
  },
  {
    "id": "qa-51",
    "system": "Stock Opname",
    "category": "Reset Counter Id",
    "question": "Kapan menu \"Reset Counter Id (00000)\" di Stock Opname boleh digunakan?",
    "aliases": [
      "reset counter id",
      "reset id opname",
      "mulai id dari 00000"
    ],
    "short_answer": "Menu ⚡ Opname → 📋 Data Item → 🔄 Reset Counter Id (00000) HANYA dipakai saat sheet Main-Interface dan Log-Interface benar-benar kosong (mulai periode gudang baru dari baris 6 kosong) agar nomor ID 5-digit mulai lagi dari 00000.",
    "steps": [
      "Pastikan tidak ada data produksi di baris 6 ke bawah pada Main-Interface maupun Log-Interface.",
      "Klik ⚡ Opname → 📋 Data Item → 🔄 Reset Counter Id (00000)."
    ],
    "ui_labels": [
      "🔄 Reset Counter Id (00000)"
    ]
  },
  {
    "id": "qa-52",
    "system": "WPL (Work Progress Log)",
    "category": "Hitung Progres Volume WPL",
    "question": "Apakah teknisi harus menghitung persentase (%) sendiri saat melapor di WPL jika ada target jumlah?",
    "aliases": [
      "hitung persen wpl",
      "volume target wpl",
      "target pekerjaan wpl"
    ],
    "short_answer": "Tidak perlu menghitung manual. Jika titik lokasi pada Master Data WPL memiliki Target (contoh: target 10 titik atau 20 meter), di formulir WPL Progress PWA dan di Bot WA/Telegram teknisi cukup mengisi volume yang sudah dikerjakan — sistem otomatis menghitung persentase (%) progresnya.",
    "steps": [
      "Pilih Gedung, Sub Pekerjaan, dan Titik Lokasi di form WPL Progress PWA (atau wizard !lapor Bot).",
      "Jika muncul target satuan (mis. 4 panel), isi volume selesai (mis. 3) atau isi langsung persen (75).",
      "Sistem menyimpan angka persen yang konsisten ke sheet Laporan."
    ],
    "ui_labels": [
      "WPL Progress",
      "+ Lapor Pekerjaan Baru",
      "!lapor"
    ]
  },
  {
    "id": "qa-53",
    "system": "WPL (Work Progress Log)",
    "category": "Master Data WPL",
    "question": "Bagaimana cara memperbarui daftar Gedung dan Titik Kerja pada WPL?",
    "aliases": [
      "update master wpl",
      "tambah gedung wpl",
      "sync master wpl"
    ],
    "short_answer": "Admin memperbarui file Google Sheet Master sumber, lalu membuka Google Sheets WaBot dan klik ⚡ WPL → 📚 Master Data → 🔄 Sync Master Sekarang (atau menghubungkannya lewat 🔗 Hubungkan & Sync Master (Link), atau langsung dari Panel Admin di Web PWA).",
    "steps": [
      "Pastikan file Master titik kerja sudah terisi lengkap.",
      "Di Google Sheets WaBot klik ⚡ WPL → 📚 Master Data → 🔄 Sync Master Sekarang.",
      "Klik Muat Ulang di WPL Progress PWA untuk melihat titik kerja terbaru."
    ],
    "ui_labels": [
      "⚡ WPL",
      "🔄 Sync Master Sekarang",
      "🔗 Hubungkan & Sync Master (Link)"
    ]
  },
  {
    "id": "qa-54",
    "system": "WPL (Work Progress Log)",
    "category": "Kiosk Mode WPL",
    "question": "Bagaimana jika 1 tablet atau akun dipakai bersama oleh beberapa teknisi di bengkel untuk melapor WPL?",
    "aliases": [
      "kiosk wpl",
      "akun bersama teknisi",
      "ganti nama pelapor wpl"
    ],
    "short_answer": "Untuk akun bertipe Kiosk/Shared di WPL PWA, di formulir + Lapor Pekerjaan Baru tersedia pilihan/input nama operator yang mengerjakan sehingga nama teknisi tetap tercatat akurat meskipun memakai satu perangkat bersama.",
    "steps": [
      "Admin menandai akun perangkat bengkel sebagai Shared Kiosk di Panel Admin.",
      "Setiap teknisi memilih atau mengetik namanya saat mengisi laporan di WPL Progress."
    ],
    "ui_labels": [
      "WPL Progress",
      "+ Lapor Pekerjaan Baru",
      "Panel Admin"
    ]
  },
  {
    "id": "qa-55",
    "system": "Bot WA & Telegram + FAQ",
    "category": "Telegram Mini App",
    "question": "Apa itu fitur /app (Telegram Mini App) dan bagaimana cara kerjanya?",
    "aliases": [
      "mini app telegram",
      "/app telegram",
      "buka web dari telegram"
    ],
    "short_answer": "Perintah /app di Telegram (jika Admin sudah mengisi Mini App URL HTTPS di Panel Admin) membuka tampilan Web PWA Stock Opname & WPL langsung di dalam jendela aplikasi Telegram tanpa perlu login ulang pakai username dan password karena otomatis terverifikasi akun Telegram yang sudah disetujui.",
    "steps": [
      "Kirim /app (atau ketuk tombol Buka App) di chat Bot Telegram yang sudah aktif.",
      "Aplikasi PWA langsung terbuka di dalam Telegram dengan status sudah masuk sesuai hak akses operator Anda."
    ],
    "ui_labels": [
      "/app",
      "Panel Admin — Telegram Bot",
      "Mini App URL HTTPS"
    ]
  },
  {
    "id": "qa-56",
    "system": "Bot WA & Telegram + FAQ",
    "category": "Admin Control Center Telegram",
    "question": "Apakah Admin bisa menyetujui teknisi baru langsung lewat chat Telegram tanpa membuka komputer?",
    "aliases": [
      "/admin telegram",
      "approve via chat telegram",
      "admin bot telegram"
    ],
    "short_answer": "Ya. Pengguna dengan role Admin yang memakai Telegram dapat mengirim perintah /admin di chat Bot Telegram untuk melihat ringkasan status serta menyetujui pengguna baru yang baru saja mengirim /start.",
    "steps": [
      "Pastikan akun Telegram Anda berstatus role Admin.",
      "Kirim /admin di chat Bot Telegram dan ikuti tombol aksi inline yang tampil."
    ],
    "ui_labels": [
      "/admin"
    ]
  },
  {
    "id": "qa-57",
    "system": "Bot WA & Telegram + FAQ",
    "category": "Update FAQ Pengadaan PWA",
    "question": "Bagaimana cara Admin memperbarui daftar FAQ SOP atau data pengadaan PR/PO di PWA?",
    "aliases": [
      "update faq admin",
      "import csv pengadaan",
      "tambah sop baru"
    ],
    "short_answer": "Di Web PWA buka Panel Admin (/admin): Admin dapat menambah/menghapus item Panduan SOP Operasional secara langsung, serta mengunggah file CSV jadwal pengadaan terbaru di bagian Impor Pengadaan CSV agar langsung bisa dicari lewat !faq di Bot maupun /faq di PWA.",
    "steps": [
      "Masuk ke Panel Admin (/admin) di Web PWA.",
      "Scroll ke bagian manajemen FAQ SOP atau Impor Pengadaan CSV.",
      "Tambahkan panduan SOP baru atau unggah file CSV pengadaan lalu simpan."
    ],
    "ui_labels": [
      "Panel Admin",
      "FAQ"
    ]
  },
  {
    "id": "qa-58",
    "system": "Google Sheets (Semua Sistem)",
    "category": "Fungsi Darurat / Pengujian",
    "question": "Bolehkah staf operasional mengklik menu \"Buat Data Dummy\", \"Jalankan Tes\", atau \"Clean\" di Google Sheets?",
    "aliases": [
      "menu danger spreadsheet",
      "data dummy sheet",
      "jalankantes"
    ],
    "short_answer": "TIDAK BOLEH untuk operasional harian. Menu bertanda 🔴 DANGER (Buat Data Dummy, Hapus Data Dummy, Jalankan Tes) hanya khusus Admin/IT saat pengujian awal. Menjalankannya di data aktif dapat mencampur data uji ke laporan nyata.",
    "steps": [
      "Gunakan hanya menu operasional harian sesuai peran Anda.",
      "Jika tidak sengaja menekan menu uji dan muncul data [DUMMY-...], segera lapor ke Admin untuk dibersihkan dengan aman."
    ],
    "ui_labels": [
      "🔴 DANGER"
    ]
  },
  {
    "id": "qa-59",
    "system": "Umum / Semua Sistem",
    "category": "Single Source of Truth",
    "question": "Jika Bot WhatsApp atau Web Portal sedang dimatikan/diperbaiki, apakah data di Google Sheets aman?",
    "aliases": [
      "data aman tidak",
      "server mati data hilang",
      "single source of truth"
    ],
    "short_answer": "Ya, data Anda aman 100%. Seluruh sistem menjadikan Google Sheets (KPM, STTPP, OpName, WaBot) sebagai pusat data utama (single source of truth). Web Portal, Bot WA/Telegram, dan PWA hanyalah pintu input tambahan — saat server atau bot mati, staf tetap dapat melihat dan bekerja melalui Google Sheets.",
    "steps": [
      "Semua transaksi yang sudah sukses masuk langsung tersimpan di Google Sheets dan Google Drive Anda.",
      "Transaksi PWA yang tertunda karena sinyal disimpan lokal di menu Antrean Offline (Outbox) sampai berhasil masuk ke Google Sheets."
    ],
    "ui_labels": [
      "Antrean Offline (IndexedDB Outbox)"
    ]
  },
  {
    "id": "qa-60",
    "system": "Panduan AI / Dokumentasi Hub",
    "category": "Menggunakan Paket AI",
    "question": "Bagaimana cara memakai Paket Pengetahuan AI (llms-full.txt / ai-kb.json) di NotebookLM, ChatGPT, atau Ollama?",
    "aliases": [
      "pakai llms-full.txt",
      "notebooklm panduan",
      "upload dokumen ai",
      "ai kecil"
    ],
    "short_answer": "Buka tab Paket AI & Bot FAQ di Website Dokumentasi ini lalu unduh berkas llms-full.txt (untuk NotebookLM, ChatGPT, Gemini, atau Ollama) atau ai-kb.json (untuk integrasi RAG/bot). Unggah berkas tersebut sebagai sumber pengetahuan (Source/Knowledge) agar AI dapat menjawab setiap pertanyaan cara pakai dan solusi kendala harian dengan tepat tanpa mengarang.",
    "steps": [
      "Buka tab Paket AI & Bot FAQ di website panduan ini.",
      "Klik Unduh llms-full.txt (format teks paling mudah dipahami AI kecil maupun NotebookLM).",
      "Unggah berkas tersebut ke AI pilihan Anda, lalu ajukan pertanyaan operasional dalam bahasa sehari-hari."
    ],
    "ui_labels": [
      "Paket AI & Bot FAQ",
      "Unduh llms-full.txt"
    ]
  }
];
