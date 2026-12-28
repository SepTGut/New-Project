import { BotChannel, FaqSearchResult } from '@app/shared';

export function renderFaqPromptView(channel: BotChannel = 'whatsapp'): string {
  const p = channel === 'telegram' ? '/' : '!';
  return [
    `💡 *Tanya SOP & Status Pengadaan Material (${p}faq)*`,
    '',
    'Ketik kata kunci setelah perintah:',
    `• \`${p}faq lapor\` — panduan mengisi laporan progres WPL`,
    `• \`${p}faq opname\` — panduan cek stok & mutasi barang`,
    `• \`${p}faq 4 way dos\` — cek PR, PO, & status kedatangan material`,
    `• \`${p}faq kabel NYY\` — cek material pengadaan per spesifikasi/gedung`,
    '',
    `_Perintah ${p}faq aman dipakai kapan saja tanpa membatalkan sesi aktif Anda._`
  ].join('\n');
}

export function renderFaqResultView(
  result: FaqSearchResult,
  channel: BotChannel = 'whatsapp'
): string {
  const p = channel === 'telegram' ? '/' : '!';
  const { query, sop, procurement } = result;
  if (sop.length === 0 && procurement.length === 0) {
    return [
      `❌ Tidak ditemukan SOP maupun material pengadaan untuk *"${query}"*.`,
      `Coba kata kunci lebih singkat (mis. \`${p}faq lapor\` atau \`${p}faq 4 way dos\`).`
    ].join('\n');
  }

  const lines: string[] = [`💡 *Hasil FAQ & Pengadaan untuk "${query}"*`, ''];

  if (sop.length > 0) {
    lines.push('*📘 Panduan SOP:*');
    sop.forEach((item, idx) => {
      lines.push(`${idx + 1}. ❓ *${item.question}*`);
      lines.push(`   💬 ${item.answer}`);
    });
    lines.push('');
  }

  if (procurement.length > 0) {
    lines.push('*📦 Status Pengadaan Material (PR / PO):*');
    procurement.forEach((item, idx) => {
      const title = item.description || item.specTech || item.kodeMaterial || 'Material';
      const area = item.bangunan || 'Semua Area';
      const qtyText = item.qtyBom !== null ? `${item.qtyBom} ${item.unit}`.trim() : '-';
      lines.push(`${idx + 1}. *[${area}] ${title}*`);
      lines.push(
        `   Kode: \`${item.kodeMaterial || '-'}\` · Qty BOM: *${qtyText}*`
      );
      if (item.specTech && item.specTech !== item.description) {
        lines.push(`   Spek: ${item.specTech}`);
      }
      lines.push(
        `   PO: *${item.statusPo || '-'}*${item.nomorPo ? ` (${item.nomorPo})` : ''} · Kedatangan: *${item.statusKedatangan || '-'}*${item.targetEta ? ` · ETA: ${item.targetEta}` : ''}`
      );
    });
  }

  return lines.join('\n').trim();
}
