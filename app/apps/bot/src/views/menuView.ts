import { BotChannel, BotOperatorBinding } from '@app/shared';

function cmdPrefix(channel: BotChannel = 'whatsapp'): string {
  return channel === 'telegram' ? '/' : '!';
}

export function renderMainMenuView(input: {
  binding: BotOperatorBinding;
  channel?: BotChannel | undefined;
}): string {
  const { binding } = input;
  const p = cmdPrefix(input.channel);
  const lines: string[] = [
    `*Menu Utama Bot Opname & WPL*`,
    `Operator: *${binding.operatorName}* (${binding.role})`,
    ''
  ];

  if (binding.allowOpname) {
    lines.push('*Modul Stock Opname:*');
    lines.push(`• \`${p}cari <kata/id>\` — Cari material`);
    lines.push(`• \`${p}opname\` — Hitung / mutasi stok interaktif`);
    lines.push(`• \`${p}opname <id> <+N|-N|N>\` — Jalur cepat mutasi`);
    lines.push(`• \`${p}tambah\` — Registrasi item baru`);
    lines.push('• Kirim *foto label/barcode* — Scan otomatis');
    lines.push('');
  }

  if (binding.allowWpl) {
    lines.push('*Modul Progres Kerja (WPL):*');
    lines.push(`• \`${p}lapor\` — Lapor progres pekerjaan baru`);
    lines.push(`• \`${p}lanjut\` — Lanjutkan pekerjaan terbuka (WI-xxxx)`);
    lines.push(`• \`${p}rekap [gedung]\` — Ringkasan progres gedung`);
    lines.push('');
  }

  lines.push('*Perintah Global:*');
  if (input.channel === 'telegram') {
    if (binding.role === 'admin') {
      lines.push('• `/admin` — Panel kontrol admin & persetujuan operator');
    }
    lines.push(`• \`${p}menu\` · \`${p}logs\` · \`${p}faq\` · \`${p}batal\` · \`${p}status\` · \`${p}help\``);
  } else {
    lines.push(`• \`${p}menu\` · \`${p}batal\` · \`${p}status\` · \`${p}help\``);
  }
  return lines.join('\n');
}

export function renderHelpView(input: {
  binding: BotOperatorBinding;
  channel?: BotChannel | undefined;
}): string {
  const { binding } = input;
  const p = cmdPrefix(input.channel);
  const lines: string[] = [
    `*Panduan Cepat Bot* (${binding.operatorName})`,
    '',
    `1. Ketik \`${p}batal\` atau \`${p}menu\` kapan saja untuk keluar dari wizard.`,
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
  binding: BotOperatorBinding;
  opnameHealthy: boolean;
  wplHealthy: boolean;
  activeSession: { module: string; step: string } | null;
  channel?: BotChannel | undefined;
}): string {
  const channel = input.channel ?? input.binding.channel ?? 'whatsapp';
  const modules: string[] = [];
  if (input.binding.allowOpname) modules.push('Opname');
  if (input.binding.allowWpl) modules.push('WPL');

  const identityLine =
    channel === 'telegram'
      ? `Telegram : ${input.binding.telegramUserId || '-'}${input.binding.telegramUsername ? ` (@${input.binding.telegramUsername})` : ''}`
      : `Nomor WA : ${input.binding.phoneE164}`;

  const lines = [
    '*Status Akun & Koneksi*',
    `Operator : ${input.binding.operatorName}`,
    identityLine,
    `Role     : ${input.binding.role}`,
    `Izin     : ${modules.length > 0 ? modules.join(', ') : 'Tidak ada'}`,
    `GAS Opname: ${input.opnameHealthy ? 'Terhubung' : 'Gangguan'}`,
    `GAS WPL   : ${input.wplHealthy ? 'Terhubung' : 'Gangguan'}`,
    `Wizard    : ${input.activeSession ? `${input.activeSession.module} (${input.activeSession.step})` : 'Tidak ada (IDLE)'}`
  ];

  return lines.join('\n');
}

export function renderUnauthorizedView(input: {
  channel?: BotChannel | undefined;
  rawFrom: string;
  resolvedPhone: string | null;
  fromLid: string | null;
  telegramUserId?: string | undefined;
  telegramUsername?: string | undefined;
}): string {
  if (input.channel === 'telegram') {
    const idText = input.telegramUserId || input.rawFrom.replace(/^tg:/, '');
    const unameText = input.telegramUsername ? ` (@${input.telegramUsername})` : '';
    return [
      '⛔ *Akses Telegram Belum Diotorisasi*',
      `ID Telegram Anda: *${idText}*${unameText}`,
      '',
      'Permintaan Anda sudah dicatat ke antrean Admin. Hubungi Admin untuk menyetujui akun Anda di menu *Admin ▸ Binding Telegram*.'
    ].join('\n');
  }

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

export function renderCancelView(
  hadSession: boolean,
  channel: BotChannel = 'whatsapp'
): string {
  const p = cmdPrefix(channel);
  return hadSession
    ? `Sesi wizard aktif dibatalkan. Kembali ke mode awal. Ketik \`${p}menu\` untuk daftar perintah.`
    : `Tidak ada sesi aktif. Ketik \`${p}menu\` untuk melihat daftar perintah.`;
}

export function renderPermissionDeniedView(moduleName: 'Stock Opname' | 'WPL Progress'): string {
  return `⛔ Akun Anda belum memiliki izin akses modul *${moduleName}*. Hubungi Admin untuk mengaktifkannya.`;
}
