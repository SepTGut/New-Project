import {
  OpnameAddResult,
  OpnameApplyResult,
  OpnameItem,
  OpnameSearchData,
  OpnameSetBadResult,
  collapseWhitespace,
  parseQuantityInput,
  previewMovement
} from '@app/shared';
import { WizardSession } from '../../apiClient.js';
import { compressPhotoForGas } from '../../media/compressImage.js';
import { buildWaTxnId } from '../../transport/interface.js';
import { renderPermissionDeniedView } from '../../views/menuView.js';
import {
  renderBarcodeScanResultView,
  renderOpnameActionPromptView,
  renderOpnameAddConfirmView,
  renderOpnameAddPromptView,
  renderOpnameAddResultView,
  renderOpnameBadConfirmView,
  renderOpnameBadResultView,
  renderOpnameConfirmView,
  renderOpnameResultView,
  renderOpnameSearchView
} from '../../views/opnameView.js';
import { BotFlowContext } from '../flowContext.js';
import { scanProductPhoto } from './barcodePipeline.js';

function formatActionLabel(mode: 'ADD' | 'REMOVE' | 'SET', value: number): string {
  if (mode === 'ADD') return `Tambah (+${value})`;
  if (mode === 'REMOVE') return `Kurang (-${value})`;
  return `Set Fisik (${value})`;
}

