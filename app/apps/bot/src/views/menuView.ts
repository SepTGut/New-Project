import { OperatorBinding } from '@app/shared';

export function renderMainMenuView(input: { binding: OperatorBinding }): string {
  const { binding } = input;
  const lines: string[] = [
    `*Menu Utama Bot Opname & WPL*`,
    `Operator: *${binding.operatorName}* (${binding.role})`,
    ''
  ];

  if (binding.allowOpname) {
    lines.push('*Modul Stock Opname:*');
    lines.push('• `!cari <kata/id>` — Cari material');
    lines.push('• `!opname` — Hitung / mutasi stok interaktif');
    lines.push('• `!opname <id> <+N|-N|N>` — Jalur cepat mutasi');
    lines.push('• `!tambah` — Registrasi item baru');
    lines.push('• Kirim *foto label/barcode* — Scan otomatis');
    lines.push('');
  }

  if (binding.allowWpl) {
    lines.push('*Modul Progres Kerja (WPL):*');
    lines.push('• `!lapor` — Lapor progres pekerjaan baru');
    lines.push('• `!lanjut` — Lanjutkan pekerjaan terbuka (WI-xxxx)');
    lines.push('• `!rekap [gedung]` — Ringkasan progres gedung');
    lines.push('');
  }

  lines.push('*Perintah Global:*');
  lines.push('• `!menu` · `!batal` · `!status` · `!help`');
  return lines.join('\n');
}

export function renderHelpView(input: { binding: OperatorBinding }): string {
  const { binding } = input;
  const lines: string[] = [
    `*Panduan Cepat Bot* (${binding.operatorName})`,
    '',
    '1. Ketik `!batal` atau `!menu` kapan saja untuk keluar dari wizard.',
    '2. Untuk angka pilihan di daftar bernomor, cukup balas angkanya (`1`, `2`, dst).'
  ];

  if (binding.allowOpname) {
    lines.push('3. Di Stock Opname: `+5` (masuk), `-2` (keluar), `10` (set fisik), `rusak`/`normal`.');
  }
  if (binding.allowWpl) {
    lines.push('4. Di WPL: progres bisa diisi persen (`75`) atau volume selesai jika titik memiliki Target.');
  }

  return lines.join('\n');
}

export function renderStatusView(input: {
  binding: OperatorBinding;
  opnameHealthy: boolean;
  wplHealthy: boolean;
  activeSession: { module: string; step: string } | null;
}): string {
  const modules: string[] = [];
  if (input.binding.allowOpname) modules.push('Opname');
  if (input.binding.allowWpl) modules.push('WPL');

  const lines = [
    '*Status Akun & Koneksi*',
    `Operator : ${input.binding.operatorName}`,
    `Nomor WA : ${input.binding.phoneE164}`,
    `Role     : ${input.binding.role}`,
    `Izin     : ${modules.length > 0 ? modules.join(', ') : 'Tidak ada'}`,
    `GAS Opname: ${input.opnameHealthy ? 'Terhubung' : 'Gangguan'}`,
    `GAS WPL   : ${input.wplHealthy ? 'Terhubung' : 'Gangguan'}`,
    `Wizard    : ${input.activeSession ? `${input.activeSession.module} (${input.activeSession.step})` : 'Tidak ada (IDLE)'}`
  ];

  return lines.join('\n');
}

export function renderUnauthorizedView(input: {
  rawFrom: string;
  resolvedPhone: string | null;
  fromLid: string | null;
}): string {
  const detected = input.resolvedPhone
    ? `Nomor terdeteksi: *${input.resolvedPhone}*`
    : `ID perangkat terdeteksi: *${input.fromLid || input.rawFrom}* (LID belum tertaut ke nomor)`;

  return [
    '⛔ *Akses Belum Diotorisasi*',
    detected,
    '',
    'Hubungi Admin untuk mendaftarkan nomor Anda di menu *Admin ▸ Binding Nomor Operator* sebelum menggunakan bot.'
  ].join('\n');
}

export function renderCancelView(hadSession: boolean): string {
  return hadSession
    ? 'Sesi wizard aktif dibatalkan. Kembali ke mode awal. Ketik `!menu` untuk daftar perintah.'
    : 'Tidak ada sesi aktif. Ketik `!menu` untuk melihat daftar perintah.';
}

export function renderPermissionDeniedView(moduleName: 'Stock Opname' | 'WPL Progress'): string {
  return `⛔ Akun WhatsApp Anda belum memiliki izin akses modul *${moduleName}*. Hubungi Admin untuk mengaktifkannya.`;
}
