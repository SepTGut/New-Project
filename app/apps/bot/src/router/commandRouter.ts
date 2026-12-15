import { collapseWhitespace } from '@app/shared';
import { BotApiClient } from '../apiClient.js';
import { BotFlowContext } from '../modules/flowContext.js';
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
import { InboundEnvelope, WhatsAppTransport } from '../transport/interface.js';
import {
  renderCancelView,
  renderHelpView,
  renderMainMenuView,
  renderPermissionDeniedView,
  renderStatusView,
  renderUnauthorizedView
} from '../views/menuView.js';
import { renderFaqPromptView, renderFaqResultView } from '../views/faqView.js';

export interface CommandRouterDeps {
  apiClient: BotApiClient;
  transport: WhatsAppTransport;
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
  if (spaceIdx === -1) {
    return { cmd: collapsed.toLowerCase(), rest: '' };
  }
  return {
    cmd: collapsed.slice(0, spaceIdx).toLowerCase(),
    rest: collapsed.slice(spaceIdx + 1).trim()
  };
}

/**
 * Non-trapping command router:
 *   1. Identity verification via `apps/api` (`phone_bindings` + `@lid` resolution).
 *   2. Global escapes (`!menu`, `!batal`, `!help`, `!status`) evaluated BEFORE wizard state (U1).
 *   3. Module switch commands (`!cari`, `!opname`, `!tambah`, `!lapor`, `!lanjut`, `!rekap`).
 *   4. Active wizard session continuation.
 *   5. IDLE free input (photo -> barcode/OCR scan, text -> `!cari` or menu).
 *
 * Always replies to `envelope.rawFrom`.
 */
export class CommandRouter {
  private readonly apiClient: BotApiClient;
  private readonly transport: WhatsAppTransport;
  private readonly barcodeDeps: ScanProductPhotoDeps | undefined;
  private readonly dedupTtlMs: number;
  private readonly dedupMaxEntries: number;
  private readonly seenMessages = new Map<string, number>();

  constructor(deps: CommandRouterDeps) {
    this.apiClient = deps.apiClient;
    this.transport = deps.transport;
    this.barcodeDeps = deps.barcodeDeps;
    this.dedupTtlMs = deps.dedupTtlMs ?? DEFAULT_DEDUP_TTL_MS;
    this.dedupMaxEntries = deps.dedupMaxEntries ?? DEFAULT_DEDUP_MAX_ENTRIES;
  }

  private claimMessageOnce(messageId: string): boolean {
    const now = Date.now();
    for (const [key, expiresAt] of this.seenMessages) {
      if (expiresAt <= now) {
        this.seenMessages.delete(key);
      } else {
        break;
      }
    }

    const existingExpiry = this.seenMessages.get(messageId);
    if (existingExpiry !== undefined && existingExpiry > now) {
      return false;
    }

    if (this.seenMessages.size >= this.dedupMaxEntries) {
      const oldestKey = this.seenMessages.keys().next().value;
      if (oldestKey !== undefined) {
        this.seenMessages.delete(oldestKey);
      }
    }

    this.seenMessages.set(messageId, now + this.dedupTtlMs);
    return true;
  }

