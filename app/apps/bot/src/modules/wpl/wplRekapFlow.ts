import { WplBuildingRekap, collapseWhitespace } from '@app/shared';
import { renderWplRekapView } from '../../views/wplView.js';
import { buildDoneKeyboard } from '../../views/keyboards.js';
import { BotFlowContext } from '../flowContext.js';

export async function runWplRekap(
  ctx: BotFlowContext,
  gedungFilter: string
): Promise<void> {
  const res = await ctx.apiClient.callWpl<WplBuildingRekap[]>('rekap', {});
  if (!res.ok || !res.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal mengambil rekap WPL: ${res.error?.message ?? 'Error WPL.'}`
    );
    return;
  }

  const filter = collapseWhitespace(gedungFilter);
  const rows = filter
    ? res.data.filter((r) => r.gedung.toLowerCase().includes(filter.toLowerCase()))
    : res.data;

  await ctx.transport.sendText(
    ctx.envelope.rawFrom,
    renderWplRekapView({
      rows,
      filterGedung: filter || undefined
    }),
    { buttons: buildDoneKeyboard('wpl') }
  );
}
