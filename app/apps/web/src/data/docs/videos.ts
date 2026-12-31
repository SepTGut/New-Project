export interface VideoChapter {
  title: string;
  startSec: number;
  timeLabel: string;
}

export interface VideoGuide {
  id: string;
  filename: string;
  title: string;
  subtitle: string;
  badge: string;
  systemId: string;
  guideId: string;
  audience: string;
  durationSeconds: number;
  durationLabel: string;
  sizeLabel: string;
  src: string;
  vtt: string;
  poster: string;
  chapters: VideoChapter[];
}

export const VIDEO_GUIDES: VideoGuide[] = [
  {
    "id": "00-ringkasan-4-sistem",
    "filename": "00-ringkasan-4-sistem.mp4",
    "title": "Ringkasan Eksekutif & Alur Kerja 4 Sistem Operasional",
    "subtitle": "Gambaran utuh sistem KPM, STTPP, Stock Opname, dan WPL + Bot WhatsApp/Telegram — by Internship Project.",
    "badge": "Executive Overview",
    "systemId": "all",
    "guideId": "kpm-admin-guide",
    "audience": "Pimpinan / Supervisor & Seluruh Pengguna",
    "durationSeconds": 158.5,
    "durationLabel": "02:38",
    "sizeLabel": "6.86 MB",
    "src": "/docs/videos/00-ringkasan-4-sistem.mp4",
    "vtt": "/docs/videos/00-ringkasan-4-sistem.vtt",
    "poster": "/docs/videos/00-ringkasan-4-sistem.jpg",
    "chapters": [
      {
        "title": "1. Latar Belakang",
        "startSec": 0,
        "timeLabel": "00:00"
      },
      {
        "title": "2. Peta Perbedaan 4 Sistem",
        "startSec": 14.83,
        "timeLabel": "00:15"
      },
      {
        "title": "3. KPM / Line Feeding",
        "startSec": 35.21,
        "timeLabel": "00:35"
      },
      {
        "title": "4. Pelacakan & QR Gerbang",
        "startSec": 51,
        "timeLabel": "00:51"
      },
      {
        "title": "5. STTPP",
        "startSec": 66,
        "timeLabel": "01:06"
      },
      {
        "title": "6. Stock Opname",
        "startSec": 82.54,
        "timeLabel": "01:23"
      },
      {
        "title": "7. WPL & Panel Admin Bot",
        "startSec": 98.92,
        "timeLabel": "01:39"
      },
      {
        "title": "8. Keandalan & Keamanan",
        "startSec": 114.62,
        "timeLabel": "01:55"
      },
      {
        "title": "9. Dokumentasi & Paket AI",
        "startSec": 128.88,
        "timeLabel": "02:09"
      },
      {
        "title": "10. Penutup",
        "startSec": 144.67,
        "timeLabel": "02:25"
      }
    ]
  },
  {
    "id": "01-panduan-kpm-line-feeding",
    "filename": "01-panduan-kpm-line-feeding.mp4",
    "title": "Panduan Operasional KPM — Pengiriman Material Antar Workshop",
    "subtitle": "Alur lengkap dari pembuatan surat KPM oleh Admin, tugas Driver, scan QR gerbang Security, hingga konfirmasi Penerima.",
    "badge": "KPM / Line Feeding",
    "systemId": "kpm",
    "guideId": "kpm-admin-guide",
    "audience": "Admin Logistik, Driver Armada, Security Gerbang, & Penerima Workshop",
    "durationSeconds": 107.2,
    "durationLabel": "01:47",
    "sizeLabel": "4.36 MB",
    "src": "/docs/videos/01-panduan-kpm-line-feeding.mp4",
    "vtt": "/docs/videos/01-panduan-kpm-line-feeding.vtt",
    "poster": "/docs/videos/01-panduan-kpm-line-feeding.jpg",
    "chapters": [
      {
        "title": "1. Pengenalan KPM",
        "startSec": 0,
        "timeLabel": "00:00"
      },
      {
        "title": "2. Tugas Admin Kantor",
        "startSec": 13.17,
        "timeLabel": "00:13"
      },
      {
        "title": "3. Tugas Driver Armada",
        "startSec": 32.83,
        "timeLabel": "00:33"
      },
      {
        "title": "4. Security & Penerima",
        "startSec": 46.54,
        "timeLabel": "00:47"
      },
      {
        "title": "5. Pantau GPS & Arsip",
        "startSec": 64,
        "timeLabel": "01:04"
      },
      {
        "title": "6. Solusi Kendala Harian",
        "startSec": 77.71,
        "timeLabel": "01:18"
      },
      {
        "title": "7. Ringkasan KPM",
        "startSec": 97.29,
        "timeLabel": "01:37"
      }
    ]
  },
  {
    "id": "02-panduan-sttpp",
    "filename": "02-panduan-sttpp.mp4",
    "title": "Panduan STTPP — Penomoran Otomatis, Foto QR HP, & Cetak Resmi",
    "subtitle": "Cara mencatat item penyerahan produk di Google Sheets STTPP, upload foto lewat kamera HP, dan mencetak A4 Landscape.",
    "badge": "STTPP",
    "systemId": "sttpp",
    "guideId": "sttpp-staff-guide",
    "audience": "Staf Kantor / Gudang & Pekerja Dokumentasi Foto Lapangan",
    "durationSeconds": 91.5,
    "durationLabel": "01:31",
    "sizeLabel": "3.88 MB",
    "src": "/docs/videos/02-panduan-sttpp.mp4",
    "vtt": "/docs/videos/02-panduan-sttpp.vtt",
    "poster": "/docs/videos/02-panduan-sttpp.jpg",
    "chapters": [
      {
        "title": "1. Pengenalan STTPP",
        "startSec": 0,
        "timeLabel": "00:00"
      },
      {
        "title": "2. Input Data di Sheet",
        "startSec": 16.12,
        "timeLabel": "00:16"
      },
      {
        "title": "3. Upload Foto dari HP",
        "startSec": 33.12,
        "timeLabel": "00:33"
      },
      {
        "title": "4. Cetak Resmi A4",
        "startSec": 47.25,
        "timeLabel": "00:47"
      },
      {
        "title": "5. Solusi Kendala Harian",
        "startSec": 63.21,
        "timeLabel": "01:03"
      },
      {
        "title": "6. Penutup STTPP",
        "startSec": 78.54,
        "timeLabel": "01:19"
      }
    ]
  },
  {
    "id": "03-panduan-stock-opname",
    "filename": "03-panduan-stock-opname.mp4",
    "title": "Panduan Stock Opname — PWA Web, Cetak Kartu Rak A4, & Bot",
    "subtitle": "Cara mengecek stok, mencatat barang masuk/keluar/opname fisik, mencetak kartu T-Card 4/A4, serta memakai Outbox saat sinyal lemah.",
    "badge": "Stock Opname",
    "systemId": "opname",
    "guideId": "opname-staff-guide",
    "audience": "Petugas Gudang & Admin Inventory",
    "durationSeconds": 95.3,
    "durationLabel": "01:35",
    "sizeLabel": "3.78 MB",
    "src": "/docs/videos/03-panduan-stock-opname.mp4",
    "vtt": "/docs/videos/03-panduan-stock-opname.vtt",
    "poster": "/docs/videos/03-panduan-stock-opname.jpg",
    "chapters": [
      {
        "title": "1. Pengenalan Stock Opname",
        "startSec": 0,
        "timeLabel": "00:00"
      },
      {
        "title": "2. Cari & Hitung Mutasi",
        "startSec": 13.08,
        "timeLabel": "00:13"
      },
      {
        "title": "3. Kartu Rak T-Card A4",
        "startSec": 30.71,
        "timeLabel": "00:31"
      },
      {
        "title": "4. Operasi Mobile & Bot",
        "startSec": 45.21,
        "timeLabel": "00:45"
      },
      {
        "title": "5. Solusi Kendala Harian",
        "startSec": 64.96,
        "timeLabel": "01:05"
      },
      {
        "title": "6. Penutup Stock Opname",
        "startSec": 84.29,
        "timeLabel": "01:24"
      }
    ]
  },
  {
    "id": "04-panduan-wpl-dan-bot",
    "filename": "04-panduan-wpl-dan-bot.mp4",
    "title": "Panduan WPL & Bot WhatsApp / Telegram — Lapor Progres & Panel Admin",
    "subtitle": "Cara teknisi melaporkan progres (%) dan kendala pekerjaan lewat Bot & PWA, serta panduan Admin menghubungkan WA/Telegram.",
    "badge": "WPL & Bot WA/TG",
    "systemId": "wpl",
    "guideId": "wpl-tech-guide",
    "audience": "Teknisi Lapangan, Supervisor, & Admin Bot",
    "durationSeconds": 93.3,
    "durationLabel": "01:33",
    "sizeLabel": "3.42 MB",
    "src": "/docs/videos/04-panduan-wpl-dan-bot.mp4",
    "vtt": "/docs/videos/04-panduan-wpl-dan-bot.vtt",
    "poster": "/docs/videos/04-panduan-wpl-dan-bot.jpg",
    "chapters": [
      {
        "title": "1. Pengenalan WPL & Bot",
        "startSec": 0,
        "timeLabel": "00:00"
      },
      {
        "title": "2. WPL Progress & Rekap",
        "startSec": 13.75,
        "timeLabel": "00:14"
      },
      {
        "title": "3. Perintah Bot WA & Telegram",
        "startSec": 30.29,
        "timeLabel": "00:30"
      },
      {
        "title": "4. Kontrol Panel Admin",
        "startSec": 47.79,
        "timeLabel": "00:48"
      },
      {
        "title": "5. Solusi Kendala Harian",
        "startSec": 63,
        "timeLabel": "01:03"
      },
      {
        "title": "6. Penutup WPL & Bot",
        "startSec": 81.46,
        "timeLabel": "01:21"
      }
    ]
  }
];
