import { BotChannel, collapseWhitespace } from '@app/shared';
import { BotApiClient } from '../apiClient.js';
import { handleAdminBotAction, isAdminBotCommand } from '../modules/admin/adminBotFlow.js';
import { BotFlowContext } from '../modules/flowContext.js';
import {
  handleInteractiveMenuAction,
  isInteractiveMenuCommand
} from '../modules/menu/interactiveMenus.js';
import { ScanProductPhotoDeps } from '../modules/stock/barcodePipeline.js';
import {
  handlePhotoScan,
  handleStockStep,
  startCari,
  startOpname,
  startTambah
} from '../modules/stock/opnameFlow.js';
import { startWplLanjut, handleWplLanjutPick } from '../modules/wpl/wplLanjutFlow.js';
import { handleWplStep, startWplLapor } from '../modules/wpl/wplLaporFlow.js';
import { runWplRekap } from '../modules/wpl/wplRekapFlow.js';
import { BotTransport, InboundEnvelope } from '../transport/interface.js';
import {
  renderCancelView,
  renderHelpView,
  renderMainMenuView,
  renderPermissionDeniedView,
  renderStatusView,
  renderUnauthorizedView
} from '../views/menuView.js';
import { renderFaqPromptView, renderFaqResultView } from '../views/faqView.js';
import {
  buildDoneKeyboard,
  buildFaqPromptKeyboard,
  buildMainMenuKeyboard,
  buildMiniAppLauncherKeyboard
} from '../views/keyboards.js';

export interface CommandRouterDeps {
  apiClient: BotApiClient;
  transport?: BotTransport | undefined;
  transports?: Partial<Record<BotChannel, BotTransport>> | undefined;
  allowNoInitialTransport?: boolean | undefined;
  miniAppUrl?: string | null | undefined;
  barcodeDeps?: ScanProductPhotoDeps | undefined;
  dedupTtlMs?: number | undefined;
  dedupMaxEntries?: number | undefined;
}

const DEFAULT_DEDUP_TTL_MS = 10 * 60 * 1000;
const DEFAULT_DEDUP_MAX_ENTRIES = 5_000;

function splitCommand(rawText: string): { cmd: string; rest: string } {
  const collapsed = collapseWhitespace(rawText);
  if (!collapsed) return { cmd: '', rest: '' };
  const spaceIdx = collapsed.indexOf(' ');
  const rawHead = (spaceIdx === -1 ? collapsed : collapsed.slice(0, spaceIdx)).toLowerCase();
  const rest = spaceIdx === -1 ? '' : collapsed.slice(spaceIdx + 1).trim();

  // Accept both Telegram slash commands (/menu, /menu@Bot) and WhatsApp !commands seamlessly.
  const cmd = rawHead.startsWith('/')
    ? `!${rawHead.slice(1).split('@')[0] ?? ''}`
    : rawHead;

  return { cmd, rest };
}

