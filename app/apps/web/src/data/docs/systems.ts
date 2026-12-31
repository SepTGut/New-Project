export interface SystemOverview {
  id: 'kpm' | 'sttpp' | 'opname' | 'wpl';
  name: string;
  shortName: string;
  badge: string;
  color: string;
  tagline: string;
  whatIsIt: string;
  difference: string;
  whereToOpen: string[];
  roles: string[];
  quickFlow: string[];
}

export interface RoleQuickStart {
  id: string;
  role: string;
  systemId: string;
  summary: string;
  guideId: string;
}

export interface WorkflowScreenshot {
  src: string;
  caption: string;
  device: 'desktop' | 'mobile';
}

export interface WorkflowStep {
  title: string;
  description: string;
  exactButtons?: string[];
  tip?: string;
  screenshot?: WorkflowScreenshot;
}

export interface WorkflowGuide {
  id: string;
  systemId: string;
  systemIdName?: string;
  role: string;
  title: string;
  audience: string;
  estimatedTime: string;
  steps: WorkflowStep[];
}

export const SYSTEM_OVERVIEWS: SystemOverview[] = [
  {
    "id": "kpm",
    "name": "KPM — Pengiriman Material Antar Workshop",
    "shortName": "KPM / Line Feeding",
    "badge": "Logistik & Pengiriman",
    "color": "blue",
    "tagline": "Mencatat, melacak GPS, memverifikasi gerbang, dan menyerahkan material antar workshop.",
    "whatIsIt": "KPM (Kartu Pengiriman Material / Line Feeding) adalah buku jalan digital untuk mengirim barang antar workshop (Candi Sewu, Tiron, Sukosari, dan Remul). Satu lembar KPM kertas memiliki 3 QR Code agar security gerbang dan penerima cukup scan pakai kamera HP tanpa instal aplikasi.",
    "difference": "Fokus pada PERJALANAN barang dari workshop asal ke workshop tujuan (status Baru Dibuat → Belum Berangkat → Jalan → Tiba → Selesai). Berbeda dengan STTPP yang untuk penyerahan produk ke konsumen/user.",
    "whereToOpen": [
      "Admin Kantor: Google Sheets KPM (menu ⚡ Menu KPM) atau Web Portal (menu Buat KPM Baru & Monitoring KPM)",
      "Driver: Buka Web Portal di HP lalu pilih Portal Driver",
      "Security & Penerima: Scan QR Code di kertas KPM atau HP Driver (tanpa perlu login)"
    ],
    "roles": [
      "Admin Logistik",
      "Driver Armada",
      "Security Gate Out",
      "Penerima Workshop"
    ],
    "quickFlow": [
      "Admin membuat KPM di web atau spreadsheet, lalu mencetak lembar KPM dengan 3 QR Code.",
      "Driver memilih tugas, mengambil foto muatan, lalu mengajukan keberangkatan.",
      "Security pos gerbang scan QR tengah (QR 2) lalu menekan tombol Setujui Keberangkatan.",
      "Driver berjalan menuju lokasi tujuan sambil GPS terekam otomatis di Live Radar Armada.",
      "Di tujuan, Penerima scan QR dari HP Driver atau QR kanan (QR 3), pilih nama, foto serah terima, dan kirim -> status berubah menjadi Tiba.",
      "Admin di kantor memeriksa bukti lalu menekan Selesai untuk arsip."
    ]
  },
  {
    "id": "sttpp",
    "name": "STTPP — Surat Tanda Terima Penyerahan Produk",
    "shortName": "STTPP",
    "badge": "Dokumen & Foto Penyerahan",
    "color": "emerald",
    "tagline": "Penomoran otomatis, lookup material, cetak lanskap A4 resmi, dan upload foto lewat QR HP.",
    "whatIsIt": "STTPP adalah sistem di dalam Google Sheets untuk membuat dokumen resmi Surat Tanda Terima Penyerahan Produk. Sistem otomatis memberi nomor urut tahunan dan bulanan (reset tiap bulan baru), mengisi deskripsi barang dari kode komat, dan mencetak formulir A4 Landscape siap tanda tangan.",
    "difference": "Fokus pada DOKUMEN RESMI PENYERAHAN PRODUK dan berita acara cetak 15 baris dengan foto barang menempel di kolom Keterangan. Berbeda dengan KPM yang melacak perjalanan truk antar workshop.",
    "whereToOpen": [
      "Staf Kantor/Gudang: Langsung di Google Sheets STTPP lewat menu ⚡ Menu STTPP",
      "Pekerja Foto Lapangan: Scan QR dari menu 📱 Link / QR Kamera HP Pekerja pakai kamera HP biasa"
    ],
    "roles": [
      "Staf Kantor / Gudang",
      "Pekerja Dokumentasi Lapangan"
    ],
    "quickFlow": [
      "Staf mengisi data item lewat tabel sheet atau dialog 📝 Buat / Input STTPP Baru (Form Dialog).",
      "Saat mengisi ITEM = 1 pada baris baru, No Urut Tahun dan No Urut Bulan naik otomatis.",
      "Mengetik Kode Material di kolom N otomatis mengisi Deskripsi Barang dan Satuan.",
      "Pekerja gudang scan QR kamera HP, cari nomor STTPP, lalu memotret barang -> link foto masuk ke kolom U.",
      "Staf memilih baris STTPP lalu klik ⚡ Menu STTPP → 🖨️ Cetak Dokumen STTPP untuk mencetak A4 Landscape lengkap dengan foto."
    ]
  },
  {
    "id": "opname",
    "name": "Stock Opname — Penghitungan Stok Gudang",
    "shortName": "Stock Opname",
    "badge": "Stok & Kartu Rak A4",
    "color": "amber",
    "tagline": "Cek jumlah stok fisik gudang lewat Google Sheets, Aplikasi Web PWA, atau Bot WhatsApp/Telegram.",
    "whatIsIt": "Stock Opname menjawab pertanyaan: \"Barang ini sekarang sisa berapa dan ada di rak mana?\". Setiap barang punya ID unik 5 digit (contoh 10001) supaya tidak tertukar meski nama barang mirip atau posisi baris di Google Sheets diurutkan ulang.",
    "difference": "Fokus pada JUMLAH STOK BARANG DI GUDANG (masuk +, keluar -, hitung fisik =). Seluruh catatan tetap tersimpan aman di spreadsheet OpName (single source of truth).",
    "whereToOpen": [
      "Admin Gudang: Google Sheets OpName lewat menu ⚡ Opname",
      "Petugas Gudang di Rak: Aplikasi Web PWA (menu Stock Opname / Scan Barcode) atau Bot WA/Telegram (!opname / !cari)"
    ],
    "roles": [
      "Petugas Gudang",
      "Admin Gudang / Sistem"
    ],
    "quickFlow": [
      "Cetak kartu rak T-Card 4 per lembar A4 dari menu Cetak Kartu A4 di PWA atau ⚡ Opname → 📋 Data Item → 🏷️ Cetak Kartu Material (4/A4).",
      "Di gudang, petugas memindai barcode kartu rak pakai kamera HP di PWA atau memfoto barcode ke Bot WhatsApp/Telegram.",
      "Masukkan jumlah perubahan (+N barang masuk, -N barang keluar, atau angka langsung untuk hitung fisik opname).",
      "Jika sinyal gudang lemah, laporan tersimpan dulu di Antrean Offline (IndexedDB Outbox) dan terkirim otomatis saat internet kembali.",
      "Semua perubahan langsung tercatat rapi di sheet Main-Interface dan Log-Interface."
    ]
  },
  {
    "id": "wpl",
    "name": "WPL — Catatan Progres Pekerjaan Lapangan",
    "shortName": "WPL & Bot WA/TG",
    "badge": "Progres Lapangan (%)",
    "color": "indigo",
    "tagline": "Melaporkan progres pekerjaan teknisi (%), kendala, dan foto Before/After lewat Bot atau PWA.",
    "whatIsIt": "WPL (Work Progress Log) menjawab pertanyaan: \"Pekerjaan pemasangan di gedung ini sudah berapa persen dan apa kendalanya?\". Teknisi tidak perlu membuka spreadsheet rumit di HP — cukup kirim pesan terpandu ke Bot WhatsApp/Telegram atau isi formulir PWA.",
    "difference": "Fokus pada PROGRES PERSENTASE PEKERJAAN (0–100%) per gedung dan titik kerja beserta foto Mulai dan Selesai. Data tersimpan resmi ke spreadsheet WaBot.",
    "whereToOpen": [
      "Teknisi Lapangan: Bot WhatsApp (!lapor / !lanjut / !rekap) atau Bot Telegram (/lapor / /lanjut / /rekap) atau Web PWA menu WPL Progress",
      "Admin Kantor: Google Sheets WaBot lewat menu ⚡ WPL, atau Web PWA menu Rekap Gedung & Panel Admin"
    ],
    "roles": [
      "Teknisi Lapangan",
      "Supervisor / Admin"
    ],
    "quickFlow": [
      "Admin menyetujui nomor WhatsApp atau akun Telegram teknisi sekali saja lewat menu Panel Admin (/admin).",
      "Untuk pekerjaan baru, teknisi mengetik !lapor (WA) / /lapor (Telegram) atau membuka WPL Progress → Lapor Progres Baru di PWA.",
      "Pilih Gedung → Sub Pekerjaan → Titik Lokasi → isi persentase atau volume selesai → status → kendala → foto Mulai/Selesai.",
      "Untuk melanjutkan pekerjaan yang masih Open di hari berikutnya, pakai !lanjut dan pilih nomor pekerjaan (WI-xxxx).",
      "Atasan dapat mengecek ringkasan seluruh gedung kapan saja memakai !rekap atau menu Rekap Gedung."
    ]
  }
];