async function runSearchAndPresent(
  ctx: BotFlowContext,
  query: string,
  bannerPrefix?: string
): Promise<void> {
  const res = await ctx.apiClient.callOpname<OpnameSearchData>('search', {
    query,
    limit: 10
  });
  if (!res.ok || !res.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal mencari barang: ${res.error?.message ?? 'Layanan Opname tidak merespons.'}`
    );
    return;
  }

  const items = res.data.items.slice(0, 10);
  if (items.length > 0) {
    await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'OPNAME_SELECT_ITEM', {
      items
    });
  } else {
    await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
  }

  const body = renderOpnameSearchView({ query, items });
  await ctx.transport.sendText(
    ctx.envelope.rawFrom,
    bannerPrefix ? `${bannerPrefix}\n\n${body}` : body
  );
}

export async function startCari(ctx: BotFlowContext, query: string): Promise<void> {
  const clean = collapseWhitespace(query);
  if (!clean) {
    await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'OPNAME_AWAIT_QUERY', {});
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      '🔎 Ketik *nama barang*, *kode material*, atau *ID 5-digit* yang ingin dicari (atau kirim *foto label/barcode*). Ketik `!batal` untuk batal.'
    );
    return;
  }
  await runSearchAndPresent(ctx, clean);
}

export async function startOpname(ctx: BotFlowContext, argText: string): Promise<void> {
  const clean = collapseWhitespace(argText);
  if (!clean) {
    await startCari(ctx, '');
    return;
  }

  // Check quick one-liner: `!opname 00042 +5` or `!opname MCB -2`
  const parts = clean.split(' ');
  if (parts.length >= 2) {
    const maybeQty = parts[parts.length - 1] ?? '';
    const queryPart = parts.slice(0, -1).join(' ').trim();
    if (/^(?:[+-]|=)?\d+(?:[.,]\d+)?$/.test(maybeQty) && queryPart !== '') {
      const parsed = parseQuantityInput(maybeQty);
      if (parsed.ok) {
        const res = await ctx.apiClient.callOpname<OpnameSearchData>('search', {
          query: queryPart,
          limit: 10
        });
        if (!res.ok || !res.data) {
          await ctx.transport.sendText(
            ctx.envelope.rawFrom,
            `❌ Gagal mencari barang: ${res.error?.message ?? 'Error Opname.'}`
          );
          return;
        }
        const items = res.data.items.slice(0, 10);
        if (items.length === 1 && items[0]) {
          const item = items[0];
          const preview = previewMovement(item.qty, parsed);
          const actionLabel = formatActionLabel(parsed.mode, parsed.value);
          await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'OPNAME_CONFIRM_MOVE', {
            item,
            qtyRaw: maybeQty,
            actionLabel,
            beforeQty: item.qty,
            afterQty: preview.newQty,
            clamped: preview.clamped,
            note: ''
          });
          await ctx.transport.sendText(
            ctx.envelope.rawFrom,
            renderOpnameConfirmView({
              item,
              actionLabel,
              beforeQty: item.qty,
              afterQty: preview.newQty,
              clamped: preview.clamped,
              operatorName: ctx.binding.operatorName
            })
          );
          return;
        }

        if (items.length > 1) {
          await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'OPNAME_SELECT_ITEM', {
            items
          });
        }
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          renderOpnameSearchView({ query: queryPart, items })
        );
        return;
      }
    }
  }

  await runSearchAndPresent(ctx, clean);
}

export async function startTambah(ctx: BotFlowContext): Promise<void> {
  if (ctx.binding.role !== 'admin' && ctx.binding.role !== 'gudang') {
    await ctx.transport.sendText(ctx.envelope.rawFrom, renderPermissionDeniedView('Stock Opname'));
    return;
  }

  await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'ADD_LOKASI', {});
  await ctx.transport.sendText(
    ctx.envelope.rawFrom,
    renderOpnameAddPromptView({ step: 'LOKASI' })
  );
}

export async function handlePhotoScan(ctx: BotFlowContext): Promise<void> {
  try {
    const media = await ctx.transport.downloadMedia(ctx.envelope);
    const scan = await scanProductPhoto(media.buffer, ctx.barcodeDeps);

    if (scan.strategy === 'none') {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderBarcodeScanResultView({ strategy: 'none', query: '', items: [] })
      );
      return;
    }

    const res = await ctx.apiClient.callOpname<OpnameSearchData>('search', {
      query: scan.query,
      limit: 10
    });
    if (!res.ok || !res.data) {
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `❌ Hasil scan "${scan.query}" gagal dicari: ${res.error?.message ?? 'Error Opname.'}`
      );
      return;
    }

    const items = res.data.items.slice(0, 10);
    if (items.length > 0) {
      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'OPNAME_SELECT_ITEM', {
        items
      });
    } else {
      await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
    }

    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      renderBarcodeScanResultView({
        strategy: scan.strategy,
        query: scan.query,
        items
      })
    );
  } catch (err) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal memproses foto barcode/OCR: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

async function submitMove(
  ctx: BotFlowContext,
  state: Record<string, unknown>,
  photoDataUrl?: string
): Promise<void> {
  const item = state.item as OpnameItem;
  const payload: Record<string, unknown> = {
    id: item.id,
    qty: String(state.qtyRaw),
    by: ctx.binding.operatorName,
    txnId: buildWaTxnId(ctx.envelope.messageId)
  };
  if (typeof state.note === 'string' && state.note !== '') {
    payload.note = state.note;
  }
  if (photoDataUrl) {
    payload.photo = photoDataUrl;
    payload.photoMime = 'image/jpeg';
  }

  const res = await ctx.apiClient.callOpname<OpnameApplyResult>('apply', payload);
  if (!res.ok || !res.data) {
    await ctx.transport.sendText(
      ctx.envelope.rawFrom,
      `❌ Gagal menyimpan mutasi stok: ${res.error?.message ?? 'Terjadi kesalahan.'}`
    );
    return;
  }

  await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
  await ctx.transport.sendText(
    ctx.envelope.rawFrom,
    renderOpnameResultView({ result: res.data })
  );
}

export async function handleStockStep(
  ctx: BotFlowContext,
  session: WizardSession
): Promise<void> {
  const text = ctx.envelope.text.trim();
  const state = session.state;

  switch (session.step) {
    case 'OPNAME_AWAIT_QUERY': {
      if (ctx.envelope.hasMedia) {
        await handlePhotoScan(ctx);
        return;
      }
      if (!text) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          'Ketik kata kunci pencarian atau `!batal`.'
        );
        return;
      }
      await runSearchAndPresent(ctx, text);
      return;
    }

    case 'OPNAME_SELECT_ITEM': {
      const items = Array.isArray(state.items) ? (state.items as OpnameItem[]) : [];
      if (/^\d+$/.test(text)) {
        const idx = Number(text);
        const chosen = items[idx - 1];
        if (idx >= 1 && idx <= items.length && chosen) {
          await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'OPNAME_AWAIT_ACTION', {
            item: chosen
          });
          await ctx.transport.sendText(
            ctx.envelope.rawFrom,
            renderOpnameActionPromptView({ item: chosen })
          );
          return;
        }
      }
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        `Pilih angka *1-${items.length}* dari daftar, atau ketik \`!batal\`.`
      );
      return;
    }

    case 'OPNAME_AWAIT_ACTION': {
      const item = state.item as OpnameItem;
      const lower = text.toLowerCase();

      if (lower === 'rusak' || lower === 'bad' || lower === 'normal' || lower === 'baik') {
        const bad = lower === 'rusak' || lower === 'bad';
        await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'OPNAME_CONFIRM_BAD', {
          item,
          bad
        });
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          renderOpnameBadConfirmView({
            item,
            bad,
            operatorName: ctx.binding.operatorName
          })
        );
        return;
      }

      const commaIdx = text.indexOf(',');
      const rawQty = (commaIdx >= 0 ? text.slice(0, commaIdx) : text).trim();
      const note = commaIdx >= 0 ? collapseWhitespace(text.slice(commaIdx + 1)) : '';
      const parsed = parseQuantityInput(rawQty);
      if (!parsed.ok) {
        await ctx.transport.sendText(ctx.envelope.rawFrom, `⚠️ ${parsed.error}`);
        return;
      }

      const preview = previewMovement(item.qty, parsed);
      const actionLabel = formatActionLabel(parsed.mode, parsed.value);

      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'OPNAME_CONFIRM_MOVE', {
        item,
        qtyRaw: rawQty,
        actionLabel,
        beforeQty: item.qty,
        afterQty: preview.newQty,
        clamped: preview.clamped,
        note
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameConfirmView({
          item,
          actionLabel,
          beforeQty: item.qty,
          afterQty: preview.newQty,
          clamped: preview.clamped,
          note: note || undefined,
          operatorName: ctx.binding.operatorName
        })
      );
      return;
    }

    case 'OPNAME_CONFIRM_MOVE': {
      if (ctx.envelope.hasMedia) {
        const media = await ctx.transport.downloadMedia(ctx.envelope);
        const compressed = await compressPhotoForGas(media.buffer);
        await submitMove(ctx, state, compressed.dataUrl);
        return;
      }

      const upper = text.toUpperCase();
      if (upper === 'YA' || upper === 'Y' || upper === 'OK') {
        await submitMove(ctx, state);
        return;
      }

      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        'Kirim *foto bukti* atau balas *YA* untuk menyimpan, atau `!batal` untuk batal.'
      );
      return;
    }

    case 'OPNAME_CONFIRM_BAD': {
      const upper = text.toUpperCase();
      if (upper !== 'YA' && upper !== 'Y' && upper !== 'OK') {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          'Balas *YA* untuk simpan atau `!batal` untuk membatalkan.'
        );
        return;
      }

      const item = state.item as OpnameItem;
      const res = await ctx.apiClient.callOpname<OpnameSetBadResult>('setBad', {
        id: item.id,
        by: ctx.binding.operatorName,
        bad: Boolean(state.bad),
        txnId: buildWaTxnId(ctx.envelope.messageId)
      });

      if (!res.ok || !res.data) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `❌ Gagal memperbarui status: ${res.error?.message ?? 'Error Opname.'}`
        );
        return;
      }

      await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameBadResultView({ result: res.data })
      );
      return;
    }

    case 'ADD_LOKASI': {
      const lokasi = collapseWhitespace(text);
      if (!lokasi) {
        await ctx.transport.sendText(ctx.envelope.rawFrom, 'Lokasi / Rak tidak boleh kosong.');
        return;
      }
      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'ADD_SPEC', {
        ...state,
        lokasi
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameAddPromptView({ step: 'SPEC' })
      );
      return;
    }

    case 'ADD_SPEC': {
      const spesification = collapseWhitespace(text);
      if (!spesification) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          'Spesifikasi / Nama barang tidak boleh kosong.'
        );
        return;
      }
      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'ADD_KODE', {
        ...state,
        spesification
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameAddPromptView({ step: 'KODE' })
      );
      return;
    }

    case 'ADD_KODE': {
      const cleaned = collapseWhitespace(text);
      const kodeMaterial = cleaned === '-' || cleaned === '' ? '-' : cleaned;
      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'ADD_QTY', {
        ...state,
        kodeMaterial
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameAddPromptView({ step: 'QTY' })
      );
      return;
    }

    case 'ADD_QTY': {
      const normalized = text.replace(',', '.');
      if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          '⚠️ Qty awal wajib berupa angka >= 0 (contoh: `12`). Coba lagi atau `!batal`.'
        );
        return;
      }
      const qty = Number(normalized);
      if (!Number.isFinite(qty) || qty < 0) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          '⚠️ Qty awal tidak boleh negatif (>= 0). Coba lagi atau `!batal`.'
        );
        return;
      }
      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'ADD_UOM', {
        ...state,
        qty
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameAddPromptView({ step: 'UOM' })
      );
      return;
    }

    case 'ADD_UOM': {
      const cleaned = collapseWhitespace(text);
      const uom = cleaned === '-' || cleaned === '' ? 'Pcs' : cleaned;
      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'ADD_NOTE_PHOTO', {
        ...state,
        uom
      });
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameAddPromptView({ step: 'NOTE_PHOTO' })
      );
      return;
    }

    case 'ADD_NOTE_PHOTO': {
      let photo = '';
      if (ctx.envelope.hasMedia) {
        const media = await ctx.transport.downloadMedia(ctx.envelope);
        const compressed = await compressPhotoForGas(media.buffer);
        photo = compressed.dataUrl;
      }
      const cleanedText = collapseWhitespace(text);
      const description = cleanedText === '-' ? '' : cleanedText;

      const nextState: Record<string, unknown> = {
        ...state,
        description,
        photo
      };
      await ctx.apiClient.putSession(ctx.envelope.rawFrom, 'stock', 'ADD_CONFIRM', nextState);
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameAddConfirmView({
          lokasi: String(nextState.lokasi),
          spesification: String(nextState.spesification),
          kodeMaterial: String(nextState.kodeMaterial ?? '-'),
          qty: Number(nextState.qty),
          uom: String(nextState.uom ?? 'Pcs'),
          description,
          hasPhoto: Boolean(photo),
          operatorName: ctx.binding.operatorName
        })
      );
      return;
    }

    case 'ADD_CONFIRM': {
      const upper = text.toUpperCase();
      if (upper !== 'YA' && upper !== 'Y' && upper !== 'OK') {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          'Balas *YA* untuk menyimpan item baru atau `!batal` untuk membatalkan.'
        );
        return;
      }

      const payload: Record<string, unknown> = {
        lokasi: String(state.lokasi),
        spesification: String(state.spesification),
        kodeMaterial: String(state.kodeMaterial ?? '-'),
        qty: Number(state.qty),
        uom: String(state.uom ?? 'Pcs'),
        by: ctx.binding.operatorName,
        txnId: buildWaTxnId(ctx.envelope.messageId)
      };
      if (typeof state.description === 'string' && state.description !== '') {
        payload.description = state.description;
      }
      if (typeof state.photo === 'string' && state.photo !== '') {
        payload.photo = state.photo;
        payload.photoMime = 'image/jpeg';
      }

      const res = await ctx.apiClient.callOpname<OpnameAddResult>('add', payload);
      if (!res.ok || !res.data) {
        await ctx.transport.sendText(
          ctx.envelope.rawFrom,
          `❌ Gagal menambah item baru: ${res.error?.message ?? 'Error Opname.'}`
        );
        return;
      }

      await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        renderOpnameAddResultView({ result: res.data })
      );
      return;
    }

    default:
      await ctx.apiClient.deleteSession(ctx.envelope.rawFrom);
      await ctx.transport.sendText(
        ctx.envelope.rawFrom,
        'Sesi Stock Opname tidak dikenal dan telah direset. Ketik `!menu`.'
      );
  }
}