function scopeApiClientToChannel(apiClient: BotApiClient, channel: BotChannel): BotApiClient {
  return {
    resolveIdentity: (rawFrom, pushName, opts) =>
      apiClient.resolveIdentity(rawFrom, pushName, { channel, ...(opts ?? {}) }),
    getSession: (chatId) => apiClient.getSession(chatId),
    putSession: (chatId, mod, step, state, ttl) =>
      apiClient.putSession(chatId, mod, step, state, ttl),
    deleteSession: (chatId) => apiClient.deleteSession(chatId),
    callOpname: (action, payload, explicitChannel) =>
      apiClient.callOpname(action, payload, explicitChannel ?? channel),
    callWpl: (action, payload, explicitChannel) =>
      apiClient.callWpl(action, payload, explicitChannel ?? channel),
    searchFaq: (query, limit) => apiClient.searchFaq(query, limit),
    ...(apiClient.adminGetSummary
      ? { adminGetSummary: apiClient.adminGetSummary.bind(apiClient) }
      : {}),
    ...(apiClient.adminListPendingTelegram
      ? { adminListPendingTelegram: apiClient.adminListPendingTelegram.bind(apiClient) }
      : {}),
    ...(apiClient.adminApprovePendingTelegram
      ? { adminApprovePendingTelegram: apiClient.adminApprovePendingTelegram.bind(apiClient) }
      : {}),
    ...(apiClient.adminDismissPendingTelegram
      ? { adminDismissPendingTelegram: apiClient.adminDismissPendingTelegram.bind(apiClient) }
      : {}),
    ...(apiClient.adminListTelegramBindings
      ? { adminListTelegramBindings: apiClient.adminListTelegramBindings.bind(apiClient) }
      : {}),
    ...(apiClient.adminUpdateTelegramBinding
      ? { adminUpdateTelegramBinding: apiClient.adminUpdateTelegramBinding.bind(apiClient) }
      : {}),
    ...(apiClient.adminListPhoneBindings
      ? { adminListPhoneBindings: apiClient.adminListPhoneBindings.bind(apiClient) }
      : {}),
    ...(apiClient.adminUpdatePhoneBinding
      ? { adminUpdatePhoneBinding: apiClient.adminUpdatePhoneBinding.bind(apiClient) }
      : {}),
    ...(apiClient.adminListAudit
      ? { adminListAudit: apiClient.adminListAudit.bind(apiClient) }
      : {})
  };
}

/**
 * Multi-channel non-trapping command router (WhatsApp + Telegram):
 *   1. Identity verification via `apps/api` (`phone_bindings` / `telegram_bindings`).
 *   2. Global escapes (`!menu`/`/menu`, `!batal`/`/batal`, `!help`/`/help`, `!status`/`/status`, `!faq`/`/faq`).
 *   3. Module switch commands (`!cari`/`/cari`, `!opname`, `!tambah`, `!lapor`, `!lanjut`, `!rekap`).
 *   4. Active wizard session continuation.
 *   5. IDLE free input (photo -> barcode/OCR scan, text -> `!cari` or menu).
 *
 * Always replies via the matching channel transport to `envelope.rawFrom`.
 */
export class CommandRouter {
  private readonly apiClient: BotApiClient;
  private readonly transports: Partial<Record<BotChannel, BotTransport>>;
  private readonly barcodeDeps: ScanProductPhotoDeps | undefined;
  private readonly dedupTtlMs: number;
  private readonly dedupMaxEntries: number;
  private readonly seenMessages = new Map<string, number>();
  private miniAppUrl: string | null;

  constructor(deps: CommandRouterDeps) {
    this.apiClient = deps.apiClient;
    this.transports = {
      ...(deps.transport ? { whatsapp: deps.transport } : {}),
      ...(deps.transports ?? {})
    };
    if (!deps.allowNoInitialTransport && !this.transports.whatsapp && !this.transports.telegram) {
      throw new Error('CommandRouter requires at least one registered BotTransport.');
    }
    this.barcodeDeps = deps.barcodeDeps;
    this.dedupTtlMs = deps.dedupTtlMs ?? DEFAULT_DEDUP_TTL_MS;
    this.dedupMaxEntries = deps.dedupMaxEntries ?? DEFAULT_DEDUP_MAX_ENTRIES;
    this.miniAppUrl = deps.miniAppUrl ?? null;
  }

  setMiniAppUrl(url: string | null): void {
    const trimmed = url?.trim().replace(/\/+$/, '') ?? '';
    this.miniAppUrl = trimmed || null;
  }

  setTransport(channel: BotChannel, transport: BotTransport | null): void {
    if (transport) {
      this.transports[channel] = transport;
    } else {
      delete this.transports[channel];
    }
  }