export const ROLE_QUICK_START: RoleQuickStart[] = [
  {
    "id": "kpm-admin",
    "role": "Admin Logistik (KPM)",
    "systemId": "kpm",
    "summary": "Membuat surat KPM, mencetak dokumen 3 QR, memantau perjalanan, & arsip Selesai.",
    "guideId": "kpm-admin-guide"
  },
  {
    "id": "kpm-driver",
    "role": "Driver / Pengirim (KPM)",
    "systemId": "kpm",
    "summary": "Mengambil tugas, foto muatan, melewati gerbang checker, & menunjukkan QR tiba.",
    "guideId": "kpm-driver-guide"
  },
  {
    "id": "kpm-gate-recipient",
    "role": "Security & Penerima (KPM)",
    "systemId": "kpm",
    "summary": "Scan QR gerbang keluar & konfirmasi barang tiba tanpa perlu login akun.",
    "guideId": "kpm-field-verify-guide"
  },
  {
    "id": "sttpp-staff",
    "role": "Staf Kantor / Gudang (STTPP)",
    "systemId": "sttpp",
    "summary": "Input item STTPP di Sheet, cetak A4 Landscape, dan tempel foto dari PC.",
    "guideId": "sttpp-staff-guide"
  },
  {
    "id": "sttpp-worker",
    "role": "Pekerja Foto (STTPP)",
    "systemId": "sttpp",
    "summary": "Scan QR kamera HP dan mengunggah foto barang langsung ke kolom U Sheet.",
    "guideId": "sttpp-mobile-guide"
  },
  {
    "id": "opname-staff",
    "role": "Petugas Gudang (Opname)",
    "systemId": "opname",
    "summary": "Hitung stok fisik di Sheet, PWA Scanner, Cetak Kartu A4, dan Bot !opname.",
    "guideId": "opname-staff-guide"
  },
  {
    "id": "wpl-tech",
    "role": "Teknisi Lapangan (WPL)",
    "systemId": "wpl",
    "summary": "Lapor progres harian via Bot WA/Telegram (!lapor / !lanjut) atau PWA + cek !faq.",
    "guideId": "wpl-tech-guide"
  },
  {
    "id": "system-admin",
    "role": "Admin Bot & Sistem (Opname/WPL)",
    "systemId": "opname",
    "summary": "Pairing QR WhatsApp, menyetujui user Telegram, mengatur hak akses, & impor FAQ.",
    "guideId": "opname-admin-guide"
  }
];

