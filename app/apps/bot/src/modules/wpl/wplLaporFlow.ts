import {
  WplBootstrapData,
  WplJobStatus,
  WplMasterPoint,
  WplReportSubmitResult,
  WplStatusPerday,
  WplVolumeCalcResult,
  WplWorkItem,
  collapseWhitespace,
  computeVolumePercent,
  normalizeProgress
} from '@app/shared';
import { WizardSession } from '../../apiClient.js';
import { compressPhotoForGas } from '../../media/compressImage.js';
import { buildBotTxnId } from '../../transport/interface.js';
import {
  renderWplConfirmView,
  renderWplFotoPromptView,
  renderWplGedungListView,
  renderWplKeteranganPromptView,
  renderWplPekerjaanPromptView,
  renderWplProgresPromptView,
  renderWplStatusPromptView,
  renderWplSubListView,
  renderWplSubmitSuccessView,
  renderWplTitikListView
} from '../../views/wplView.js';
import { BotFlowContext } from '../flowContext.js';
import {
  buildCancelKeyboard,
  buildConfirmKeyboard,
  buildDoneKeyboard,
  buildSkipOrCancelKeyboard,
  buildWplBuildingsKeyboard,
  buildWplProgresKeyboard,
  buildWplStatusKeyboard,
  buildWplSubJobsKeyboard,
  buildWplTitikKeyboard
} from '../../views/keyboards.js';

export async function startWplLapor(ctx: BotFlowContext): Promise<void> {
  const res = await ctx.apiClient.callWpl<WplBootstrapData>('bootstrap', {});
  if (!res.ok || !res.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal memuat data Master WPL: ${res.error?.message ?? 'Server WPL tidak merespons.'}`
    );
    return;
  }

  const buildings = res.data.gedung ?? [];
  if (buildings.length === 0) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      '⚠️ Daftar gedung di Master WPL masih kosong. Hubungi Admin untuk Sync Master.'
    );
    return;
  }

  await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_GEDUNG', {
    buildings,
    subPekerjaan: res.data.subPekerjaan ?? ['Mekanikal', 'Elektrikal'],
    startedAtIso: new Date().toISOString()
  });

  await ctx.transport.sendText(
    ctx.envelope.rawFrom,
    renderWplGedungListView({ buildings }),
    { buttons: buildWplBuildingsKeyboard(buildings) }
  );
}

export async function startWplProgresStep(
  ctx: BotFlowContext,
  input: {
    point: WplMasterPoint;
    idPekerjaan: string;
    pekerjaan: string;
    startedAtIso: string;
    job?: WplWorkItem | undefined;
  }
): Promise<void> {
  await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_PROGRES', {
    point: input.point,
    idPekerjaan: input.idPekerjaan,
    pekerjaan: input.pekerjaan,
    startedAtIso: input.startedAtIso
  });

  await ctx.transport.sendText(
    ctx.envelope.rawFrom,
    renderWplProgresPromptView({
      point: input.point,
      job: input.job
    }),
    { buttons: buildWplProgresKeyboard() }
  );
}

async function advanceAfterGedung(
  ctx: BotFlowContext,
  gedung: string,
  fallbackSubs: string[],
  startedAtIso: string
): Promise<void> {
  const masterRes = await ctx.apiClient.callWpl<WplMasterPoint[]>('master.list', {
    gedung
  });
  if (!masterRes.ok || !masterRes.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal memuat titik lokasi gedung "${gedung}": ${masterRes.error?.message ?? 'Error WPL.'}`
    );
    return;
  }

  const points = masterRes.data;
  const subSet = Array.from(new Set(points.map((p) => p.sub).filter(Boolean))).sort();
  const subJobs = subSet.length > 0 ? subSet : fallbackSubs;

  await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_SUB', {
    gedung,
    subJobs,
    gedungPoints: points,
    startedAtIso
  });

  await ctx.transport.sendText(
    ctx.envelope.rawFrom,
    renderWplSubListView({ gedung, subJobs }),
    { buttons: buildWplSubJobsKeyboard(subJobs) }
  );
}