  async handleEnvelope(
    envelope: InboundEnvelope
  ): Promise<{ handled: boolean; deduplicated?: boolean; unauthorized?: boolean }> {
    if (!this.claimMessageOnce(envelope.messageId)) {
      return { handled: true, deduplicated: true };
    }

    // 1. Identity & Authorization check (S5)
    const idRes = await this.apiClient.resolveIdentity(
      envelope.rawFrom,
      envelope.pushName || undefined
    );
    if (!idRes.ok || !idRes.data) {
      await this.transport.sendText(
        envelope.rawFrom,
        `❌ Gagal memverifikasi identitas perangkat: ${idRes.error?.message ?? 'Gangguan internal.'}`
      );
      return { handled: true };
    }

    if (!idRes.data.authorized || !idRes.data.binding) {
      await this.transport.sendText(
        envelope.rawFrom,
        renderUnauthorizedView({
          rawFrom: envelope.rawFrom,
          resolvedPhone: idRes.data.resolvedPhone,
          fromLid: envelope.fromLid
        })
      );
      return { handled: true, unauthorized: true };
    }

    const binding = idRes.data.binding;
    const ctx: BotFlowContext = {
      envelope,
      binding,
      apiClient: this.apiClient,
      transport: this.transport,
      barcodeDeps: this.barcodeDeps
    };

    const { cmd, rest } = splitCommand(envelope.text);

    // 2. Global Escapes ALWAYS win before any active wizard step (U1)
    if (cmd === '!menu' || cmd === '!start' || cmd === 'menu') {
      await this.apiClient.deleteSession(envelope.rawFrom);
      await this.transport.sendText(envelope.rawFrom, renderMainMenuView({ binding }));
      return { handled: true };
    }

    if (cmd === '!batal' || cmd === 'batal' || cmd === '!cancel') {
      const delRes = await this.apiClient.deleteSession(envelope.rawFrom);
      const hadSession = Boolean(delRes.ok && delRes.data?.deleted);
      await this.transport.sendText(envelope.rawFrom, renderCancelView(hadSession));
      return { handled: true };
    }

    if (cmd === '!help' || cmd === '!bantuan' || cmd === 'help') {
      await this.transport.sendText(envelope.rawFrom, renderHelpView({ binding }));
      return { handled: true };
    }

    if (cmd === '!status') {
      const [opnHealth, wplHealth, sessionRes] = await Promise.all([
        this.apiClient.callOpname('health', {}),
        this.apiClient.callWpl('health', {}),
        this.apiClient.getSession(envelope.rawFrom)
      ]);
      const activeSession =
        sessionRes.ok && sessionRes.data?.session
          ? {
              module: sessionRes.data.session.module,
              step: sessionRes.data.session.step
            }
          : null;

      await this.transport.sendText(
        envelope.rawFrom,
        renderStatusView({
          binding,
          opnameHealthy: opnHealth.ok,
          wplHealthy: wplHealth.ok,
          activeSession
        })
      );
      return { handled: true };
    }

    // Non-destructive read-only FAQ lookup: works even mid-wizard without clearing state.
    if (cmd === '!faq' || cmd === 'faq' || cmd === '?') {
      if (!rest) {
        await this.transport.sendText(envelope.rawFrom, renderFaqPromptView());
        return { handled: true };
      }

      const faqRes = await this.apiClient.searchFaq(rest, 5);
      if (!faqRes.ok || !faqRes.data) {
        await this.transport.sendText(
          envelope.rawFrom,
          `❌ Gagal mencari FAQ: ${faqRes.error?.message ?? 'Layanan tidak tersedia.'}`
        );
        return { handled: true };
      }

      await this.transport.sendText(envelope.rawFrom, renderFaqResultView(faqRes.data));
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
      const existingRes = await this.apiClient.getSession(envelope.rawFrom);
      const hadActive = Boolean(existingRes.ok && existingRes.data?.session);
      if (hadActive) {
        await this.apiClient.deleteSession(envelope.rawFrom);
      }

      if (cmd === '!cari' || cmd === '!opname' || cmd === '!tambah') {
        if (!binding.allowOpname) {
          await this.transport.sendText(
            envelope.rawFrom,
            renderPermissionDeniedView('Stock Opname')
          );
          return { handled: true };
        }
        if (hadActive) {
          await this.transport.sendText(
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
        await this.transport.sendText(
          envelope.rawFrom,
          renderPermissionDeniedView('WPL Progress')
        );
        return { handled: true };
      }
      if (hadActive) {
        await this.transport.sendText(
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
    const sessionRes = await this.apiClient.getSession(envelope.rawFrom);
    const activeSession = sessionRes.ok ? (sessionRes.data?.session ?? null) : null;
    if (activeSession) {
      if (activeSession.module === 'stock') {
        if (!binding.allowOpname) {
          await this.apiClient.deleteSession(envelope.rawFrom);
          await this.transport.sendText(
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
          await this.apiClient.deleteSession(envelope.rawFrom);
          await this.transport.sendText(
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
        await this.transport.sendText(envelope.rawFrom, renderMainMenuView({ binding }));
      }
      return { handled: true };
    }

    if (envelope.text !== '') {
      if (binding.allowOpname) {
        await startCari(ctx, envelope.text);
      } else {
        await this.transport.sendText(envelope.rawFrom, renderMainMenuView({ binding }));
      }
      return { handled: true };
    }

    return { handled: false };
  }
}