export const WORKFLOW_GUIDES: WorkflowGuide[] = [
  {
    "id": "kpm-admin-guide",
    "systemId": "kpm",
    "role": "Admin Logistik",
    "title": "KPM — Panduan Admin Logistik (Buat, Pantau, Live Radar, & Arsip)",
    "audience": "Admin Logistik / Supervisor Workshop",
    "estimatedTime": "5 menit",
    "steps": [
      {
        "title": "Masuk ke Portal Web KPM",
        "description": "Buka Web Portal KPM di browser HP atau komputer. Masukkan Username (contoh: nama akun dari Admin) dan PIN/Password Anda, lalu tekan tombol Masuk ke Sistem. Jika lupa Username atau PIN, hubungi Admin untuk pengecekan di sheet Users atau mencetak ulang Kartu QR Login.",
        "exactButtons": [
          "Masuk ke Sistem",
          "Ingat saya di perangkat ini"
        ],
        "tip": "Staf yang memiliki Kartu QR Login dapat mengarahkan kamera HP ke QR Code di kartunya untuk masuk otomatis tanpa mengetik password.",
        "screenshot": {
          "src": "/docs/screenshots/kpm/01-login-light.png",
          "caption": "Halaman login terpadu KPM (mendukung mode terang & mode gelap serta QR Login).",
          "device": "desktop"
        }
      },
      {
        "title": "Membuat Dokumen KPM Baru",
        "description": "Pada menu samping kiri pilih Buat KPM Baru. Isi bagian Rute & Penugasan Lapangan (lokasi asal, tujuan, PIC penanggung jawab, dan nama proyek), tambahkan daftar material muatan (maksimal 15 baris per lembar KPM agar muat 1 halaman cetak), lalu klik Terbitkan Surat Penugasan KPM — formulir juga otomatis menyimpan draf jika halaman tertutup sebelum dikirim.",
        "exactButtons": [
          "Buat KPM Baru",
          "Rute & Penugasan Lapangan",
          "Terbitkan Surat Penugasan KPM"
        ],
        "tip": "Setelah KPM tersimpan, buka Google Sheets KPM dan klik ⚡ Menu KPM → 🖨️ Cetak Dokumen KPM untuk mencetak lembar fisik berisi 3 QR Code.",
        "screenshot": {
          "src": "/docs/screenshots/kpm/03-admin-create.png",
          "caption": "Formulir Buat KPM Baru di Web Portal Admin.",
          "device": "desktop"
        }
      },
      {
        "title": "Memantau Status Pengiriman & Mengarsipkan Selesai",
        "description": "Buka menu Monitoring KPM untuk melihat 4 kartu ringkasan (Total KPM Aktif, Dalam Perjalanan, Menunggu Gerbang, dan Tiba & Selesai). Kolom status pengiriman sengaja dikunci (ikon gembok) untuk Admin biasa agar status Jalan atau Tiba benar-benar berasal dari proses nyata Driver, Checker, dan Penerima. Jika ada kesalahan input sebelum berangkat, gunakan tombol edit material selama status belum Jalan. Setelah status menjadi Tiba, Admin cukup menekan tombol arsip Selesai.",
        "exactButtons": [
          "Monitoring KPM",
          "Selesai"
        ],
        "tip": "Gunakan kotak pencarian untuk mencari cepat berdasarkan Nomor KPM, Nama Proyek, PIC, atau Nama Driver.",
        "screenshot": {
          "src": "/docs/screenshots/kpm/04-admin-monitor.png",
          "caption": "Dasbor Monitoring KPM beserta kartu KPI status real-time.",
          "device": "desktop"
        }
      },
      {
        "title": "Melacak Posisi Armada di Live Radar Armada",
        "description": "Buka menu Live Radar Armada untuk melihat peta posisi keempat workshop (Candi Sewu, Tiron, Sukosari, Remul) dan pergerakan truk Driver yang sedang berstatus Jalan lengkap dengan kecepatan (km/jam) dan jejak rute. Klik tombol ubah lapisan jika ingin mengganti tampilan jalan raya menjadi citra satelit.",
        "exactButtons": [
          "Live Radar Armada"
        ],
        "tip": "Jika belum ada armada yang berstatus Jalan, peta akan menampilkan info pos keempat workshop operasional saja.",
        "screenshot": {
          "src": "/docs/screenshots/kpm/05-live-radar.png",
          "caption": "Peta Live Radar Armada menampilkan lokasi workshop dan posisi armada aktif.",
          "device": "desktop"
        }
      }
    ]
  },
  {
    "id": "kpm-driver-guide",
    "systemId": "kpm",
    "role": "Driver Armada",
    "systemIdName": "KPM / Line Feeding",
    "title": "KPM — Panduan Driver (Ambil Tugas, Gerbang, Navigasi, & QR Tiba)",
    "audience": "Driver / Pengirim Barang Antar Workshop",
    "estimatedTime": "4 menit",
    "steps": [
      {
        "title": "Buka Portal Driver & Pastikan Nama Driver Terisi",
        "description": "Login memakai akun Driver (atau scan Kartu QR Driver Anda) sehingga otomatis masuk ke Portal Driver. Pilih atau ketik nama Anda di kolom nama driver. Anda akan melihat daftar KPM yang siap diantar.",
        "exactButtons": [
          "Portal Driver"
        ],
        "tip": "Jika membawa lebih dari 1 KPM sekaligus dalam 1 truk, centang beberapa KPM untuk mengaktifkan mode berangkat gabungan (batch).",
        "screenshot": {
          "src": "/docs/screenshots/kpm/06-driver-mobile.png",
          "caption": "Tampilan HP Portal Driver untuk memilih tugas pengiriman.",
          "device": "mobile"
        }
      },
      {
        "title": "Foto Muatan & Ajukan Keberangkatan di Pos Gerbang",
        "description": "Pilih KPM dengan status Baru Dibuat / Belum Berangkat, ambil foto barang di atas kendaraan, lalu tekan tombol pengajuan berangkat. Tunjukkan kertas KPM kepada Security di pos gerbang agar Security memindai QR 2 (QR tengah) dan menekan setuju. Status di HP Driver akan otomatis berubah menjadi Jalan dan GPS mulai terkirim ke Live Radar.",
        "exactButtons": [
          "Jalan",
          "Berangkat"
        ],
        "tip": "Izinkan akses Kamera dan Lokasi (GPS) saat browser HP meminta izin agar foto dan posisi peta dapat terkirim."
      },
      {
        "title": "Gunakan Navigasi & Minta Penerima Scan QR saat Tiba",
        "description": "Sesampainya di workshop tujuan, buka KPM yang berstatus Jalan lalu tekan tombol tampilan QR Penyerahan. Arahkan Penerima di workshop tujuan untuk memindai QR Code di layar HP Anda (atau QR 3 di kanan kertas KPM). Setelah Penerima menekan konfirmasi terima, layar HP Anda otomatis mendeteksi status Tiba.",
        "exactButtons": [
          "Konfirmasi Penerima",
          "Tiba"
        ],
        "tip": "Jika koneksi seluler terputus sementara, jangan tutup tab browser atau simpan ulang setelah sinyal pulih."
      }
    ]
  },
  {
    "id": "kpm-field-verify-guide",
    "systemId": "kpm",
    "role": "Security & Penerima Workshop",
    "title": "KPM — Panduan Security Gate Out & Penerima Barang (Tanpa Login)",
    "audience": "Security Pos Gerbang (Checker) & Petugas Penerima Workshop",
    "estimatedTime": "2 menit",
    "steps": [
      {
        "title": "Security Gate Out — Scan QR 2 (Tengah) pada Kertas KPM",
        "description": "Saat Driver melewati pos gerbang keluar, arahkan kamera HP Security ke QR Code tengah pada kertas KPM. Browser akan langsung membuka halaman Pos Checker (Gate Out) tanpa perlu login. Periksa kesesuaian nama Driver, daftar material, dan foto muatan, isi nama petugas checker, lalu klik Setujui Keberangkatan (atau Tolak jika ada ketidaksesuaian muatan dengan mengisi alasan).",
        "exactButtons": [
          "Pos Checker (Gate Out)"
        ],
        "tip": "Jika membawa pengiriman gabungan (batch), beberapa nomor KPM akan tampil dalam satu daftar verifikasi gerbang.",
        "screenshot": {
          "src": "/docs/screenshots/kpm/07-gate-checker-mobile.png",
          "caption": "Halaman Pos Checker (Gate Out) tanpa login untuk verifikasi keluar gerbang.",
          "device": "mobile"
        }
      },
      {
        "title": "Penerima Workshop — Scan QR dari HP Driver atau QR 3 (Kanan)",
        "description": "Saat barang tiba di workshop tujuan, scan QR Code dari HP Driver atau QR Code paling kanan pada kertas KPM. Pilih nama Anda dari daftar dropdown Penerima (atau ketik manual jika nama belum ada di daftar), ambil foto barang yang sudah diterima, lalu tekan tombol Konfirmasi Penerimaan. Status KPM seketika berubah menjadi Tiba.",
        "exactButtons": [
          "Konfirmasi Penerima"
        ],
        "tip": "Pastikan foto serah terima menampilkan barang dengan jelas karena link fotonya otomatis tercatat di Google Sheets kolom AB.",
        "screenshot": {
          "src": "/docs/screenshots/kpm/08-recipient-confirm-mobile.png",
          "caption": "Halaman Konfirmasi Penerima tanpa login di HP penerima.",
          "device": "mobile"
        }
      }
    ]
  },
  {
    "id": "sttpp-staff-guide",
    "systemId": "sttpp",
    "role": "Staf Kantor / Gudang",
    "title": "STTPP — Panduan Staf Kantor (Input Sheet/Form, Lookup Komat, & Cetak A4)",
    "audience": "Staf Administrasi & Gudang STTPP",
    "estimatedTime": "5 menit",
    "steps": [
      {
        "title": "Kenali Kolom Sheet STTPP & Penomoran Otomatis",
        "description": "Buka Google Sheets STTPP. Data diisi mulai baris ke-4. Cukup ketik angka 1 pada kolom M (ITEM) di baris baru untuk memulai dokumen baru: sistem otomatis mengisi Tanggal, menaikkan NO URUT TAHUN (kolom C) dan NO URUT BULAN (kolom D, otomatis reset ke 01 setiap ganti bulan), serta mengisi REKA / GEN / PPO / Bulan Romawi.",
        "exactButtons": [
          "⬇️ Baris Terakhir",
          "➕ Loncat ke Baris Baru Kosong (Siap Ketik)"
        ],
        "tip": "Saat mengetik Kode Material pada kolom N, kolom O (DESKRIPSI BARANG) dan kolom S (SATUAN) akan terisi otomatis dari sheet DataBase, Log Kedatangan, dan riwayat STTPP.",
        "screenshot": {
          "src": "/docs/screenshots/sttpp/03-sheet-main.png",
          "caption": "Struktur kolom utama Google Sheets STTPP (kolom penomoran otomatis dan item).",
          "device": "desktop"
        }
      },
      {
        "title": "Alternatif Input Cepat Lewat Formulir Dialog (Multi-Item)",
        "description": "Jika lebih nyaman mengisi lewat formulir terstruktur daripada mengetik sel tabel, klik menu ⚡ Menu STTPP → 📝 Buat / Input STTPP Baru (Form Dialog). Masukkan Proyek, PIC, dan tambahkan hingga 15 baris item sekaligus dengan pencarian material otomatis, lalu simpan untuk menuliskannya rapi ke spreadsheet.",
        "exactButtons": [
          "⚡ Menu STTPP",
          "📝 Buat / Input STTPP Baru (Form Dialog)"
        ],
        "tip": "Jangan menghapus kolom atau mengubah nama tab DataBase dan Log Kedatangan karena rumus lookup bergantung pada tab tersebut.",
        "screenshot": {
          "src": "/docs/screenshots/sttpp/05-sheet-database.png",
          "caption": "Tab DataBase katalog material yang tersinkronisasi lewat IMPORTRANGE.",
          "device": "desktop"
        }
      },
      {
        "title": "Cetak Dokumen STTPP Lanskap A4 & Tempel Foto dari PC (Ctrl+V)",
        "description": "Letakkan kursor pada salah satu baris nomor STTPP yang ingin dicetak, lalu klik ⚡ Menu STTPP → 🖨️ Cetak Dokumen STTPP. Di layar pratinjau cetak A4 Landscape (15 baris/halaman), Anda dapat mengedit kolom No. SJN / No. Kontrak langsung sebelum cetak, atau langsung menekan Ctrl+V untuk menempel foto dari clipboard PC lalu klik 💾 Simpan Foto Baru ke Drive sebelum mencetak.",
        "exactButtons": [
          "⚡ Menu STTPP",
          "🖨️ Cetak Dokumen STTPP",
          "💾 Simpan Foto Baru ke Drive"
        ],
        "tip": "Kolom KETERANGAN di cetakan otomatis bergabung 15 baris dan menampilkan hingga 4 foto dokumentasi berdampingan beserta catatan item.",
        "screenshot": {
          "src": "/docs/screenshots/sttpp/01-print-preview.png",
          "caption": "Pratinjau cetak resmi STTPP A4 Landscape lengkap dengan foto dokumentasi di kolom Keterangan.",
          "device": "desktop"
        }
      }
    ]
  },
  {
    "id": "sttpp-mobile-guide",
    "systemId": "sttpp",
    "role": "Pekerja Dokumentasi Lapangan",
    "title": "STTPP — Panduan Upload Foto Barang via QR Kamera HP Pekerja",
    "audience": "Pekerja Gudang / Lapangan",
    "estimatedTime": "2 menit",
    "steps": [
      {
        "title": "Buka QR Kamera dari Menu Spreadsheet",
        "description": "Minta staf kantor membuka Google Sheets STTPP lalu klik ⚡ Menu STTPP → 📱 Link / QR Kamera HP Pekerja. Arahkan kamera HP Anda untuk memindai QR Code yang muncul di layar (tidak perlu instal aplikasi tambahan dan tidak perlu login jika link aktif).",
        "exactButtons": [
          "⚡ Menu STTPP",
          "📱 Link / QR Kamera HP Pekerja",
          "🔁 Reset Link Kamera"
        ],
        "tip": "Jika link QR pernah dibagikan ke orang yang tidak berkepentingan, Admin dapat klik 🔁 Reset Link Kamera untuk mengganti kunci rahasia link.",
        "screenshot": {
          "src": "/docs/screenshots/sttpp/04-sheet-right.png",
          "caption": "Kolom kanan STTPP termasuk kolom U (FOTO DOKUMENTASI) tempat link foto tersimpan.",
          "device": "desktop"
        }
      },
      {
        "title": "Pilih Nomor STTPP, Ambil Foto, & Unggah ke Drive",
        "description": "Pada halaman 📱 Kamera Dokumentasi STTPP di browser HP, pilih atau ketik nomor urut STTPP yang barangnya sedang difoto, ambil foto lewat kamera atau galeri (sistem otomatis mengecilkan ukuran file di HP agar cepat diunggah), lalu tekan tombol Upload. Link foto langsung tersimpan ke folder Google Drive dan kolom U pada spreadsheet.",
        "exactButtons": [
          "📸 Kamera Dokumentasi STTPP"
        ],
        "tip": "Foto yang sudah terunggah ke kolom U akan otomatis ikut muncul saat staf mencetak dokumen STTPP.",
        "screenshot": {
          "src": "/docs/screenshots/sttpp/02-mobile-upload.png",
          "caption": "Tampilan mobile halaman Kamera Dokumentasi STTPP untuk memotret dan mengirim bukti barang.",
          "device": "mobile"
        }
      }
    ]
  },
  {
    "id": "opname-staff-guide",
    "systemId": "opname",
    "role": "Petugas Gudang (Opname)",
    "title": "Stock Opname — Panduan Cek & Hitung Stok (PWA, Kartu A4, Sheet, & Bot)",
    "audience": "Petugas Gudang & Admin Inventaris",
    "estimatedTime": "5 menit",
    "steps": [
      {
        "title": "Masuk ke Aplikasi Web PWA (atau Gunakan Google Sheets / Bot)",
        "description": "Petugas dapat memilih cara yang paling nyaman: lewat Google Sheets OpName (menu ⚡ Opname → 🔎 Cari / Opname Item), lewat Aplikasi Web PWA di browser/HP, atau langsung chat ke Bot WhatsApp/Telegram. Di PWA, masuk dengan Username dan Password dari Admin.",
        "exactButtons": [
          "Masuk ke Sistem",
          "Stock Opname",
          "⚡ Opname"
        ],
        "tip": "Identitas utama barang adalah ID 5 digit (contoh: 10001). Jangan gunakan nama saja agar tidak tertukar saat ada barang mirip.",
        "screenshot": {
          "src": "/docs/screenshots/opname/01-login.png",
          "caption": "Layar login Aplikasi Web PWA Pendamping Opname & WPL.",
          "device": "desktop"
        }
      },
      {
        "title": "Cari Barang atau Pindai Barcode Kartu Rak di PWA",
        "description": "Buka menu Stock Opname di PWA. Ketik nama barang, lokasi rak, kode material, atau ID 5 digit pada kotak FIND, atau tekan tombol Scan Kamera untuk memindai kartu material langsung dengan kamera HP. Klik Hitung / Mutasi pada barang untuk mengisi mutasi (+N masuk, -N keluar, atau jumlah hitung fisik terbaru) lalu simpan.",
        "exactButtons": [
          "Stock Opname",
          "Scan Kamera",
          "Hitung / Mutasi",
          "+ Item Baru",
          "Riwayat Log"
        ],
        "tip": "Saat sinyal gudang hilang, PWA otomatis menyimpan input Anda di menu Antrean Offline (Outbox) dan mengirimnya saat koneksi kembali tanpa menggandakan stok.",
        "screenshot": {
          "src": "/docs/screenshots/opname/02-opname-list.png",
          "caption": "Daftar barang Stock Opname di Web PWA dengan indikator status Tersedia, Stok Menipis, dan Kosong.",
          "device": "desktop"
        }
      },
      {
        "title": "Tampilan Mobile PWA untuk Petugas Berkeliling Rak",
        "description": "Jika dibuka dari HP (atau Telegram Mini App), kartu barang disusun responsif agar nyaman ditekan dengan satu tangan sambil mengecek rak gudang.",
        "exactButtons": [
          "Stock Opname"
        ],
        "tip": "Anda dapat memilih \"Tambahkan ke Layar Utama\" (Add to Home Screen) di Chrome/Safari HP agar PWA tampil seperti aplikasi biasa.",
        "screenshot": {
          "src": "/docs/screenshots/opname/03-opname-mobile.png",
          "caption": "Tampilan Stock Opname PWA pada layar HP.",
          "device": "mobile"
        }
      },
      {
        "title": "Cetak Kartu Stok Material A4 (4 Kartu per Lembar)",
        "description": "Klik tombol Cetak Kartu A4 di toolbar Stock Opname (atau klik ⚡ Opname → 📋 Data Item → 🏷️ Cetak Kartu Material (4/A4) di Google Sheets). Masukkan rentang nomor urut atau ID 5-Digit (kosongkan untuk semua item), pastikan sumber barcode memakai ID 5-Digit Kanonik, lalu klik Cetak / Simpan PDF A4. Kartu berisi barcode Code128 siap tempel dan tabel tulis tangan 15 baris.",
        "exactButtons": [
          "Cetak Kartu A4",
          "Cetak / Simpan PDF A4",
          "🏷️ Cetak Kartu Material (4/A4)"
        ],
        "tip": "Barcode pada kartu bekerja 100% offline tanpa CDN eksternal dan selalu cocok ke barang yang benar meski baris di Sheet diurutkan ulang.",
        "screenshot": {
          "src": "/docs/screenshots/opname/04-opname-print-cards.png",
          "caption": "Halaman Cetak Kartu Stok Material 4/A4 lengkap dengan barcode ID 5-digit.",
          "device": "desktop"
        }
      },
      {
        "title": "Hitung Cepat Lewat Bot WhatsApp atau Telegram",
        "description": "Untuk WhatsApp gunakan awalan tanda seru (!) dan untuk Telegram gunakan garis miring (/). Ketik !cari <kata/id> untuk mencari, !opname untuk panduan interaktif langkah demi langkah, jalur cepat seperti !opname 10001 +5 (tambah 5), !opname 10001 -2 (kurangi 2), !opname 10001 24 (set stok fisik 24), atau cukup kirim FOTO barcode kartu langsung ke chat bot.",
        "exactButtons": [
          "!cari",
          "!opname",
          "!tambah",
          "!batal",
          "!menu"
        ],
        "tip": "Mengetik !menu atau !batal kapan saja akan selalu membatalkan langkah yang sedang berjalan dan mengembalikan Anda ke menu utama bot."
      }
    ]
  },
  {
    "id": "wpl-tech-guide",
    "systemId": "wpl",
    "role": "Teknisi Lapangan (WPL) & Pencari FAQ",
    "title": "WPL & FAQ — Lapor Progres Pekerjaan & Cari Status Pengadaan",
    "audience": "Teknisi Listrik / Mekanik Lapangan & Staf Pengadaan",
    "estimatedTime": "4 menit",
    "steps": [
      {
        "title": "Lapor Progres Pekerjaan di Web PWA (atau Sheet / Bot)",
        "description": "Buka menu WPL Progress di PWA, klik tombol + Lapor Pekerjaan Baru (atau klik Lanjutkan pada kartu pekerjaan terbuka WI-xxxx). Pilih Gedung (mis. GSG, Bengkel, Office), Sub Pekerjaan, dan Titik Lokasi. Isi progres (dalam persen 0–100% atau volume selesai jika ada target), status harian (Open/Closed), kendala bila ada, serta foto Mulai dan foto Selesai lalu kirim. Di Google Sheets, menu yang sama ada di ⚡ WPL → 📝 Lapor Progres.",
        "exactButtons": [
          "WPL Progress",
          "+ Lapor Pekerjaan Baru",
          "Lanjutkan",
          "⚡ WPL",
          "📝 Lapor Progres"
        ],
        "tip": "Jangan lupa menyertakan foto Mulai & Selesai agar progres pekerjaan terverifikasi dengan jelas di spreadsheet WaBot.",
        "screenshot": {
          "src": "/docs/screenshots/opname/05-wpl-progress.png",
          "caption": "Tampilan daftar laporan progres kerja (WPL) per gedung dan status pekerjaan.",
          "device": "desktop"
        }
      },
      {
        "title": "Lapor atau Lanjutkan Pekerjaan Lewat Bot WhatsApp / Telegram",
        "description": "Di chat Bot WhatsApp/Telegram yang sudah disetujui Admin: ketik !lapor (atau /lapor) untuk memulai laporan baru, balas angka pilihan Gedung → Sub Pekerjaan → Titik → isi progres & kendala → kirim foto (atau ketik - untuk melewati langkah foto). Jika ingin memperbarui pekerjaan terbuka dari hari sebelumnya, ketik !lanjut lalu pilih nomor WI-xxxx. Ketik !rekap untuk melihat rata-rata progres tiap gedung.",
        "exactButtons": [
          "!lapor",
          "!lanjut",
          "!rekap",
          "!batal",
          "!menu"
        ],
        "tip": "Di tengah pengisian !lapor, Anda tetap bisa mengetik !faq <nama material> untuk mengecek stok/kedatangan material tanpa membatalkan laporan!"
      },
      {
        "title": "Cari Panduan SOP & Status Pengadaan Material (!faq / /faq)",
        "description": "Buka menu FAQ di Web PWA (atau ketik !faq <kata kunci> di WhatsApp/Telegram). Mesin pencari ganda akan menampilkan panduan SOP operasional sekaligus tabel pelacakan pengadaan BOM / PR / PO (status PO, ETA kedatangan, dan deviasi barang) dalam hitungan milidetik tanpa membuka file Excel.",
        "exactButtons": [
          "FAQ",
          "!faq",
          "/faq",
          "Ekspor CSV Pengadaan"
        ],
        "tip": "Anda dapat memfilter hasil pengadaan berdasarkan Nama Bangunan maupun Status PO lalu mengunduhnya dalam format CSV.",
        "screenshot": {
          "src": "/docs/screenshots/opname/06-faq-search.png",
          "caption": "Halaman Dual-Engine FAQ menampilkan Panduan SOP dan Pelacakan Pengadaan BOM/PR/PO.",
          "device": "desktop"
        }
      }
    ]
  },
  {
    "id": "opname-admin-guide",
    "systemId": "opname",
    "role": "Admin Sistem Bot & PWA",
    "title": "Admin Opname/WPL — Pairing WhatsApp, Setujui Telegram, & Kelola Operator",
    "audience": "Admin Sistem / Supervisor Operasional",
    "estimatedTime": "4 menit",
    "steps": [
      {
        "title": "Hubungkan WhatsApp Bot (Pairing QR / Kode 8 Digit)",
        "description": "Buka Panel Admin (/admin) di Web PWA. Pada bagian Panel Admin — WhatsApp Bot (WAHA), klik Tampilkan QR Pairing lalu pindai QR dengan aplikasi WhatsApp di HP khusus bot (Perangkat Tertaut), atau masukkan nomor WA bot dan klik Minta Pairing Code untuk menautkan memakai kode 8 digit.",
        "exactButtons": [
          "Panel Admin",
          "Tampilkan QR Pairing",
          "Minta Pairing Code"
        ],
        "tip": "Pastikan status berubah menjadi WORKING. Tombol Restart / Logout Sesi WA meminta konfirmasi dua kali untuk mencegah logout tidak sengaja.",
        "screenshot": {
          "src": "/docs/screenshots/opname/07-admin-pairing.png",
          "caption": "Panel Admin PWA untuk pairing WhatsApp WAHA, pengaturan Telegram Bot, dan persetujuan operator.",
          "device": "desktop"
        }
      },
      {
        "title": "Aktifkan Telegram Bot & Setujui Pengguna Baru (/start)",
        "description": "Pada bagian Panel Admin — Telegram Bot, Admin dapat menempelkan token bot dari @BotFather, mencentang Aktifkan Bot Telegram, mengisi Mini App URL HTTPS (jika ada tunnel HTTPS), lalu klik Simpan & Terapkan Token tanpa perlu restart server. Saat teknisi baru mengetik /start di Telegram, namanya muncul otomatis di antrean Persetujuan User Telegram — cukup lengkapi Nama Operator, Peran, izin Opname/WPL, lalu klik Setujui.",
        "exactButtons": [
          "Simpan & Terapkan Token",
          "Setujui"
        ],
        "tip": "Untuk WhatsApp, daftarkan nomor operator (awalan 628...) pada bagian Binding Nomor Operator agar bot hanya melayani staf resmi."
      }
    ]
  }
];
