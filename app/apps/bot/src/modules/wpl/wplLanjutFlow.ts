import { WplMasterPoint, WplWorkItem } from '@app/shared';
import { WizardSession } from '../../apiClient.js';
import { renderWplOpenJobsView } from '../../views/wplView.js';
import { buildWplOpenJobsKeyboard } from '../../views/keyboards.js';
import { BotFlowContext } from '../flowContext.js';
import { startWplProgresStep } from './wplLaporFlow.js';

export async function startWplLanjut(ctx: BotFlowContext): Promise<void> {
  const res = await ctx.apiClient.callWpl<WplWorkItem[]>('jobs.list', {
    onlyOpen: true
  });
  if (!res.ok || !res.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal memuat pekerjaan terbuka: ${res.error?.message ?? 'Error WPL.'}`
    );
    return;
  }

  const jobs = res.data.slice(0, 15);
  if (jobs.length === 0) {
    await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
    await ctx.transport.sendText(ctx.envelope.rawFrom, renderWplOpenJobsView({ jobs: [] }), {
      buttons: buildWplOpenJobsKeyboard([])
    });
    return;
  }

  await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'wpl', 'WPL_LANJUT_PICK', {
    jobs
  });
  await ctx.transport.sendText(ctx.envelope.rawFrom, renderWplOpenJobsView({ jobs }), {
    buttons: buildWplOpenJobsKeyboard(jobs)
  });
}

export async function handleWplLanjutPick(
  ctx: BotFlowContext,
  session: WizardSession
): Promise<void> {
  const text = ctx.envelope.text.trim();
  const jobs = Array.isArray(session.state.jobs)
    ? (session.state.jobs as WplWorkItem[])
    : [];

  if (!/^\d+$/.test(text)) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `Balas angka *1-${jobs.length}* untuk memilih pekerjaan, atau \`!batal\`.`,
      { buttons: buildWplOpenJobsKeyboard(jobs) }
    );
    return;
  }

  const idx = Number(text);
  const job = jobs[idx - 1];
  if (idx < 1 || idx > jobs.length || !job) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `Pilihan harus antara *1-${jobs.length}*.`,
      { buttons: buildWplOpenJobsKeyboard(jobs) }
    );
    return;
  }

  // Enrich Master point target/satuan if available
  let point: WplMasterPoint = {
    id: job.lokasi,
    gedung: job.bangunan,
    sub: job.job,
    titik: job.pekerjaan,
    label: `${job.bangunan} | ${job.job} | ${job.pekerjaan}`,
    target: null,
    satuan: '',
    aktif: true
  };

  const masterRes = await ctx.apiClient.callWpl<WplMasterPoint[]>('master.list', {
    query: job.lokasi
  });
  if (masterRes.ok && Array.isArray(masterRes.data)) {
    const exact = masterRes.data.find((m) => m.id === job.lokasi);
    if (exact) {
      point = exact;
    }
  }

  await startWplProgresStep(ctx, {
    point,
    idPekerjaan: job.idPekerjaan,
    pekerjaan: job.pekerjaan,
    startedAtIso: new Date().toISOString(),
    job
  });
}
