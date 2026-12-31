import {
  WplBuildingRekap,
  WplMasterPoint,
  WplReportSubmitResult,
  WplWorkItem,
  formatProgress
} from '@app/shared';

export function renderWplGedungListView(input: { buildings: string[] }): string {
  const lines: string[] = ['🏗️ *Lapor Progres WPL (1/9) — Pilih Gedung / Workshop:*'];
  input.buildings.forEach((b, idx) => {
    lines.push(`${idx + 1}. ${b}`);
  });
  lines.push('');
  lines.push('Balas *angka* pilihan atau ketik *nama gedung* untuk menyaring (ketik `!batal` untuk batal).');
  return lines.join('\n');
}

export function renderWplSubListView(input: { gedung: string; subJobs: string[] }): string {
  const lines: string[] = [
    `🏗️ *Lapor Progres WPL (2/9) — Sub Pekerjaan*`,
    `Gedung: *${input.gedung}*`,
    ''
  ];
  input.subJobs.forEach((sub, idx) => {
    lines.push(`${idx + 1}. ${sub}`);
  });
  lines.push('');
  lines.push('Balas *angka* pilihan atau `!batal`.');
  return lines.join('\n');
}

export function renderWplTitikListView(input: {
  gedung: string;
  sub: string;
  points: WplMasterPoint[];
  totalAvailable: number;
  filterQuery?: string | undefined;
}): string {
  const shown = input.points.slice(0, 15);
  const lines: string[] = [
    `📍 *Lapor Progres WPL (3/9) — Pilih Titik Lokasi*`,
    `${input.gedung} · ${input.sub}`,
    ...(input.filterQuery ? [`Filter: "${input.filterQuery}" (${shown.length} hasil)`] : []),
    ''
  ];

  shown.forEach((pt, idx) => {
    const targetSuffix =
      pt.target !== null && pt.target > 0
        ? ` (Target: ${pt.target} ${pt.satuan || 'unit'})`
        : '';
    lines.push(`${idx + 1}. [${pt.id}] ${pt.titik}${targetSuffix}`);
  });

  if (input.totalAvailable > shown.length) {
    lines.push(`\n_(Menampilkan ${shown.length} dari ${input.totalAvailable} titik. Ketik kata kunci untuk menyaring daftar.)_`);
  }

  lines.push('');
  lines.push('Balas *angka* titik, ketik *kata kunci* filter, atau `!batal`.');
  return lines.join('\n');
}

export function renderWplPekerjaanPromptView(input: { point: WplMasterPoint }): string {
  return [
    `🔧 *Lapor Progres WPL (4/9) — Uraian Pekerjaan*`,
    `Titik: *[${input.point.id}] ${input.point.titik}*`,
    '',
    `Ketik uraian pekerjaan hari ini, atau balas \`lanjut\` / \`-\` untuk memakai nama titik.`
  ].join('\n');
}

export function renderWplProgresPromptView(input: {
  point?: WplMasterPoint | undefined;
  job?: WplWorkItem | undefined;
}): string {
  const lines: string[] = ['📊 *Lapor Progres WPL (5/9) — Input Progres*'];
  if (input.job) {
    lines.push(`Melanjutkan: *${input.job.idPekerjaan}* (${input.job.pekerjaan})`);
    lines.push(`Progres terakhir: *${formatProgress(input.job.progres)}*`);
  } else if (input.point) {
    lines.push(`Titik: *[${input.point.id}] ${input.point.titik}*`);
  }

  lines.push('');
  lines.push('Ketik angka persen `0..100` (contoh: `75`).');
  if (input.point?.target !== null && input.point?.target !== undefined && input.point.target > 0) {
    lines.push(
      `Atau ketik \`vol <jumlah>\` (mis. \`vol 3\`) untuk otomatis hitung dari Target *${input.point.target} ${input.point.satuan || 'unit'}*.`
    );
  }
  return lines.join('\n');
}

export function renderWplStatusPromptView(input: { progres: number }): string {
  return [
    `📋 *Lapor Progres WPL (6/9) — Status Harian & Pekerjaan*`,
    `Progres: *${formatProgress(input.progres)}*`,
    '',
    'Balas angka pilihan:',
    '1. Open / InProgress',
    '2. Closed / InProgress',
    '3. Closed / Selesai (100%)',
    '4. Closed / Ditunda'
  ].join('\n');
}

export function renderWplKeteranganPromptView(): string {
  return [
    '📝 *Lapor Progres WPL (7/9) — Kendala / Keterangan*',
    'Ketik catatan lapangan atau balas `-` jika tidak ada kendala.'
  ].join('\n');
}

