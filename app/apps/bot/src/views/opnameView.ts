import {
  OpnameAddResult,
  OpnameApplyResult,
  OpnameItem,
  OpnameSetBadResult
} from '@app/shared';

function formatStatusLabel(item: OpnameItem): string {
  if (item.statusLabel) return item.statusLabel;
  if (item.status === 'good') return 'Tersedia';
  if (item.status === 'low') return 'Menipis';
  if (item.status === 'empty') return 'Kosong';
  return 'Rusak';
}

export function renderOpnameSearchView(input: {
  query: string;
  items: OpnameItem[];
  maxShown?: number | undefined;
}): string {
  const shown = input.items.slice(0, input.maxShown ?? 10);
  if (shown.length === 0) {
    return [
      `🔎 Tidak ditemukan barang untuk *"${input.query}"*.`,
      'Coba kata kunci lain, atau ketik `!tambah` untuk mendaftarkan barang baru, atau `!batal`.'
    ].join('\n');
  }

  const lines: string[] = [`🔎 Ditemukan ${shown.length} barang untuk *"${input.query}"*:`];
  shown.forEach((item, idx) => {
    lines.push(`${idx + 1}. [${item.id}] ${item.spesification}`);
    lines.push(`   Rak: ${item.lokasi} · Stok: ${item.qty} ${item.uom} (${formatStatusLabel(item)})`);
  });
  lines.push('');
  lines.push(`Balas angka *(1-${shown.length})* untuk memilih, atau \`!batal\`.`);
  return lines.join('\n');
}

export function renderOpnameActionPromptView(input: { item: OpnameItem }): string {
  const { item } = input;
  return [
    `📦 *[${item.id}] ${item.spesification}*`,
    `Rak: ${item.lokasi} · Kode: ${item.kodeMaterial || '-'} · Stok saat ini: *${item.qty} ${item.uom}* (${formatStatusLabel(item)})`,
    '',
    'Ketik perubahan stok:',
    '• `"+5"` untuk tambah 5 masuk',
    '• `"-2"` untuk kurang 2 keluar',
    '• `"10"` untuk set stok fisik menjadi 10',
    '• `"rusak"` / `"normal"` untuk ubah status',
    '(Opsional tambahkan catatan setelah koma, mis. `+5, Kiriman vendor`, atau `!batal`)'
  ].join('\n');
}

export function renderOpnameConfirmView(input: {
  item: OpnameItem;
  actionLabel: string;
  beforeQty: number;
  afterQty: number;
  clamped?: boolean | undefined;
  note?: string | undefined;
  operatorName: string;
}): string {
  const lines = [
    '📝 *Konfirmasi Mutasi Stok:*',
    `Item     : [${input.item.id}] ${input.item.spesification}`,
    `Aksi     : ${input.actionLabel}`,
    `Stok Skr : ${input.beforeQty} ${input.item.uom} → Perkiraan *${input.afterQty} ${input.item.uom}*`,
    ...(input.clamped ? ['⚠️ Catatan: pengurangan melebihi stok, otomatis dibatasi ke 0.'] : []),
    ...(input.note ? [`Catatan  : ${input.note}`] : []),
    `Petugas  : ${input.operatorName}`,
    '',
    'Kirim *foto bukti* (opsional) atau balas *YA* untuk simpan, *!batal* untuk batal.'
  ];
  return lines.join('\n');
}

export function renderOpnameBadConfirmView(input: {
  item: OpnameItem;
  bad: boolean;
  operatorName: string;
}): string {
  return [
    '📝 *Konfirmasi Ubah Status Barang:*',
    `Item    : [${input.item.id}] ${input.item.spesification}`,
    `Status  : ${input.bad ? 'Tandai *RUSAK (Bad)*' : 'Kembalikan ke *NORMAL*'}`,
    `Petugas : ${input.operatorName}`,
    '',
    'Balas *YA* untuk simpan atau *!batal* untuk batal.'
  ].join('\n');
}

