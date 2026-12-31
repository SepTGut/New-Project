-- Migration 002: Dual-Engine FAQ (SOP Operasional + Pelacakan Pengadaan BOM/PR/PO)
-- Menggantikan pembacaan xlsx sinkron di event loop bot (BLUEPRINT.md §4)

CREATE TABLE IF NOT EXISTS faq_sop_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 100,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS procurement_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_material TEXT NOT NULL DEFAULT '',
  bangunan TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  spec_tech TEXT NOT NULL DEFAULT '',
  qty_bom REAL,
  unit TEXT NOT NULL DEFAULT '',
  rev TEXT NOT NULL DEFAULT '',
  qty_pr REAL,
  nomor_pr TEXT NOT NULL DEFAULT '',
  tanggal_pr TEXT NOT NULL DEFAULT '',
  target_eta TEXT NOT NULL DEFAULT '',
  nomor_po TEXT NOT NULL DEFAULT '',
  status_po TEXT NOT NULL DEFAULT '',
  eta_po TEXT NOT NULL DEFAULT '',
  status_kedatangan TEXT NOT NULL DEFAULT '',
  tanggal_kedatangan TEXT NOT NULL DEFAULT '',
  qty_kedatangan REAL,
  deviasi REAL,
  imported_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_proc_kode ON procurement_items (kode_material);
CREATE INDEX IF NOT EXISTS idx_proc_bangunan ON procurement_items (bangunan);
CREATE INDEX IF NOT EXISTS idx_proc_status ON procurement_items (status_po, status_kedatangan);

-- Seed SOP Operasional sesuai arsitektur baru (tanpa instruksi !login lama)
INSERT INTO faq_sop_items (question, answer, keywords, sort_order, active, updated_by, updated_at)
VALUES
  (
    'Bagaimana cara mengisi laporan progres pekerjaan (WPL)?',
    'Ketik !lapor untuk pekerjaan baru atau !lanjut untuk pekerjaan berjalan (WI-xxxx), lalu ikuti langkah pilihan Gedung -> Sub Pekerjaan -> Titik Lokasi -> Progres (0-100%) -> Status -> Kendala -> Foto. Di PWA, buka menu WPL Progress -> Lapor Progres Baru.',
    'lapor lanjut wpl progress ppo laporan',
    10,
    1,
    'system',
    '2026-12-15T00:00:00.000Z'
  ),
  (
    'Apakah wajib melampirkan foto saat lapor progres WPL?',
    'Foto Mulai/Selesai sangat disarankan sebagai bukti lapangan (tersimpan di Google Drive dengan verifikasi SHA-256). Jika kondisi lapangan tidak memungkinkan, ketik - pada langkah foto di WhatsApp untuk melewati.',
    'foto gambar bukti mulai selesai upload wpl',
    20,
    1,
    'system',
    '2026-12-15T00:00:00.000Z'
  ),
  (
    'Bagaimana cara melakukan Stock Opname material gudang?',
    'Kirim foto barcode/label barang langsung atau ketik !cari <nama/rak/id>, lalu pilih nomor barang dan masukkan mutasi (+N masuk, -N keluar, =N hitung fisik, atau rusak/normal). Untuk barang baru ketik !tambah, atau buka menu Stock Opname di PWA.',
    'opname cari tambah barcode stok gudang mutasi',
    30,
    1,
    'system',
    '2026-12-15T00:00:00.000Z'
  ),
  (
    'Bagaimana cara melihat rekap progres per gedung?',
    'Ketik !rekap (atau !rekap <nama_gedung>) di WhatsApp, atau buka menu Rekap Gedung di PWA untuk melihat rata-rata progres tiap bangunan.',
    'rekap gedung ringkasan progres wpl',
    40,
    1,
    'system',
    '2026-12-15T00:00:00.000Z'
  ),
  (
    'Bagaimana jika ingin membatalkan atau berpindah perintah di tengah wizard?',
    'Ketik !batal atau !menu kapan saja — bot langsung membatalkan sesi aktif tanpa mengunci Anda di dalam formulir.',
    'batal cancel menu keluar reset wizard',
    50,
    1,
    'system',
    '2026-12-15T00:00:00.000Z'
  ),
  (
    'Bagaimana cara mengecek hak akses nomor WhatsApp dan status koneksi sistem?',
    'Ketik !status untuk memeriksa nama operator, role, izin Opname/WPL, dan kesehatan Google Sheets. Pendaftaran nomor baru dilakukan Admin melalui panel /admin (Binding Nomor Operator).',
    'status akses hak izin admin binding operator',
    60,
    1,
    'system',
    '2026-12-15T00:00:00.000Z'
  ),
  (
    'Bagaimana cara mencetak Kartu Stok Material A4 (T-Card) untuk ditempel di rak?',
    'Buka menu Stock Opname di PWA -> klik Cetak Kartu A4 (/opname/print), masukkan rentang nomor item (misal 1-4 atau 1,3,7), lalu klik Cetak / Simpan PDF dalam format A4 portrait (4 kartu per lembar).',
    'cetak print kartu a4 tcard barcode rak label',
    70,
    1,
    'system',
    '2026-12-15T00:00:00.000Z'
  );