  private claimMessageOnce(dedupKey: string): boolean {
    const now = Date.now();
    for (const [key, expiresAt] of this.seenMessages) {
      if (expiresAt <= now) {
        this.seenMessages.delete(key);
      } else {
        break;
      }
    }

    const existingExpiry = this.seenMessages.get(dedupKey);
    if (existingExpiry !== undefined && existingExpiry > now) {
      return false;
    }

    if (this.seenMessages.size >= this.dedupMaxEntries) {
      const oldestKey = this.seenMessages.keys().next().value;
      if (oldestKey !== undefined) {
        this.seenMessages.delete(oldestKey);
      }
    }

    this.seenMessages.set(dedupKey, now + this.dedupTtlMs);
    return true;
  }

  async handleEnvelope(
    envelope: InboundEnvelope
  ): Promise<{ handled: boolean; deduplicated?: boolean; unauthorized?: boolean }> {
    const channel: BotChannel =
      envelope.channel ?? (envelope.rawFrom.startsWith('tg:') ? 'telegram' : 'whatsapp');
    const transport = this.transports[channel];
    if (!transport) {
      return { handled: false };
    }

    if (!this.claimMessageOnce(`${channel}:${envelope.messageId}`)) {
      if (envelope.callbackQueryId && transport.answerCallback) {
        void transport.answerCallback(envelope.callbackQueryId).catch(() => {});
      }
      return { handled: true, deduplicated: true };
    }

    if (envelope.callbackQueryId && transport.answerCallback) {
      void transport.answerCallback(envelope.callbackQueryId).catch(() => {});
    }

    const scopedApiClient = scopeApiClientToChannel(this.apiClient, channel);

    // 1. Identity & Authorization check (S5)
    const idRes = await scopedApiClient.resolveIdentity(
      envelope.rawFrom,
      envelope.pushName || undefined,
      {
        channel,
        telegramUserId: envelope.telegramUserId,
        username: envelope.telegramUsername
      }
    );
    if (!idRes.ok || !idRes.data) {
      await transport.sendText(
        envelope.rawFrom,
        `❌ Gagal memverifikasi identitas perangkat: ${idRes.error?.message ?? 'Gangguan internal.'}`
      );
      return { handled: true };
    }

    if (!idRes.data.authorized || !idRes.data.binding) {
      await transport.sendText(
        envelope.rawFrom,
        renderUnauthorizedView({
          channel,
          rawFrom: envelope.rawFrom,
          resolvedPhone: idRes.data.resolvedPhone,
          fromLid: envelope.fromLid,
          telegramUserId: envelope.telegramUserId ?? idRes.data.telegramUserId ?? undefined,
          telegramUsername: envelope.telegramUsername
        })
      );
      return { handled: true, unauthorized: true };
    }

    const binding = idRes.data.binding;
    const normalizedEnvelope: InboundEnvelope =
      envelope.channel === channel ? envelope : { ...envelope, channel };
    const ctx: BotFlowContext = {
      envelope: normalizedEnvelope,
      binding,
      apiClient: scopedApiClient,
      transport,
      miniAppUrl: channel === 'telegram' ? this.miniAppUrl : null,
      barcodeDeps: this.barcodeDeps
    };

    const { cmd, rest } = splitCommand(envelope.text);

    // 2. Global Escapes ALWAYS win before any active wizard step (U1)
    if (cmd === '!menu' || cmd === '!start' || cmd === 'menu') {
      await scopedApiClient.deleteSession(envelope.rawFrom);
      await transport.sendText(envelope.rawFrom, renderMainMenuView({ binding, channel }), {
        buttons: buildMainMenuKeyboard(binding, ctx.miniAppUrl)
      });
      return { handled: true };
    }

    if (cmd === '!app' || cmd === 'app') {
      await scopedApiClient.deleteSession(envelope.rawFrom);
      if (channel === 'telegram' && ctx.miniAppUrl) {
        await transport.sendText(
          envelope.rawFrom,
          [
            '📱 *Mini App Opname & WPL*',
            `Operator: *${binding.operatorName}* (${binding.role})`,
            '',
            'Ketuk tombol di bawah untuk membuka Web App langsung di dalam Telegram tanpa perlu login ulang:'
          ].join('\n'),
          { buttons: buildMiniAppLauncherKeyboard(binding, ctx.miniAppUrl) }
        );
      } else {
        await transport.sendText(
          envelope.rawFrom,
          [
            '📱 *Telegram Mini App Belum Dikonfigurasi*',
            '',
            'Telegram mewajibkan URL *HTTPS* publik untuk membuka Mini App.',
            'Minta Admin membuka web `/admin` ▸ *Panel Admin — Telegram Bot* dan mengisi kolom *Mini App URL HTTPS* (mis. URL `https://xxxx.trycloudflare.com` dari `--profile quicktunnel` atau domain HTTPS Anda).'
          ].join('\n'),
          { buttons: buildDoneKeyboard('general') }
        );
      }
      return { handled: true };
    }

    if (cmd === '!batal' || cmd === 'batal' || cmd === '!cancel') {
      const delRes = await scopedApiClient.deleteSession(envelope.rawFrom);
      const hadSession = Boolean(delRes.ok && delRes.data?.deleted);
      await transport.sendText(envelope.rawFrom, renderCancelView(hadSession, channel), {
        buttons: buildDoneKeyboard('general')
      });
      return { handled: true };
    }

    if (cmd === '!help' || cmd === '!bantuan' || cmd === 'help') {
      await transport.sendText(envelope.rawFrom, renderHelpView({ binding, channel }), {
        buttons: buildDoneKeyboard('general')
      });
      return { handled: true };
    }

    if (cmd === '!status') {
      const [opnHealth, wplHealth, sessionRes] = await Promise.all([
        scopedApiClient.callOpname('health', {}, channel),
        scopedApiClient.callWpl('health', {}, channel),
        scopedApiClient.getSession(envelope.rawFrom)
      ]);
      const activeSession =
        sessionRes.ok && sessionRes.data?.session
          ? {
              module: sessionRes.data.session.module,
              step: sessionRes.data.session.step
            }
          : null;

      await transport.sendText(
        envelope.rawFrom,
        renderStatusView({
          binding,
          opnameHealthy: opnHealth.ok,
          wplHealthy: wplHealth.ok,
          activeSession,
          channel
        }),
        { buttons: buildDoneKeyboard('general') }
      );
      return { handled: true };
    }

    // Non-destructive read-only FAQ lookup: works even mid-wizard without clearing state.
    if (cmd === '!faq' || cmd === 'faq' || cmd === '?') {
      if (!rest) {
        await transport.sendText(envelope.rawFrom, renderFaqPromptView(channel), {
          buttons: buildFaqPromptKeyboard(ctx.miniAppUrl)
        });
        return { handled: true };
      }

      const faqRes = await scopedApiClient.searchFaq(rest, 5);
      if (!faqRes.ok || !faqRes.data) {
        await transport.sendText(
          envelope.rawFrom,
          `❌ Gagal mencari FAQ: ${faqRes.error?.message ?? 'Layanan tidak tersedia.'}`
        );
        return { handled: true };
      }

      await transport.sendText(envelope.rawFrom, renderFaqResultView(faqRes.data, channel), {
        buttons: buildDoneKeyboard('general')
      });
      return { handled: true };
    }

    // 2B. Rich Sub-Menu Hubs & Admin Control Center (always exit active wizard cleanly)
    if (isAdminBotCommand(envelope.text)) {
      await scopedApiClient.deleteSession(envelope.rawFrom);
      await handleAdminBotAction(ctx, envelope.text);
      return { handled: true };
    }

    if (isInteractiveMenuCommand(envelope.text)) {
      await scopedApiClient.deleteSession(envelope.rawFrom);
      await handleInteractiveMenuAction(ctx, envelope.text);
      return { handled: true };
    }

    // 3. Explicit Module Switch Commands (cancel any active wizard first)
    const moduleCommands = new Set([
      '!cari',
      '!opname',
      '!tambah',
      '!lapor',
      '!lanjut',
      '!rekap'
    ]);

    if (moduleCommands.has(cmd)) {
      const existingRes = await scopedApiClient.getSession(envelope.rawFrom);
      const hadActive = Boolean(existingRes.ok && existingRes.data?.session);
      if (hadActive) {
        await scopedApiClient.deleteSession(envelope.rawFrom);
      }

      if (cmd === '!cari' || cmd === '!opname' || cmd === '!tambah') {
        if (!binding.allowOpname) {
          await transport.sendText(
            envelope.rawFrom,
            renderPermissionDeniedView('Stock Opname')
          );
          return { handled: true };
        }
        if (hadActive) {
          await transport.sendText(
            envelope.rawFrom,
            'Sesi sebelumnya dibatalkan. Membuka modul Stock Opname...'
          );
        }
        if (cmd === '!cari') {
          await startCari(ctx, rest);
        } else if (cmd === '!opname') {
          await startOpname(ctx, rest);
        } else {
          await startTambah(ctx);
        }
        return { handled: true };
      }

      if (!binding.allowWpl) {
        await transport.sendText(
          envelope.rawFrom,
          renderPermissionDeniedView('WPL Progress')
        );
        return { handled: true };
      }
      if (hadActive) {
        await transport.sendText(
          envelope.rawFrom,
          'Sesi sebelumnya dibatalkan. Membuka modul WPL...'
        );
      }
      if (cmd === '!lapor') {
        await startWplLapor(ctx);
      } else if (cmd === '!lanjut') {
        await startWplLanjut(ctx);
      } else if (cmd === '!rekap') {
        await runWplRekap(ctx, rest);
      }
      return { handled: true };
    }

    // 4. Active Wizard Session
    const sessionRes = await scopedApiClient.getSession(envelope.rawFrom);
    const activeSession = sessionRes.ok ? (sessionRes.data?.session ?? null) : null;
    if (activeSession) {
      if (activeSession.module === 'stock') {
        if (!binding.allowOpname) {
          await scopedApiClient.deleteSession(envelope.rawFrom);
          await transport.sendText(
            envelope.rawFrom,
            renderPermissionDeniedView('Stock Opname')
          );
          return { handled: true };
        }
        await handleStockStep(ctx, activeSession);
        return { handled: true };
      }

      if (activeSession.module === 'wpl') {
        if (!binding.allowWpl) {
          await scopedApiClient.deleteSession(envelope.rawFrom);
          await transport.sendText(
            envelope.rawFrom,
            renderPermissionDeniedView('WPL Progress')
          );
          return { handled: true };
        }
        if (activeSession.step === 'WPL_LANJUT_PICK') {
          await handleWplLanjutPick(ctx, activeSession);
        } else {
          await handleWplStep(ctx, activeSession);
        }
        return { handled: true };
      }
    }

    // 5. IDLE Free Input
    if (envelope.hasMedia) {
      if (binding.allowOpname) {
        await handlePhotoScan(ctx);
      } else {
        await transport.sendText(envelope.rawFrom, renderMainMenuView({ binding, channel }), {
          buttons: buildMainMenuKeyboard(binding, ctx.miniAppUrl)
        });
      }
      return { handled: true };
    }

    if (envelope.text !== '') {
      if (binding.allowOpname) {
        await startCari(ctx, envelope.text);
      } else {
        await transport.sendText(envelope.rawFrom, renderMainMenuView({ binding, channel }), {
          buttons: buildMainMenuKeyboard(binding, ctx.miniAppUrl)
        });
      }
      return { handled: true };
    }

    return { handled: false };
  }
}