export function renderOpnameResultView(input: { result: OpnameApplyResult }): string {
  const { result } = input;
  const sign = result.delta > 0 ? `+${result.delta}` : String(result.delta);
  const lines = [
    '✅ *Tersimpan ke OpName Sheet!*',
    `Item   : [${result.item.id}] ${result.item.spesification}`,
    `Sebelum: ${result.beforeQty} ${result.item.uom} → Sesudah: *${result.afterQty} ${result.item.uom}* (${sign})`,
    `Status : ${formatStatusLabel(result.item)}`,
    `Txn ID : ${result.txnId}`
  ];
  if (result.warning) {
    lines.push(`⚠️ ${result.warning}`);
  }
  if (result.photoWarning) {
    lines.push(`⚠️ Foto: ${result.photoWarning}`);
  }
  return lines.join('\n');
}

export function renderOpnameBadResultView(input: { result: OpnameSetBadResult }): string {
  return [
    '✅ *Status Item Diperbarui*',
    `Item  : [${input.result.item.id}] ${input.result.item.spesification}`,
    `Info  : ${input.result.message}`
  ].join('\n');
}

export function renderOpnameAddPromptView(input: {
  step: 'LOKASI' | 'SPEC' | 'KODE' | 'QTY' | 'UOM' | 'NOTE_PHOTO';
}): string {
  switch (input.step) {
    case 'LOKASI':
      return '➕ *Tambah Item Baru (1/6)*\nMasukkan *Lokasi / Rak* (contoh: `R-A2`), atau `!batal`:';
    case 'SPEC':
      return '➕ *Tambah Item Baru (2/6)*\nMasukkan *Spesifikasi / Nama Barang* (contoh: `MCB ABB S201 C16`):';
    case 'KODE':
      return '➕ *Tambah Item Baru (3/6)*\nMasukkan *Kode Material* (balas `-` jika tidak ada):';
    case 'QTY':
      return '➕ *Tambah Item Baru (4/6)*\nMasukkan *Qty Awal* (angka >= 0, contoh: `12`):';
    case 'UOM':
      return '➕ *Tambah Item Baru (5/6)*\nMasukkan *Satuan / UoM* (balas `-` untuk default `Pcs`):';
    case 'NOTE_PHOTO':
      return '➕ *Tambah Item Baru (6/6)*\nKirim *foto barang* atau ketik *catatan* (balas `-` untuk lewati):';
  }
}

export function renderOpnameAddConfirmView(input: {
  lokasi: string;
  spesification: string;
  kodeMaterial: string;
  qty: number;
  uom: string;
  description: string;
  hasPhoto: boolean;
  operatorName: string;
}): string {
  return [
    '📝 *Konfirmasi Item Baru:*',
    `Lokasi    : ${input.lokasi}`,
    `Nama      : ${input.spesification}`,
    `Kode Mat. : ${input.kodeMaterial || '-'}`,
    `Qty Awal  : ${input.qty} ${input.uom || 'Pcs'}`,
    `Catatan   : ${input.description || '-'}`,
    `Foto      : ${input.hasPhoto ? 'Terlampir' : 'Tidak ada'}`,
    `Petugas   : ${input.operatorName}`,
    '',
    'Balas *YA* untuk simpan atau *!batal* untuk batal.'
  ].join('\n');
}

export function renderOpnameAddResultView(input: { result: OpnameAddResult }): string {
  const lines = [
    '✅ *Item Baru Tersimpan ke OpName Sheet!*',
    `ID     : *${input.result.item.id}*`,
    `Nama   : ${input.result.item.spesification}`,
    `Lokasi : ${input.result.item.lokasi}`,
    `Stok   : ${input.result.item.qty} ${input.result.item.uom}`,
    `Txn ID : ${input.result.txnId}`
  ];
  if (input.result.photoWarning) {
    lines.push(`⚠️ Foto: ${input.result.photoWarning}`);
  }
  return lines.join('\n');
}

export function renderBarcodeScanResultView(input: {
  strategy: 'barcode' | 'ocr' | 'none';
  query: string;
  items: OpnameItem[];
}): string {
  if (input.strategy === 'none') {
    return [
      '📷 Tidak terbaca barcode atau teks yang jelas dari foto.',
      'Ketik `!cari <nama/id barang>` untuk mencari manual, atau kirim ulang foto lebih jelas.'
    ].join('\n');
  }

  const header =
    input.strategy === 'barcode'
      ? `📷 Barcode terdecode: *${input.query}*`
      : `📷 Teks OCR terdeteksi: *${input.query}*`;

  return `${header}\n\n${renderOpnameSearchView({ query: input.query, items: input.items })}`;
}
