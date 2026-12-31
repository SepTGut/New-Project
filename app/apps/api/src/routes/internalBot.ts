import { DatabaseSync } from 'node:sqlite';
import {
  ApiEnv,
  BotChannel,
  OpnameGasClient,
  WplGasClient,
  appRoleSchema,
  opnameCreateItemInputSchema,
  opnameMovementInputSchema,
  opnameSetBadInputSchema,
  wplReportInputSchema
} from '@app/shared';
import { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { listAuditEvents, recordAuditEvent } from '../db/repositories/auditRepo.js';
import {
  findLidMapping,
  findPhoneBinding,
  listPendingLids,
  listPhoneBindings,
  normalizePhoneDigits,
  updatePhoneBinding,
  upsertLidMapping
} from '../db/repositories/bindingRepo.js';
import {
  deletePendingTelegramUser,
  findPendingTelegramUser,
  findTelegramBinding,
  listPendingTelegramUsers,
  listTelegramBindings,
  normalizeTelegramUserId,
  updateTelegramBinding,
  upsertPendingTelegramUser,
  upsertTelegramBinding
} from '../db/repositories/telegramBindingRepo.js';
import { resolveEffectiveTelegramConfig } from '../db/repositories/telegramConfigRepo.js';
import {
  deleteWizardSession,
  getWizardSession,
  putWizardSession
} from '../db/repositories/wizardSessionRepo.js';
import { searchDualFaq } from '../db/repositories/faqRepo.js';
import { checkDatabaseHealth } from '../db/sqlite.js';
import { AuthGuards } from '../modules/auth/middleware.js';
import { TelegramAdminClient } from '../modules/bot-bridge/telegramAdminClient.js';
import { resolveTelegramStatus } from '../modules/bot-bridge/telegramStatusHelper.js';
import { WahaClient } from '../modules/bot-bridge/wahaClient.js';
import { errEnvelope, mapGasErrorToHttpStatus, okEnvelope } from '../modules/envelope.js';
import { GasBridge } from '../modules/gas/gasBridge.js';

export interface InternalBotRouteDeps {
  db: DatabaseSync;
  env?: ApiEnv | undefined;
  opnameClient: OpnameGasClient;
  wplClient: WplGasClient;
  wahaClient: WahaClient;
  waEnabled?: boolean | undefined;
  telegramClient?: TelegramAdminClient | undefined;
  telegramFetchImpl?: typeof fetch | undefined;
  gasBridge: GasBridge;
  guards: AuthGuards;
}

type AdminBotActor =
  | { ok: true; channel: 'telegram'; actorId: string; operatorName: string }
  | { ok: true; channel: 'whatsapp'; actorId: string; operatorName: string }
  | { ok: false };

function readSingleHeaderValue(raw: string | string[] | undefined): string {
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' ? val.trim() : '';
}

function verifyAdminBotActor(db: DatabaseSync, request: FastifyRequest): AdminBotActor {
  const channel = readSingleHeaderValue(request.headers['x-bot-actor-channel']);
  const actorId = readSingleHeaderValue(request.headers['x-bot-actor-id']);
  if (!actorId) return { ok: false };

  if (channel === 'telegram') {
    const cleanTgId = normalizeTelegramUserId(actorId);
    const binding = cleanTgId ? findTelegramBinding(db, cleanTgId) : null;
    if (!binding || !binding.active || binding.role !== 'admin') {
      return { ok: false };
    }
    return {
      ok: true,
      channel: 'telegram',
      actorId: binding.telegramUserId,
      operatorName: binding.operatorName
    };
  }

  if (channel === 'whatsapp') {
    const cleanPhone = normalizePhoneDigits(actorId);
    const binding = cleanPhone ? findPhoneBinding(db, cleanPhone) : null;
    if (!binding || !binding.active || binding.role !== 'admin') {
      return { ok: false };
    }
    return {
      ok: true,
      channel: 'whatsapp',
      actorId: binding.phoneE164,
      operatorName: binding.operatorName
    };
  }

  return { ok: false };
}

const approvePendingBotSchema = z.object({
  operatorName: z.string().trim().min(1).max(80).optional(),
  role: appRoleSchema.default('teknisi'),
  allowOpname: z.boolean().default(false),
  allowWpl: z.boolean().default(true)
});

const patchBindingBotSchema = z.object({
  active: z.boolean().optional(),
  role: appRoleSchema.optional(),
  allowOpname: z.boolean().optional(),
  allowWpl: z.boolean().optional()
});

const resolveIdentityBodySchema = z.object({
  channel: z.enum(['whatsapp', 'telegram']).default('whatsapp'),
  rawFrom: z.string().trim().min(1),
  telegramUserId: z.string().trim().optional(),
  username: z.string().trim().optional(),
  pushName: z.string().trim().optional()
});

function resolveBotChannelHeader(rawHeader: string | string[] | undefined): BotChannel {
  const value = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  return value === 'telegram' ? 'telegram' : 'whatsapp';
}

const putSessionBodySchema = z.object({
  module: z.enum(['stock', 'wpl']),
  step: z.string().trim().min(1),
  state: z.record(z.string(), z.unknown()),
  ttlSeconds: z.number().int().positive().max(86400).optional()
});

const FORBIDDEN_OPNAME_ACTIONS = new Set([
  'setup',
  'opnameSetup',
  'opname.setup',
  'format',
  'opnameFormat',
  'opname.format',
  'opnameRunTests',
  'clean_sheets',
  'sort',
  'opname.sort',
  'refreshStatus',
  'opname.refreshStatus'
]);

const FORBIDDEN_WPL_ACTIONS = new Set([
  'setup',
  'wplSetup',
  'wpl.setup',
  'format',
  'wplFormat',
  'wpl.format',
  'wplSeedDummyData',
  'wplClearDummyData',
  'master.sync',
  'wpl.master.sync',
  'svcCreateMasterTemplate'
]);

export function createInternalBotRoutes(deps: InternalBotRouteDeps): FastifyPluginAsync {
  const internalOnly = [deps.guards.requireInternalBotSecret];

  return async (app) => {
    // ── Identity & Channel Resolution ─────────────────────────────────────────
    app.post(
      '/internal/bot/identity/resolve',
      { preHandler: internalOnly },
      async (request, reply) => {
        const parsed = resolveIdentityBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'rawFrom wajib diisi.', request.id));
        }

        const { channel, rawFrom, telegramUserId, username, pushName } = parsed.data;

        if (channel === 'telegram' || rawFrom.startsWith('tg:')) {
          const cleanTgId = normalizeTelegramUserId(telegramUserId || rawFrom);
          const tgBinding = cleanTgId ? findTelegramBinding(deps.db, cleanTgId) : null;

          if (!tgBinding && cleanTgId) {
            upsertPendingTelegramUser(deps.db, {
              telegramUserId: cleanTgId,
              chatId: rawFrom,
              username: username ?? null,
              displayName: pushName ?? null
            });
          }

          const authorized = Boolean(tgBinding && tgBinding.active);
          return reply.code(200).send(
            okEnvelope(
              {
                channel: 'telegram',
                rawFrom,
                resolvedPhone: null,
                telegramUserId: cleanTgId || null,
                binding: tgBinding
                  ? {
                      channel: 'telegram',
                      phoneE164: '',
                      telegramUserId: tgBinding.telegramUserId,
                      telegramUsername: tgBinding.username ?? null,
                      operatorName: tgBinding.operatorName,
                      role: tgBinding.role,
                      allowOpname: tgBinding.allowOpname,
                      allowWpl: tgBinding.allowWpl,
                      active: tgBinding.active
                    }
                  : null,
                authorized
              },
              request.id
            )
          );
        }

        let resolvedPhone: string | null = null;

        if (rawFrom.endsWith('@c.us') || rawFrom.endsWith('@s.whatsapp.net')) {
          const digits = normalizePhoneDigits(rawFrom.split('@')[0] ?? '');
          if (digits.length >= 8 && digits.length <= 15) {
            resolvedPhone = digits;
          }
        } else if (rawFrom.endsWith('@lid')) {
          const cached = findLidMapping(deps.db, rawFrom);
          if (cached?.phoneE164) {
            resolvedPhone = cached.phoneE164;
            upsertLidMapping(deps.db, {
              lid: rawFrom,
              pushName,
              source: cached.source
            });
          } else {
            const wahaResolved = await deps.wahaClient.resolveLid(rawFrom);
            if (wahaResolved) {
              resolvedPhone = normalizePhoneDigits(wahaResolved);
            }
            upsertLidMapping(deps.db, {
              lid: rawFrom,
              phoneE164: resolvedPhone,
              pushName,
              source: resolvedPhone ? 'waha-api' : 'webhook-seen'
            });
          }
        } else {
          const digits = normalizePhoneDigits(rawFrom);
          if (/^\d{8,15}$/.test(digits)) {
            resolvedPhone = digits;
          }
        }

        const binding = resolvedPhone ? findPhoneBinding(deps.db, resolvedPhone) : null;
        const authorized = Boolean(binding && binding.active);

        return reply.code(200).send(
          okEnvelope(
            {
              channel: 'whatsapp',
              rawFrom,
              resolvedPhone,
              telegramUserId: null,
              binding,
              authorized
            },
            request.id
          )
        );
      }
    );

    // ── Wizard Session Persistence ────────────────────────────────────────────
    app.get<{ Params: { chatId: string } }>(
      '/internal/bot/sessions/:chatId',
      { preHandler: internalOnly },
      async (request, reply) => {
        const chatId = decodeURIComponent(request.params.chatId);
        const session = getWizardSession(deps.db, chatId);
        return reply.code(200).send(okEnvelope({ session }, request.id));
      }
    );

    app.put<{ Params: { chatId: string } }>(
      '/internal/bot/sessions/:chatId',
      { preHandler: internalOnly },
      async (request, reply) => {
        const chatId = decodeURIComponent(request.params.chatId).trim();
        if (!chatId) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'chatId wajib diisi.', request.id));
        }

        const parsed = putSessionBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Payload sesi wizard tidak valid.', request.id));
        }

        const saved = putWizardSession(
          deps.db,
          chatId,
          parsed.data.module,
          parsed.data.step,
          parsed.data.state,
          parsed.data.ttlSeconds ?? 900
        );
        return reply.code(200).send(okEnvelope({ session: saved }, request.id));
      }
    );

    app.delete<{ Params: { chatId: string } }>(
      '/internal/bot/sessions/:chatId',
      { preHandler: internalOnly },
      async (request, reply) => {
        const chatId = decodeURIComponent(request.params.chatId);
        const deleted = deleteWizardSession(deps.db, chatId);
        return reply.code(200).send(okEnvelope({ deleted }, request.id));
      }
    );

    // ── Internal Bot GAS Proxy: Opname ────────────────────────────────────────
    app.post<{ Params: { action: string } }>(
      '/internal/bot/gas/opname/:action',
      { preHandler: internalOnly },
      async (request, reply) => {
        const action = request.params.action.trim();
        if (FORBIDDEN_OPNAME_ACTIONS.has(action)) {
          return reply
            .code(403)
            .send(
              errEnvelope(
                'ACTION_FORBIDDEN',
                `Action "${action}" tidak diizinkan melalui bot bridge.`,
                request.id
              )
            );
        }

        const body =
          request.body !== null && typeof request.body === 'object' && !Array.isArray(request.body)
            ? (request.body as Record<string, unknown>)
            : {};

        switch (action) {
          case 'health': {
            const res = await deps.gasBridge.callReadDirect(
              () => deps.opnameClient.health(),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'list': {
            const res = await deps.gasBridge.callReadWithCache(
              'opname:list',
              () => deps.opnameClient.list(),
              request.id,
              180
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'get': {
            const key = body.key ?? body.id ?? body.no ?? '';
            const res = await deps.gasBridge.callReadDirect(
              () => deps.opnameClient.get(String(key)),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'search': {
            const query = typeof body.query === 'string' ? body.query : '';
            const limit = typeof body.limit === 'number' ? body.limit : undefined;
            const res = await deps.gasBridge.callReadDirect(
              () => deps.opnameClient.search(query, limit),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'logs': {
            const limit = typeof body.limit === 'number' ? body.limit : undefined;
            const res = await deps.gasBridge.callReadDirect(
              () => deps.opnameClient.logs(limit),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'apply': {
            const channel = resolveBotChannelHeader(request.headers['x-bot-channel']);
            const parsed = opnameMovementInputSchema.safeParse(body);
            if (!parsed.success) {
              return reply
                .code(400)
                .send(
                  errEnvelope(
                    'VALIDATION',
                    parsed.error.issues[0]?.message ?? 'Payload opname.apply tidak valid.',
                    request.id
                  )
                );
            }
            const payload = parsed.data;
            const res = await deps.gasBridge.executeIdempotentWrite({
              txnId: payload.txnId,
              action: 'opname.apply',
              actor: payload.by,
              channel,
              target: payload.id ?? payload.key ?? String(payload.no ?? ''),
              execute: () => deps.opnameClient.apply(payload),
              requestId: request.id
            });
            return reply.code(res.status).send(res.envelope);
          }
          case 'add': {
            const channel = resolveBotChannelHeader(request.headers['x-bot-channel']);
            const parsed = opnameCreateItemInputSchema.safeParse(body);
            if (!parsed.success) {
              return reply
                .code(400)
                .send(
                  errEnvelope(
                    'VALIDATION',
                    parsed.error.issues[0]?.message ?? 'Payload opname.add tidak valid.',
                    request.id
                  )
                );
            }
            const payload = parsed.data;
            const res = await deps.gasBridge.executeIdempotentWrite({
              txnId: payload.txnId,
              action: 'opname.add',
              actor: payload.by,
              channel,
              target: payload.spesification,
              execute: () => deps.opnameClient.add(payload),
              requestId: request.id
            });
            return reply.code(res.status).send(res.envelope);
          }
          case 'setBad': {
            const channel = resolveBotChannelHeader(request.headers['x-bot-channel']);
            const parsed = opnameSetBadInputSchema.safeParse(body);
            if (!parsed.success) {
              return reply
                .code(400)
                .send(
                  errEnvelope(
                    'VALIDATION',
                    parsed.error.issues[0]?.message ?? 'Payload opname.setBad tidak valid.',
                    request.id
                  )
                );
            }
            const gasRes = await deps.opnameClient.setBad(parsed.data);
            recordAuditEvent(deps.db, {
              actor: parsed.data.by,
              channel,
              action: 'opname.setBad',
              target: parsed.data.id ?? parsed.data.key ?? String(parsed.data.no ?? ''),
              ok: gasRes.ok,
              detail: { bad: parsed.data.bad, gasCode: gasRes.meta.gasCode }
            });
            if (gasRes.ok && gasRes.data !== null) {
              return reply.code(200).send(okEnvelope(gasRes.data, request.id, 'gas-live'));
            }
            const code = gasRes.error?.code ?? 'INTERNAL_ERROR';
            const gasCode = gasRes.meta.gasCode ?? code;
            return reply
              .code(mapGasErrorToHttpStatus(gasCode))
              .send(
                errEnvelope(code, gasRes.error?.message ?? 'Gagal setBad.', request.id, { gasCode })
              );
          }
          case 'rememberOperator': {
            const name = typeof body.name === 'string' ? body.name.trim() : '';
            if (!name) {
              return reply
                .code(400)
                .send(errEnvelope('VALIDATION', 'Nama operator wajib diisi.', request.id));
            }
            const res = await deps.gasBridge.callReadDirect(
              () => deps.opnameClient.rememberOperator(name),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          default:
            return reply
              .code(400)
              .send(errEnvelope('UNKNOWN_ACTION', `Action Opname tidak dikenal: ${action}`, request.id));
        }
      }
    );

    // ── Internal Bot GAS Proxy: WPL ───────────────────────────────────────────
    app.post<{ Params: { action: string } }>(
      '/internal/bot/gas/wpl/:action',
      { preHandler: internalOnly },
      async (request, reply) => {
        const action = request.params.action.trim();
        if (FORBIDDEN_WPL_ACTIONS.has(action)) {
          return reply
            .code(403)
            .send(
              errEnvelope(
                'ACTION_FORBIDDEN',
                `Action "${action}" tidak diizinkan melalui bot bridge.`,
                request.id
              )
            );
        }

        const body =
          request.body !== null && typeof request.body === 'object' && !Array.isArray(request.body)
            ? (request.body as Record<string, unknown>)
            : {};

        switch (action) {
          case 'health': {
            const res = await deps.gasBridge.callReadDirect(
              () => deps.wplClient.health(),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'bootstrap': {
            const res = await deps.gasBridge.callReadWithCache(
              'wpl:bootstrap',
              () => deps.wplClient.bootstrap(),
              request.id,
              300
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'master.list': {
            const filter = {
              ...(typeof body.gedung === 'string' && body.gedung ? { gedung: body.gedung } : {}),
              ...(typeof body.sub === 'string' && body.sub ? { sub: body.sub } : {}),
              ...(typeof body.query === 'string' && body.query ? { query: body.query } : {})
            };
            const res = await deps.gasBridge.callReadDirect(
              () => deps.wplClient.listMaster(filter),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'jobs.list': {
            const onlyOpen = typeof body.onlyOpen === 'boolean' ? body.onlyOpen : true;
            const res = await deps.gasBridge.callReadDirect(
              () => deps.wplClient.listJobs(onlyOpen),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'jobs.detail': {
            const idPekerjaan = typeof body.idPekerjaan === 'string' ? body.idPekerjaan.trim() : '';
            if (!idPekerjaan) {
              return reply
                .code(400)
                .send(errEnvelope('VALIDATION', 'idPekerjaan wajib diisi.', request.id));
            }
            const res = await deps.gasBridge.callReadDirect(
              () => deps.wplClient.getJobDetail(idPekerjaan),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'volume.calc': {
            const done = body.done as string | number;
            const target = body.target as string | number;
            const res = await deps.gasBridge.callReadDirect(
              () => deps.wplClient.calcVolume(done, target),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'report.submit': {
            const channel = resolveBotChannelHeader(request.headers['x-bot-channel']);
            const parsed = wplReportInputSchema.safeParse({
              ...body,
              source: channel
            });
            if (!parsed.success) {
              return reply
                .code(400)
                .send(
                  errEnvelope(
                    'VALIDATION',
                    parsed.error.issues[0]?.message ?? 'Payload wpl.report.submit tidak valid.',
                    request.id
                  )
                );
            }
            const payload = parsed.data;
            const res = await deps.gasBridge.executeIdempotentWrite({
              txnId: payload.txnId,
              action: 'wpl.report.submit',
              actor: payload.user,
              channel,
              target: payload.lokasi,
              execute: () => deps.wplClient.submitReport(payload),
              requestId: request.id
            });
            return reply.code(res.status).send(res.envelope);
          }
          case 'report.recent': {
            const limit = typeof body.limit === 'number' ? body.limit : undefined;
            const res = await deps.gasBridge.callReadDirect(
              () => deps.wplClient.recentReports(limit),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'report.search': {
            const query = typeof body.query === 'string' ? body.query : '';
            const limit = typeof body.limit === 'number' ? body.limit : undefined;
            const res = await deps.gasBridge.callReadDirect(
              () => deps.wplClient.searchReports(query, limit),
              request.id
            );
            return reply.code(res.status).send(res.envelope);
          }
          case 'rekap': {
            const res = await deps.gasBridge.callReadWithCache(
              'wpl:rekap',
              () => deps.wplClient.getRekap(),
              request.id,
              120
            );
            return reply.code(res.status).send(res.envelope);
          }
          default:
            return reply
              .code(400)
              .send(errEnvelope('UNKNOWN_ACTION', `Action WPL tidak dikenal: ${action}`, request.id));
        }
      }
    );

    // ── Dual-Engine FAQ & Procurement Search ──────────────────────────────────
    app.post(
      '/internal/bot/faq/search',
      { preHandler: internalOnly },
      async (request, reply) => {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const query = typeof body.query === 'string' ? body.query : '';
        const rawLimit = typeof body.limit === 'number' && Number.isFinite(body.limit) ? body.limit : 5;
        const clampedLimit = Math.max(1, Math.min(Math.floor(rawLimit), 10));
        const result = searchDualFaq(deps.db, query, {
          sopLimit: clampedLimit,
          procurementLimit: clampedLimit
        });
        return reply.code(200).send(okEnvelope(result, request.id, 'api-cache'));
      }
    );

    // ── Effective Telegram Runtime Configuration ──────────────────────────────
    app.get(
      '/internal/bot/telegram/config',
      { preHandler: internalOnly },
      async (request, reply) => {
        const encryptionSecret = deps.env?.INTERNAL_BOT_SECRET ?? '';
        const effective = resolveEffectiveTelegramConfig(
          deps.db,
          {
            enabled: deps.env?.TELEGRAM_ENABLED ?? false,
            botToken: deps.env?.TELEGRAM_BOT_TOKEN ?? '',
            mode: deps.env?.TELEGRAM_MODE ?? 'polling',
            webhookUrl: deps.env?.TELEGRAM_WEBHOOK_URL ?? '',
            webhookSecret: deps.env?.TELEGRAM_WEBHOOK_SECRET ?? '',
            allowGroups: deps.env?.TELEGRAM_ALLOW_GROUPS ?? false,
            miniAppUrl: deps.env?.TELEGRAM_MINI_APP_URL ?? ''
          },
          encryptionSecret
        );

        return reply.code(200).send(
          okEnvelope(
            {
              enabled: effective.enabled,
              botToken: effective.botToken,
              mode: effective.mode,
              webhookUrl: effective.webhookUrl,
              webhookSecret: effective.webhookSecret,
              allowGroups: effective.allowGroups,
              miniAppUrl: effective.miniAppUrl,
              source: effective.source
            },
            request.id
          )
        );
      }
    );

    // ── Bot Admin Control Center (RBAC: active role='admin') ───────────────────
    const waEnabled = deps.waEnabled ?? deps.env?.WA_ENABLED ?? true;

    app.get('/internal/bot/admin/summary', { preHandler: internalOnly }, async (request, reply) => {
      const actor = verifyAdminBotActor(deps.db, request);
      if (!actor.ok) {
        return reply
          .code(403)
          .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
      }

      const sqliteOk = checkDatabaseHealth(deps.db);
      const [opnProbe, wplProbe, wahaProbe, telegramProbe] = await Promise.allSettled([
        deps.opnameClient.health(),
        deps.wplClient.health(),
        waEnabled ? deps.wahaClient.getStatus() : Promise.resolve({ name: '', status: 'DISABLED' }),
        resolveTelegramStatus({
          db: deps.db,
          env: deps.env,
          telegramClient: deps.telegramClient,
          telegramFetchImpl: deps.telegramFetchImpl
        })
      ]);

      const pendingTg = listPendingTelegramUsers(deps.db);
      const pendingLids = listPendingLids(deps.db);
      const tgBindings = listTelegramBindings(deps.db);
      const phoneBindings = listPhoneBindings(deps.db);

      const telegram =
        telegramProbe.status === 'fulfilled'
          ? telegramProbe.value
          : {
              enabled: false,
              mode: 'polling' as const,
              ok: false,
              bot: null,
              webhookUrl: null,
              error: String(telegramProbe.reason)
            };

      return reply.code(200).send(
        okEnvelope(
          {
            sqliteOk,
            waEnabled,
            waha: !waEnabled
              ? { ok: true, status: 'DISABLED' }
              : wahaProbe.status === 'fulfilled'
                ? { ok: wahaProbe.value.status === 'WORKING', status: wahaProbe.value.status }
                : { ok: false, status: 'UNREACHABLE' },
            telegram,
            opnameHealthy: opnProbe.status === 'fulfilled' && Boolean(opnProbe.value.ok),
            wplHealthy: wplProbe.status === 'fulfilled' && Boolean(wplProbe.value.ok),
            counts: {
              pendingTelegram: pendingTg.length,
              pendingLids: pendingLids.length,
              telegramBindings: tgBindings.length,
              activeTelegramBindings: tgBindings.filter((b) => b.active).length,
              phoneBindings: phoneBindings.length,
              activePhoneBindings: phoneBindings.filter((b) => b.active).length
            }
          },
          request.id
        )
      );
    });

    app.get(
      '/internal/bot/admin/pending-telegram',
      { preHandler: internalOnly },
      async (request, reply) => {
        const actor = verifyAdminBotActor(deps.db, request);
        if (!actor.ok) {
          return reply
            .code(403)
            .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
        }
        return reply.code(200).send(okEnvelope(listPendingTelegramUsers(deps.db), request.id));
      }
    );

    app.post<{ Params: { telegramUserId: string } }>(
      '/internal/bot/admin/pending-telegram/:telegramUserId/approve',
      { preHandler: internalOnly },
      async (request, reply) => {
        const actor = verifyAdminBotActor(deps.db, request);
        if (!actor.ok) {
          return reply
            .code(403)
            .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
        }

        const cleanTgId = normalizeTelegramUserId(request.params.telegramUserId);
        if (!cleanTgId) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Telegram User ID tidak valid.', request.id));
        }

        const parsed = approvePendingBotSchema.safeParse(request.body ?? {});
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Payload persetujuan tidak valid.',
                request.id
              )
            );
        }

        const pending = findPendingTelegramUser(deps.db, cleanTgId);
        if (!pending) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Pengguna Telegram pending tidak ditemukan.', request.id));
        }

        const fallbackName =
          pending.displayName ||
          (pending.username ? `@${pending.username}` : `Telegram ${cleanTgId}`);
        const operatorName = (parsed.data.operatorName || fallbackName).trim().slice(0, 80);

        const saved = upsertTelegramBinding(deps.db, {
          telegramUserId: cleanTgId,
          username: pending.username,
          displayName: pending.displayName,
          operatorName,
          role: parsed.data.role,
          allowOpname: parsed.data.allowOpname,
          allowWpl: parsed.data.allowWpl,
          active: true,
          boundBy: actor.operatorName
        });

        recordAuditEvent(deps.db, {
          actor: actor.operatorName,
          channel: actor.channel,
          action: 'bot.admin.telegram_pending.approve',
          target: cleanTgId,
          ok: true,
          detail: {
            operatorName: saved.operatorName,
            role: saved.role,
            allowOpname: saved.allowOpname,
            allowWpl: saved.allowWpl
          }
        });

        return reply.code(200).send(okEnvelope(saved, request.id));
      }
    );

    app.delete<{ Params: { telegramUserId: string } }>(
      '/internal/bot/admin/pending-telegram/:telegramUserId',
      { preHandler: internalOnly },
      async (request, reply) => {
        const actor = verifyAdminBotActor(deps.db, request);
        if (!actor.ok) {
          return reply
            .code(403)
            .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
        }

        const cleanTgId = normalizeTelegramUserId(request.params.telegramUserId);
        const deleted = deletePendingTelegramUser(deps.db, cleanTgId);
        if (!deleted) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Pengguna Telegram pending tidak ditemukan.', request.id));
        }

        recordAuditEvent(deps.db, {
          actor: actor.operatorName,
          channel: actor.channel,
          action: 'bot.admin.telegram_pending.dismiss',
          target: cleanTgId,
          ok: true
        });

        return reply
          .code(200)
          .send(okEnvelope({ deleted: true, telegramUserId: cleanTgId }, request.id));
      }
    );

    app.get(
      '/internal/bot/admin/telegram-bindings',
      { preHandler: internalOnly },
      async (request, reply) => {
        const actor = verifyAdminBotActor(deps.db, request);
        if (!actor.ok) {
          return reply
            .code(403)
            .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
        }
        return reply.code(200).send(okEnvelope(listTelegramBindings(deps.db), request.id));
      }
    );

    app.patch<{ Params: { telegramUserId: string } }>(
      '/internal/bot/admin/telegram-bindings/:telegramUserId',
      { preHandler: internalOnly },
      async (request, reply) => {
        const actor = verifyAdminBotActor(deps.db, request);
        if (!actor.ok) {
          return reply
            .code(403)
            .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
        }

        const cleanTgId = normalizeTelegramUserId(request.params.telegramUserId);
        if (!cleanTgId) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Telegram User ID tidak valid.', request.id));
        }

        const parsed = patchBindingBotSchema.safeParse(request.body ?? {});
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Patch binding Telegram tidak valid.',
                request.id
              )
            );
        }

        if (
          actor.channel === 'telegram' &&
          actor.actorId === cleanTgId &&
          (parsed.data.active === false ||
            (parsed.data.role !== undefined && parsed.data.role !== 'admin'))
        ) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                'Admin tidak dapat menonaktifkan atau menurunkan role akunnya sendiri.',
                request.id
              )
            );
        }

        const updated = updateTelegramBinding(deps.db, cleanTgId, {
          active: parsed.data.active,
          role: parsed.data.role,
          allowOpname: parsed.data.allowOpname,
          allowWpl: parsed.data.allowWpl,
          boundBy: actor.operatorName
        });

        if (!updated) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Binding Telegram tidak ditemukan.', request.id));
        }

        recordAuditEvent(deps.db, {
          actor: actor.operatorName,
          channel: actor.channel,
          action: 'bot.admin.telegram_binding.update',
          target: updated.telegramUserId,
          ok: true,
          detail: {
            role: updated.role,
            allowOpname: updated.allowOpname,
            allowWpl: updated.allowWpl,
            active: updated.active
          }
        });

        return reply.code(200).send(okEnvelope(updated, request.id));
      }
    );

    app.get(
      '/internal/bot/admin/phone-bindings',
      { preHandler: internalOnly },
      async (request, reply) => {
        const actor = verifyAdminBotActor(deps.db, request);
        if (!actor.ok) {
          return reply
            .code(403)
            .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
        }
        return reply.code(200).send(
          okEnvelope(
            {
              bindings: listPhoneBindings(deps.db),
              pendingLids: listPendingLids(deps.db)
            },
            request.id
          )
        );
      }
    );

    app.patch<{ Params: { phoneE164: string } }>(
      '/internal/bot/admin/phone-bindings/:phoneE164',
      { preHandler: internalOnly },
      async (request, reply) => {
        const actor = verifyAdminBotActor(deps.db, request);
        if (!actor.ok) {
          return reply
            .code(403)
            .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
        }

        const cleanPhone = normalizePhoneDigits(request.params.phoneE164);
        if (!cleanPhone) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Nomor WA tidak valid.', request.id));
        }

        const parsed = patchBindingBotSchema.safeParse(request.body ?? {});
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Patch binding WA tidak valid.',
                request.id
              )
            );
        }

        if (
          actor.channel === 'whatsapp' &&
          actor.actorId === cleanPhone &&
          (parsed.data.active === false ||
            (parsed.data.role !== undefined && parsed.data.role !== 'admin'))
        ) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                'Admin tidak dapat menonaktifkan atau menurunkan role akunnya sendiri.',
                request.id
              )
            );
        }

        const updated = updatePhoneBinding(deps.db, cleanPhone, {
          active: parsed.data.active,
          role: parsed.data.role,
          allowOpname: parsed.data.allowOpname,
          allowWpl: parsed.data.allowWpl,
          boundBy: actor.operatorName
        });

        if (!updated) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Binding WA tidak ditemukan.', request.id));
        }

        recordAuditEvent(deps.db, {
          actor: actor.operatorName,
          channel: actor.channel,
          action: 'bot.admin.phone_binding.update',
          target: updated.phoneE164,
          ok: true,
          detail: {
            role: updated.role,
            allowOpname: updated.allowOpname,
            allowWpl: updated.allowWpl,
            active: updated.active
          }
        });

        return reply.code(200).send(okEnvelope(updated, request.id));
      }
    );

    app.get('/internal/bot/admin/audit', { preHandler: internalOnly }, async (request, reply) => {
      const actor = verifyAdminBotActor(deps.db, request);
      if (!actor.ok) {
        return reply
          .code(403)
          .send(errEnvelope('FORBIDDEN', 'Akses khusus admin diperlukan.', request.id));
      }

      const rawLimit = Number((request.query as { limit?: string } | undefined)?.limit ?? 15);
      const limit = Number.isFinite(rawLimit)
        ? Math.max(1, Math.min(Math.floor(rawLimit), 30))
        : 15;
      return reply.code(200).send(okEnvelope(listAuditEvents(deps.db, limit), request.id));
    });
  };
}
