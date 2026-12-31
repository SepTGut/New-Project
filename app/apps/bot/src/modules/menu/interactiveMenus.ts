import {
  OpnameListData,
  OpnameLogsData,
  WplBootstrapData,
  WplReportRow,
  WplWorkItem
} from '@app/shared';
import {
  buildCancelKeyboard,
  buildFaqSubMenuKeyboard,
  buildMainMenuKeyboard,
  buildStockAlertItemsKeyboard,
  buildStockLogsKeyboard,
  buildStockSubMenuKeyboard,
  buildWplListNavKeyboard,
  buildWplRekapBuildingsKeyboard,
  buildWplSubMenuKeyboard
} from '../../views/keyboards.js';
import { renderPermissionDeniedView } from '../../views/menuView.js';
import { BotFlowContext } from '../flowContext.js';

const INTERACTIVE_MENU_COMMANDS = new Set([
  'menu:stock',
  'menu:wpl',
  'menu:faq',
  'stock:low',
  'stock:bad',
  'stock:logs',
  'stock:scan',
  'wpl:rekap_pick',
  'wpl:jobs_all',
  'wpl:recent',
  'faq:proc',
  '/logs',
  '!logs'
]);

export function isInteractiveMenuCommand(rawText: string): boolean {
  const head = rawText.trim().split(/\s+/)[0]?.toLowerCase().split('@')[0] ?? '';
  return INTERACTIVE_MENU_COMMANDS.has(head);
}

function cmdPrefix(ctx: BotFlowContext): string {
  return (ctx.envelope.channel ?? 'whatsapp') === 'telegram' ? '/' : '!';
}