export async function handleWplStep(
  ctx: BotFlowContext,
  session: WizardSession
): Promise<void> {
  const text = ctx.envelope.text.trim();
  const state = session.state;

  switch (session.step) {
    case 'WPL_GEDUNG': {
      const buildings = Array.isArray(state.buildings) ? (state.buildings as string[]) : [];
      const fallbackSubs = Array.isArray(state.subPekerjaan)
        ? (state.subPekerjaan as string[])
        : ['Mekanikal', 'Elektrikal'];
      const startedAtIso =
        typeof state.startedAtIso === 'string'
          ? state.startedAtIso
          : new Date().toISOString();

      if (/^\d+$/.test(text)) {
        const idx = Number(text);
        const chosen = buildings[idx - 1];
        if (idx >= 1 && idx <= buildings.length && chosen) {
          await advanceAfterGedung(ctx, chosen, fallbackSubs, startedAtIso);
          return;
        }
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `Pilih angka *1-${buildings.length}* atau ketik nama gedung.`,
          { buttons: buildWplBuildingsKeyboard(buildings) }
        );
        return;
      }

      const lower = text.toLowerCase();
      const filtered = buildings.filter((b) => b.toLowerCase().includes(lower));
      if (filtered.length === 1 && filtered[0]) {
        await advanceAfterGedung(ctx, filtered[0], fallbackSubs, startedAtIso);
        return;
      }
      if (filtered.length > 1) {
        await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_GEDUNG', {
          ...state,
          buildings: filtered
        });
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          renderWplGedungListView({ buildings: filtered }),
          { buttons: buildWplBuildingsKeyboard(filtered) }
        );
        return;
      }

      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `Gedung "${text}" tidak cocok. Balas angka *1-${buildings.length}* atau ketik kata kunci lain.`,
        { buttons: buildCancelKeyboard() }
      );
      return;
    }

    case 'WPL_SUB': {
      const gedung = String(state.gedung ?? '');
      const subJobs = Array.isArray(state.subJobs) ? (state.subJobs as string[]) : [];
      const gedungPoints = Array.isArray(state.gedungPoints)
        ? (state.gedungPoints as WplMasterPoint[])
        : [];
      const startedAtIso = String(state.startedAtIso ?? new Date().toISOString());

      let chosenSub: string | undefined;
      if (/^\d+$/.test(text)) {
        const idx = Number(text);
        if (idx >= 1 && idx <= subJobs.length) {
          chosenSub = subJobs[idx - 1];
        }
      } else {
        const lower = text.toLowerCase();
        const matches = subJobs.filter((s) => s.toLowerCase().includes(lower));
        if (matches.length === 1) {
          chosenSub = matches[0];
        }
      }

      if (!chosenSub) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `Balas angka *1-${subJobs.length}* untuk memilih Sub Pekerjaan, atau \`!batal\`.`,
          { buttons: buildWplSubJobsKeyboard(subJobs) }
        );
        return;
      }

      const subPoints = gedungPoints.filter((p) => p.sub === chosenSub);
      const shownPoints = subPoints.slice(0, 15);

      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_TITIK', {
        gedung,
        sub: chosenSub,
        allPoints: subPoints,
        shownPoints,
        startedAtIso
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderWplTitikListView({
          gedung,
          sub: chosenSub,
          points: shownPoints,
          totalAvailable: subPoints.length
        }),
        { buttons: buildWplTitikKeyboard(shownPoints) }
      );
      return;
    }

    case 'WPL_TITIK': {
      const gedung = String(state.gedung ?? '');
      const sub = String(state.sub ?? '');
      const allPoints = Array.isArray(state.allPoints)
        ? (state.allPoints as WplMasterPoint[])
        : [];
      const shownPoints = Array.isArray(state.shownPoints)
        ? (state.shownPoints as WplMasterPoint[])
        : [];
      const startedAtIso = String(state.startedAtIso ?? new Date().toISOString());

      if (/^\d+$/.test(text)) {
        const idx = Number(text);
        const point = shownPoints[idx - 1];
        if (idx >= 1 && idx <= shownPoints.length && point) {
          await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_PEKERJAAN', {
            point,
            idPekerjaan: '',
            startedAtIso
          });
          await ctx.transport.sendText(
            ctx.envelope.rawFrom,
            renderWplPekerjaanPromptView({ point }),
            { buttons: buildSkipOrCancelKeyboard('⏭️ Pakai Nama Titik', '-') }
          );
          return;
        }
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `Pilih angka *1-${shownPoints.length}* atau ketik kata kunci filter.`,
          { buttons: buildWplTitikKeyboard(shownPoints) }
        );
        return;
      }

      const lower = text.toLowerCase();
      const filtered = allPoints.filter(
        (p) =>
          p.titik.toLowerCase().includes(lower) ||
          p.id.toLowerCase().includes(lower) ||
          p.label.toLowerCase().includes(lower)
      );
      if (filtered.length === 0) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `Titik dengan kata "${text}" tidak ditemukan. Coba kata kunci lain atau ketik angka 1-${shownPoints.length}.`,
          { buttons: buildCancelKeyboard() }
        );
        return;
      }

      const nextShown = filtered.slice(0, 15);
      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_TITIK', {
        ...state,
        shownPoints: nextShown
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderWplTitikListView({
          gedung,
          sub,
          points: nextShown,
          totalAvailable: filtered.length,
          filterQuery: text
        }),
        { buttons: buildWplTitikKeyboard(nextShown) }
      );
      return;
    }

    case 'WPL_PEKERJAAN': {
      const point = state.point as WplMasterPoint;
      const lower = text.toLowerCase();
      const pekerjaan =
        lower === '' || lower === '-' || lower === 'lanjut'
          ? point.titik
          : collapseWhitespace(text);

      await startWplProgresStep(ctx, {
        point,
        idPekerjaan: String(state.idPekerjaan ?? ''),
        pekerjaan,
        startedAtIso: String(state.startedAtIso ?? new Date().toISOString())
      });
      return;
    }

    case 'WPL_PROGRES': {
      const point = state.point as WplMasterPoint;
      let progres: number | null = null;

      const volMatch = text.match(/^(?:vol|volume)\s+(.+)$/i);
      if (volMatch && volMatch[1]) {
        if (!point.target || point.target <= 0) {
          await ctx.transport.sendText(
            ctx.envelope.rawFrom,
            '⚠️ Titik ini tidak memiliki Target volume. Masukkan persentase `0..100` (contoh: `75`).'
          );
          return;
        }
        const calcRes = await ctx.apiClient.callWpl<WplVolumeCalcResult>('volume.calc', {
          done: volMatch[1].trim(),
          target: point.target
        });
        if (calcRes.ok && calcRes.data) {
          progres = calcRes.data.percent;
        } else {
          const localCalc = computeVolumePercent(volMatch[1].trim(), point.target);
          if (!localCalc.ok) {
            await ctx.transport.sendText(ctx.envelope.rawFrom, `⚠️ ${localCalc.message}`);
            return;
          }
          progres = localCalc.data.percent;
        }
      } else {
        const norm = normalizeProgress(text);
        if (!norm.ok) {
          await ctx.transport.sendText(
            ctx.envelope.rawFrom,
            `⚠️ ${norm.message} (Contoh: \`75\`, atau \`vol 3\` jika ada Target).`
          );
          return;
        }
        progres = norm.value;
      }

      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_STATUS', {
        ...state,
        progres
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderWplStatusPromptView({ progres }),
        { buttons: buildWplStatusKeyboard() }
      );
      return;
    }

    case 'WPL_STATUS': {
      let statusPerday: WplStatusPerday;
      let jobStatus: WplJobStatus;
      let progres = Number(state.progres);

      if (text === '1') {
        statusPerday = 'Open';
        jobStatus = 'InProgress';
      } else if (text === '2') {
        statusPerday = 'Closed';
        jobStatus = 'InProgress';
      } else if (text === '3') {
        statusPerday = 'Closed';
        jobStatus = 'Selesai';
        progres = 100;
      } else if (text === '4') {
        statusPerday = 'Closed';
        jobStatus = 'Ditunda';
      } else {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          'Balas angka *1*, *2*, *3*, atau *4*, atau ketik `!batal`.',
          { buttons: buildWplStatusKeyboard() }
        );
        return;
      }

      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_KETERANGAN', {
        ...state,
        progres,
        statusPerday,
        jobStatus
      });
      await ctx.transport.sendText(ctx.envelope.rawFrom, renderWplKeteranganPromptView(), {
        buttons: buildSkipOrCancelKeyboard('⏭️ Tidak Ada Kendala / Lewati', '-')
      });
      return;
    }

    case 'WPL_KETERANGAN': {
      const cleaned = collapseWhitespace(text);
      const keterangan = cleaned === '-' ? '' : cleaned;

      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_FOTO', {
        ...state,
        keterangan,
        fotoMulai: '',
        fotoSelesai: ''
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderWplFotoPromptView({ hasMulai: false, hasSelesai: false }),
        { buttons: buildSkipOrCancelKeyboard('⏭️ Lewati Foto / Lanjut Konfirmasi', 'selesai') }
      );
      return;
    }

    case 'WPL_FOTO': {
      const point = state.point as WplMasterPoint;
      let fotoMulai = typeof state.fotoMulai === 'string' ? state.fotoMulai : '';
      let fotoSelesai = typeof state.fotoSelesai === 'string' ? state.fotoSelesai : '';

      if (ctx.envelope.hasMedia) {
        const media = await ctx.transport.downloadMedia(ctx.envelope);
        const compressed = await compressPhotoForGas(media.buffer);

        if (!fotoMulai) {
          fotoMulai = compressed.dataUrl;
        } else if (!fotoSelesai) {
          fotoSelesai = compressed.dataUrl;
        }

        if (fotoMulai && fotoSelesai) {
          const confirmState: Record<string, unknown> = { ...state, fotoMulai, fotoSelesai };
          await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_CONFIRM', confirmState);
          await ctx.transport.sendText(
            ctx.envelope.rawFrom,
            renderWplConfirmView({
              idPekerjaan: String(confirmState.idPekerjaan ?? ''),
              lokasi: point.id,
              gedung: point.gedung,
              sub: point.sub,
              pekerjaan: String(confirmState.pekerjaan ?? point.titik),
              progres: Number(confirmState.progres),
              statusPerday: String(confirmState.statusPerday),
              jobStatus: String(confirmState.jobStatus),
              keterangan: String(confirmState.keterangan ?? ''),
              hasFotoMulai: true,
              hasFotoSelesai: true,
              operatorName: ctx.binding.operatorName
            }),
            { buttons: buildConfirmKeyboard('✅ Ya, Kirim Laporan') }
          );
          return;
        }

        await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_FOTO', {
          ...state,
          fotoMulai,
          fotoSelesai
        });
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          renderWplFotoPromptView({
            hasMulai: Boolean(fotoMulai),
            hasSelesai: Boolean(fotoSelesai)
          }),
          { buttons: buildSkipOrCancelKeyboard('⏭️ Selesai Upload Foto / Lanjut', 'selesai') }
        );
        return;
      }

      const lower = text.toLowerCase();
      if (lower === 'selesai' || lower === 'lewati' || lower === 'lanjut' || lower === '-') {
        await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_CONFIRM', state);
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          renderWplConfirmView({
            idPekerjaan: String(state.idPekerjaan ?? ''),
            lokasi: point.id,
            gedung: point.gedung,
            sub: point.sub,
            pekerjaan: String(state.pekerjaan ?? point.titik),
            progres: Number(state.progres),
            statusPerday: String(state.statusPerday),
            jobStatus: String(state.jobStatus),
            keterangan: String(state.keterangan ?? ''),
            hasFotoMulai: Boolean(fotoMulai),
            hasFotoSelesai: Boolean(fotoSelesai),
            operatorName: ctx.binding.operatorName
          }),
          { buttons: buildConfirmKeyboard('✅ Ya, Kirim Laporan') }
        );
        return;
      }

      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        'Kirim foto bukti atau ketik `selesai` / `lewati` untuk lanjut ke konfirmasi.',
        { buttons: buildSkipOrCancelKeyboard('⏭️ Lewati Foto / Lanjut Konfirmasi', 'selesai') }
      );
      return;
    }

    case 'WPL_CONFIRM': {
      const upper = text.toUpperCase();
      if (upper !== 'YA' && upper !== 'Y' && upper !== 'OK') {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          'Balas *YA* untuk mengirim laporan atau `!batal` untuk membatalkan.',
          { buttons: buildConfirmKeyboard('✅ Ya, Kirim Laporan') }
        );
        return;
      }

      const point = state.point as WplMasterPoint;
      const startedAtIso = String(state.startedAtIso ?? new Date().toISOString());
      const nowMs = Date.now();
      const startMs = Date.parse(startedAtIso);
      const tanggalSelesai = new Date(
        Number.isFinite(startMs) && nowMs < startMs ? startMs : nowMs
      ).toISOString();

      const payload: Record<string, unknown> = {
        txnId: buildBotTxnId(ctx.envelope.channel ?? 'whatsapp', ctx.envelope.messageId),
        user: ctx.binding.operatorName,
        lokasi: point.id,
        pekerjaan: String(state.pekerjaan ?? point.titik),
        tanggalMulai: startedAtIso,
        tanggalSelesai,
        progres: Number(state.progres),
        statusPerday: String(state.statusPerday),
        jobStatus: String(state.jobStatus),
        source: ctx.envelope.channel ?? 'whatsapp'
      };

      if (typeof state.idPekerjaan === 'string' && state.idPekerjaan !== '') {
        payload.idPekerjaan = state.idPekerjaan;
      }
      if (typeof state.keterangan === 'string' && state.keterangan !== '') {
        payload.keterangan = state.keterangan;
      }
      if (typeof state.fotoMulai === 'string' && state.fotoMulai !== '') {
        payload.fotoMulai = state.fotoMulai;
      }
      if (typeof state.fotoSelesai === 'string' && state.fotoSelesai !== '') {
        payload.fotoSelesai = state.fotoSelesai;
      }

      const res = await ctx.apiClient.callWpl<WplReportSubmitResult>('report.submit', payload);
      if (!res.ok || !res.data) {
        // B6: Never report success when GAS fails.
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `❌ Gagal menyimpan laporan WPL: ${res.error?.message ?? 'Terjadi kesalahan pada server.'}`
        );
        return;
      }

      await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderWplSubmitSuccessView({ result: res.data }),
        { buttons: buildDoneKeyboard('wpl') }
      );
      return;
    }

    default:
      await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        'Sesi WPL tidak dikenal dan telah direset. Ketik `!menu`.'
      );
  }
}