export function renderWplFotoPromptView(input: {
  hasMulai: boolean;
  hasSelesai: boolean;
}): string {
  const statusLine = `Foto tercatat: Mulai=${input.hasMulai ? '✅' : '⏳'} · Selesai=${input.hasSelesai ? '✅' : '⏳'}`;
  return [
    '📷 *Lapor Progres WPL (8/9) — Foto Bukti Kerja*',
    statusLine,
    '',
    'Kirim 1–2 foto (Foto Mulai lalu Foto Selesai), atau ketik `selesai` / `lewati` untuk lanjut ke konfirmasi.'
  ].join('\n');
}

export function renderWplConfirmView(input: {
  idPekerjaan: string;
  lokasi: string;
  gedung: string;
  sub: string;
  pekerjaan: string;
  progres: number;
  statusPerday: string;
  jobStatus: string;
  keterangan: string;
  hasFotoMulai: boolean;
  hasFotoSelesai: boolean;
  operatorName: string;
}): string {
  return [
    '📝 *Konfirmasi Laporan Progres WPL (9/9):*',
    `ID Kerja  : ${input.idPekerjaan || '(Pekerjaan Baru)'}`,
    `Lokasi    : [${input.lokasi}] ${input.gedung} · ${input.sub}`,
    `Pekerjaan : ${input.pekerjaan}`,
    `Progres   : *${formatProgress(input.progres)}*`,
    `Status    : ${input.statusPerday} / ${input.jobStatus}`,
    `Catatan   : ${input.keterangan || '-'}`,
    `Foto      : Mulai=${input.hasFotoMulai ? 'Ya' : 'Tidak'} · Selesai=${input.hasFotoSelesai ? 'Ya' : 'Tidak'}`,
    `Teknisi   : ${input.operatorName}`,
    '',
    'Balas *YA* untuk simpan ke WaBot Sheet, atau *!batal* untuk batal.'
  ].join('\n');
}

export function renderWplSubmitSuccessView(input: { result: WplReportSubmitResult }): string {
  const r = input.result;
  const lines = [
    '✅ *Laporan WPL Tersimpan!*',
    `ID Laporan  : #${r.idLaporan}`,
    `ID Pekerjaan: *${r.idPekerjaan}*`,
    `Progres     : ${formatProgress(r.progres)}`,
    `Foto Mulai  : ${r.fotoMulaiTersimpan ? 'Tersimpan di Drive' : 'Tidak ada'}`,
    `Foto Selesai: ${r.fotoSelesaiTersimpan ? 'Tersimpan di Drive' : 'Tidak ada'}`
  ];
  if (r.warnings && r.warnings.length > 0) {
    lines.push(`⚠️ Peringatan: ${r.warnings.join('; ')}`);
  }
  return lines.join('\n');
}

export function renderWplOpenJobsView(input: { jobs: WplWorkItem[] }): string {
  if (input.jobs.length === 0) {
    return '📭 Belum ada pekerjaan terbuka (`_Pekerjaan`). Gunakan `!lapor` untuk membuat laporan pekerjaan baru.';
  }

  const shown = input.jobs.slice(0, 15);
  const lines: string[] = ['🔄 *Daftar Pekerjaan Terbuka (`!lanjut`):*'];
  shown.forEach((job, idx) => {
    lines.push(
      `${idx + 1}. *[${job.idPekerjaan}]* ${job.pekerjaan} (${job.bangunan} · ${job.job}) — ${formatProgress(job.progres)} (${job.status})`
    );
  });
  lines.push('');
  lines.push(`Balas angka *(1-${shown.length})* untuk melanjutkan, atau \`!batal\`.`);
  return lines.join('\n');
}

export function renderWplRekapView(input: {
  rows: WplBuildingRekap[];
  filterGedung?: string | undefined;
}): string {
  const rows = input.rows;
  if (rows.length === 0) {
    return input.filterGedung
      ? `📊 Tidak ditemukan data rekap untuk gedung *"${input.filterGedung}"*.`
      : '📊 Belum ada data rekap gedung di WPL.';
  }

  const lines: string[] = [
    input.filterGedung
      ? `📊 *Rekap Progres WPL — Filter "${input.filterGedung}":*`
      : '📊 *Rekap Progres WPL per Gedung:*'
  ];

  rows.slice(0, 20).forEach((r) => {
    lines.push(
      `• *${r.gedung}*: ${r.titikDilaporkan}/${r.totalTitik} titik · ${r.laporan} laporan · Avg terbaru: *${formatProgress(r.latestProgresAvg)}*`
    );
  });

  return lines.join('\n');
}