export async function handleInteractiveMenuAction(
  ctx: BotFlowContext,
  rawText: string
): Promise<boolean> {
  const key = rawText.trim().split(/\s+/)[0]?.toLowerCase().split('@')[0] ?? '';
  if (!INTERACTIVE_MENU_COMMANDS.has(key)) {
    return false;
  }

  const p = cmdPrefix(ctx);

  // ── Stock Opname Sub-Menu ──────────────────────────────────────────────────
  if (key === 'menu:stock' || key.startsWith('stock:') || key === '/logs' || key === '!logs') {
    if (!ctx.binding.allowOpname) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderPermissionDeniedView('Stock Opname'),
        { buttons: buildMainMenuKeyboard(ctx.binding, ctx.miniAppUrl) }
      );
      return true;
    }

    if (key === 'menu:stock') {
      const canAdd = ctx.binding.role === 'admin' || ctx.binding.role === 'gudang';
      const lines = [
        '📦 *Sub-Menu Stock Opname*',
        `Operator: *${ctx.binding.operatorName}* (${ctx.binding.role})`,
        '',
        'Pilih fitur opname di bawah atau ketik perintah langsung:',
        `• \`${p}opname\` — Hitung / mutasi stok barang`,
        `• \`${p}cari <kata>\` — Cari material by nama/kode/ID`,
        ...(canAdd ? [`• \`${p}tambah\` — Registrasi item baru ke sheet`] : []),
        `• \`${p}logs\` — Lihat 10 riwayat mutasi terakhir`
      ];
      await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
        buttons: buildStockSubMenuKeyboard(ctx.binding, ctx.miniAppUrl)
      });
      return true;
    }

    if (key === 'stock:scan') {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        [
          '📷 *Scan Barcode / Foto Label Material*',
          '',
          'Kirim foto label rak, QR code, atau barcode langsung ke chat ini.',
          'Bot akan membaca kode/nama material secara otomatis dan menampilkan opsi opname cepat.'
        ].join('\n'),
        { buttons: buildCancelKeyboard() }
      );
      return true;
    }

    if (key === 'stock:low' || key === 'stock:bad') {
      const listRes = await ctx.apiClient.callOpname<OpnameListData>('list', {});
      if (!listRes.ok || !listRes.data) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `❌ Gagal mengambil daftar stok: ${listRes.error?.message ?? 'Layanan Opname tidak merespons.'}`,
          { buttons: buildStockSubMenuKeyboard(ctx.binding, ctx.miniAppUrl) }
        );
        return true;
      }

      const items = listRes.data.items;
      if (key === 'stock:low') {
        const lowItems = items
          .filter((item) => {
            const st = item.status.toLowerCase();
            return st === 'low' || st === 'empty' || item.qty <= 5;
          })
          .sort((a, b) => a.qty - b.qty);

        if (lowItems.length === 0) {
          await ctx.transport.sendText(
            ctx.envelope.rawFrom,
            `✅ *Tidak ada stok menipis/habis* dari total ${listRes.data.total} item.`,
            { buttons: buildStockSubMenuKeyboard(ctx.binding, ctx.miniAppUrl) }
          );
          return true;
        }

        const lines = [
          `📉 *Daftar Stok Menipis / Habis (${lowItems.length} item)*`,
          '_Ketuk item di bawah untuk langsung opname/restock:_',
          ''
        ];
        lowItems.slice(0, 15).forEach((item, idx) => {
          lines.push(
            `${idx + 1}. \`[${item.id}]\` *${item.spesification}* — *${item.qty} ${item.uom}* (${item.lokasi || '-'})`
          );
        });
        await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
          buttons: buildStockAlertItemsKeyboard(lowItems, 'stock:low')
        });
        return true;
      }

      const badItems = items.filter((item) => item.status.toLowerCase() === 'bad');
      if (badItems.length === 0) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `✅ *Tidak ada barang berstatus rusak (BAD)* dari total ${listRes.data.total} item.`,
          { buttons: buildStockSubMenuKeyboard(ctx.binding, ctx.miniAppUrl) }
        );
        return true;
      }

      const lines = [
        `⚠️ *Daftar Barang Rusak / BAD (${badItems.length} item)*`,
        '_Ketuk item di bawah untuk update status atau mutasi:_',
        ''
      ];
      badItems.slice(0, 15).forEach((item, idx) => {
        lines.push(
          `${idx + 1}. \`[${item.id}]\` *${item.spesification}* — *${item.qty} ${item.uom}* (${item.lokasi || '-'})`
        );
      });
      await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
        buttons: buildStockAlertItemsKeyboard(badItems, 'stock:bad')
      });
      return true;
    }

    // stock:logs or /logs
    const logsRes = await ctx.apiClient.callOpname<OpnameLogsData>('logs', { limit: 10 });
    if (!logsRes.ok || !logsRes.data) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `❌ Gagal mengambil riwayat mutasi: ${logsRes.error?.message ?? 'Layanan Opname tidak merespons.'}`,
        { buttons: buildStockSubMenuKeyboard(ctx.binding, ctx.miniAppUrl) }
      );
      return true;
    }

    const entries = logsRes.data.entries.slice(0, 10);
    if (entries.length === 0) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        '📜 Belum ada catatan mutasi stok di OpName Logs.',
        { buttons: buildStockLogsKeyboard() }
      );
      return true;
    }

    const lines = [`📜 *10 Mutasi Stok Terakhir* (total ${logsRes.data.total})`, ''];
    entries.forEach((entry, idx) => {
      const qtyTxt = entry.qty !== null ? `${entry.qty} ${entry.uom}`.trim() : '-';
      lines.push(
        `${idx + 1}. \`[${entry.id}]\` *${entry.spesification || entry.kodeMaterial || '-'}*`
      );
      lines.push(
        `   ${entry.change || '-'} → Stok: *${qtyTxt}* · Oleh: ${entry.by || '-'} (${entry.changeUpdate || '-'})`
      );
    });
    await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
      buttons: buildStockLogsKeyboard()
    });
    return true;
  }

  // ── WPL Progress Sub-Menu ──────────────────────────────────────────────────
  if (key === 'menu:wpl' || key.startsWith('wpl:')) {
    if (!ctx.binding.allowWpl) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderPermissionDeniedView('WPL Progress'),
        { buttons: buildMainMenuKeyboard(ctx.binding, ctx.miniAppUrl) }
      );
      return true;
    }

    if (key === 'menu:wpl') {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        [
          '🏗️ *Sub-Menu Progres Kerja (WPL)*',
          `Operator: *${ctx.binding.operatorName}* (${ctx.binding.role})`,
          '',
          'Pilih aksi di bawah untuk lapor baru, lanjut WI terbuka, atau pantau progres gedung:'
        ].join('\n'),
        { buttons: buildWplSubMenuKeyboard(ctx.miniAppUrl) }
      );
      return true;
    }

    if (key === 'wpl:rekap_pick') {
      const bootRes = await ctx.apiClient.callWpl<WplBootstrapData>('bootstrap', {});
      if (!bootRes.ok || !bootRes.data) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `❌ Gagal memuat daftar gedung WPL: ${bootRes.error?.message ?? 'Error WPL.'}`,
          { buttons: buildWplSubMenuKeyboard(ctx.miniAppUrl) }
        );
        return true;
      }

      const gedungList = bootRes.data.gedung ?? [];
      if (gedungList.length === 0) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          'Belum ada daftar gedung pada Master WPL.',
          { buttons: buildWplSubMenuKeyboard(ctx.miniAppUrl) }
        );
        return true;
      }

      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        '🏢 *Pilih Gedung untuk Melihat Rekap Progres:*',
        { buttons: buildWplRekapBuildingsKeyboard(gedungList) }
      );
      return true;
    }

    if (key === 'wpl:jobs_all') {
      const jobsRes = await ctx.apiClient.callWpl<WplWorkItem[]>('jobs.list', { onlyOpen: false });
      if (!jobsRes.ok || !jobsRes.data) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `❌ Gagal memuat daftar WI: ${jobsRes.error?.message ?? 'Error WPL.'}`,
          { buttons: buildWplSubMenuKeyboard(ctx.miniAppUrl) }
        );
        return true;
      }

      const jobs = jobsRes.data.slice(0, 15);
      if (jobs.length === 0) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          '📋 Belum ada data Work Item (WI) WPL.',
          { buttons: buildWplListNavKeyboard({ text: '🏗️ Buat Laporan Baru', data: '/lapor' }) }
        );
        return true;
      }

      const lines = [`📋 *Daftar Pekerjaan WPL (${jobsRes.data.length} total, tampil ${jobs.length})*`, ''];
      jobs.forEach((j, idx) => {
        lines.push(
          `${idx + 1}. \`${j.idPekerjaan}\` *${j.pekerjaan}* (${j.bangunan})`
        );
        lines.push(`   Status: *${j.status}* · Progres: *${j.progres ?? 0}%* · Laporan: ${j.totalLaporan}`);
      });
      await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
        buttons: buildWplListNavKeyboard({ text: '🔄 Lanjut WI Terbuka', data: '/lanjut' })
      });
      return true;
    }

    // wpl:recent
    const recentRes = await ctx.apiClient.callWpl<WplReportRow[]>('report.recent', { limit: 10 });
    if (!recentRes.ok || !recentRes.data) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `❌ Gagal memuat laporan WPL terbaru: ${recentRes.error?.message ?? 'Error WPL.'}`,
        { buttons: buildWplSubMenuKeyboard(ctx.miniAppUrl) }
      );
      return true;
    }

    const rows = recentRes.data.slice(0, 10);
    if (rows.length === 0) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        '🕒 Belum ada laporan harian WPL yang tercatat.',
        { buttons: buildWplListNavKeyboard({ text: '🏗️ Buat Laporan Baru', data: '/lapor' }) }
      );
      return true;
    }

    const lines = [`🕒 *10 Laporan WPL Terbaru*`, ''];
    rows.forEach((r, idx) => {
      lines.push(
        `${idx + 1}. *[${r.bangunan || '-'}] ${r.pekerjaan || r.lokasi}* — *${r.progres ?? 0}%*`
      );
      lines.push(
        `   ${r.statusPerday}/${r.jobStatus} · Oleh: ${r.user || '-'} · ${r.tanggal || '-'}`
      );
    });
    await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
      buttons: buildWplListNavKeyboard({ text: '🏗️ Lapor Progres Baru', data: '/lapor' })
    });
    return true;
  }

  // ── FAQ & Procurement Sub-Menu ─────────────────────────────────────────────
  if (key === 'menu:faq') {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      [
        '💡 *Pusat Bantuan SOP & Tracking Pengadaan Material*',
        '',
        'Pilih topik cepat di bawah, atau ketik perintah:',
        `• \`${p}faq <kata kunci>\` (misal \`${p}faq 4 way dos\` atau \`${p}faq kabel NYY\`)`
      ].join('\n'),
      { buttons: buildFaqSubMenuKeyboard(ctx.miniAppUrl) }
    );
    return true;
  }

  // faq:proc
  const procRes = await ctx.apiClient.searchFaq('', 8);
  if (!procRes.ok || !procRes.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal mengambil data pengadaan: ${procRes.error?.message ?? 'Layanan tidak tersedia.'}`,
      { buttons: buildFaqSubMenuKeyboard(ctx.miniAppUrl) }
    );
    return true;
  }

  const procItems = procRes.data.procurement.slice(0, 8);
  if (procItems.length === 0) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      '🚚 Belum ada data tracking pengadaan material yang diimpor ke database. Admin dapat mengimpor CSV/Excel di panel web `/admin`.',
      { buttons: buildFaqSubMenuKeyboard(ctx.miniAppUrl) }
    );
    return true;
  }

  const lines = [
    `🚚 *Tracking Pengadaan Material* (total ${procRes.data.totalProcurement} item, tampil ${procItems.length})`,
    ''
  ];
  procItems.forEach((item, idx) => {
    const title = item.description || item.specTech || item.kodeMaterial || 'Material';
    lines.push(`${idx + 1}. *[${item.bangunan || '-'}] ${title}* (\`${item.kodeMaterial || '-'}\`)`);
    lines.push(
      `   PO: *${item.statusPo || '-'}*${item.nomorPo ? ` (${item.nomorPo})` : ''} · Kedatangan: *${item.statusKedatangan || '-'}*${item.targetEta ? ` · ETA: ${item.targetEta}` : ''}`
    );
  });
  lines.push('');
  lines.push(`_Cari material spesifik dengan mengetik \`${p}faq <nama/kode>\`._`);

  await ctx.transport.sendText(ctx.envelope.rawFrom, lines.join('\n'), {
    buttons: buildFaqSubMenuKeyboard(ctx.miniAppUrl)
  });
  return true;
}
