import { DatabaseSync } from 'node:sqlite';
import {
  OpnameGasClient,
  WplGasClient,
  opnameCreateItemInputSchema,
  opnameMovementInputSchema,
  opnameSetBadInputSchema,
  wplReportInputSchema
} from '@app/shared';
import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { recordAuditEvent } from '../db/repositories/auditRepo.js';
import {
  findLidMapping,
  findPhoneBinding,
  normalizePhoneDigits,
  upsertLidMapping
} from '../db/repositories/bindingRepo.js';
import {
  deleteWizardSession,
  getWizardSession,
  putWizardSession
} from '../db/repositories/wizardSessionRepo.js';
import { searchDualFaq } from '../db/repositories/faqRepo.js';
import { AuthGuards } from '../modules/auth/middleware.js';
import { WahaClient } from '../modules/bot-bridge/wahaClient.js';
import { errEnvelope, mapGasErrorToHttpStatus, okEnvelope } from '../modules/envelope.js';
import { GasBridge } from '../modules/gas/gasBridge.js';

export interface InternalBotRouteDeps {
  db: DatabaseSync;
  opnameClient: OpnameGasClient;
  wplClient: WplGasClient;
  wahaClient: WahaClient;
  gasBridge: GasBridge;
  guards: AuthGuards;
}

const resolveIdentityBodySchema = z.object({
  rawFrom: z.string().trim().min(1),
  pushName: z.string().trim().optional()
});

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
    // ── Identity & LID Resolution ─────────────────────────────────────────────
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

        const { rawFrom, pushName } = parsed.data;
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
              rawFrom,
              resolvedPhone,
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
              channel: 'whatsapp',
              target: payload.id ?? payload.key ?? String(payload.no ?? ''),
              execute: () => deps.opnameClient.apply(payload),
              requestId: request.id
            });
            return reply.code(res.status).send(res.envelope);
          }
          case 'add': {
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
              channel: 'whatsapp',
              target: payload.spesification,
              execute: () => deps.opnameClient.add(payload),
              requestId: request.id
            });
            return reply.code(res.status).send(res.envelope);
          }
          case 'setBad': {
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
              channel: 'whatsapp',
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
            const parsed = wplReportInputSchema.safeParse({
              ...body,
              source: 'whatsapp'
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
              channel: 'whatsapp',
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
  };
}
