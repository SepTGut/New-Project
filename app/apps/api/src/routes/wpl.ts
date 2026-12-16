import { DatabaseSync } from 'node:sqlite';
import {
  TXN_ID_PATTERN,
  WplGasClient,
  WplMasterFilter,
  wplAstatusSchema,
  wplJobStatusSchema,
  wplReportInputSchema,
  wplStatusPerdaySchema
} from '@app/shared';
import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { recordAuditEvent } from '../db/repositories/auditRepo.js';
import { setReadCache } from '../db/repositories/readCacheRepo.js';
import { AuthGuards, resolveOperatorName } from '../modules/auth/middleware.js';
import { errEnvelope, mapGasErrorToHttpStatus, okEnvelope } from '../modules/envelope.js';
import { GasBridge } from '../modules/gas/gasBridge.js';

export interface WplRouteDeps {
  db: DatabaseSync;
  wplClient: WplGasClient;
  gasBridge: GasBridge;
  guards: AuthGuards;
}

const masterQuerySchema = z.object({
  gedung: z.string().trim().optional(),
  sub: z.string().trim().optional(),
  query: z.string().trim().optional()
});

const jobsQuerySchema = z.object({
  onlyOpen: z.string().trim().optional()
});

const reportsQuerySchema = z.object({
  query: z.string().trim().optional(),
  limit: z.coerce.number().int().positive().max(200).optional()
});

const reportSubmitBodySchema = z.object({
  txnId: z.string().trim().regex(TXN_ID_PATTERN, 'txnId tidak valid.'),
  idPekerjaan: z.string().trim().optional(),
  user: z.string().trim().optional(),
  astatus: wplAstatusSchema.optional(),
  lokasi: z.string().trim().min(1, 'Titik lokasi wajib diisi.'),
  pekerjaan: z.string().trim().max(300).optional(),
  tanggalMulai: z.string().trim().min(1, 'Tanggal & jam mulai wajib diisi.'),
  tanggalSelesai: z.string().trim().optional(),
  progres: z.number().finite().min(0).max(100),
  statusPerday: wplStatusPerdaySchema,
  keterangan: z.string().trim().max(1000).optional(),
  jobStatus: wplJobStatusSchema,
  fotoMulai: z.string().max(1_500_000, 'Ukuran foto mulai melebihi batas maksimum.').optional(),
  fotoSelesai: z.string().max(1_500_000, 'Ukuran foto selesai melebihi batas maksimum.').optional()
});

export const masterSyncBodySchema = z.object({
  urlOrId: z.string().trim().min(1, 'URL atau ID sheet Master wajib diisi.'),
  tabName: z.string().trim().optional()
});

export async function executeWplMasterSync(
  deps: { db: DatabaseSync; wplClient: WplGasClient },
  input: { urlOrId: string; tabName?: string | undefined; actor: string; requestId: string }
) {
  const gasRes = await deps.wplClient.syncMaster(input.urlOrId, input.tabName);
  recordAuditEvent(deps.db, {
    actor: input.actor,
    channel: 'web',
    action: 'wpl.master.sync',
    target: input.urlOrId,
    ok: gasRes.ok,
    detail: { tabName: input.tabName ?? '', gasCode: gasRes.meta.gasCode }
  });

  if (gasRes.ok && gasRes.data !== null) {
    // Expire cached master/bootstrap views on successful sync.
    setReadCache(deps.db, 'wpl:bootstrap', null, 0);
    setReadCache(deps.db, 'wpl:master:all', null, 0);
    return {
      status: 200,
      envelope: okEnvelope(gasRes.data, input.requestId, 'gas-live')
    };
  }

  const code = gasRes.error?.code ?? 'INTERNAL_ERROR';
  const gasCode = gasRes.meta.gasCode ?? code;
  return {
    status: mapGasErrorToHttpStatus(gasCode),
    envelope: errEnvelope(
      code,
      gasRes.error?.message ?? 'Sinkronisasi Master WPL gagal.',
      input.requestId,
      { gasCode }
    )
  };
}

export function createWplRoutes(deps: WplRouteDeps): FastifyPluginAsync {
  return async (app) => {
    app.get(
      '/api/wpl/bootstrap',
      { preHandler: [deps.guards.requireAuth] },
      async (request, reply) => {
        const result = await deps.gasBridge.callReadWithCache(
          'wpl:bootstrap',
          () => deps.wplClient.bootstrap(),
          request.id,
          300
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.get(
      '/api/wpl/master',
      { preHandler: [deps.guards.requireAuth] },
      async (request, reply) => {
        const parsed = masterQuerySchema.safeParse(request.query);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Filter master WPL tidak valid.', request.id));
        }

        const filter: WplMasterFilter = {};
        if (parsed.data.gedung) filter.gedung = parsed.data.gedung;
        if (parsed.data.sub) filter.sub = parsed.data.sub;
        if (parsed.data.query) filter.query = parsed.data.query;

        const hasFilter = Boolean(filter.gedung || filter.sub || filter.query);
        if (!hasFilter) {
          const result = await deps.gasBridge.callReadWithCache(
            'wpl:master:all',
            () => deps.wplClient.listMaster({}),
            request.id,
            300
          );
          return reply.code(result.status).send(result.envelope);
        }

        const result = await deps.gasBridge.callReadDirect(
          () => deps.wplClient.listMaster(filter),
          request.id
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.get(
      '/api/wpl/jobs',
      { preHandler: [deps.guards.requireAuth] },
      async (request, reply) => {
        const parsed = jobsQuerySchema.safeParse(request.query);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Parameter jobs tidak valid.', request.id));
        }
        const onlyOpenRaw = parsed.data.onlyOpen?.toLowerCase();
        const onlyOpen = !(onlyOpenRaw === 'false' || onlyOpenRaw === '0');

        const result = await deps.gasBridge.callReadWithCache(
          `wpl:jobs:${onlyOpen}`,
          () => deps.wplClient.listJobs(onlyOpen),
          request.id,
          60
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.get<{ Params: { id: string } }>(
      '/api/wpl/jobs/:id',
      { preHandler: [deps.guards.requireAuth] },
      async (request, reply) => {
        const idPekerjaan = request.params.id.trim();
        if (!idPekerjaan) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'ID pekerjaan wajib diisi.', request.id));
        }

        const result = await deps.gasBridge.callReadDirect(
          () => deps.wplClient.getJobDetail(idPekerjaan),
          request.id
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.get(
      '/api/wpl/reports',
      { preHandler: [deps.guards.requireAuth] },
      async (request, reply) => {
        const parsed = reportsQuerySchema.safeParse(request.query);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Parameter laporan tidak valid.', request.id));
        }

        const query = parsed.data.query ?? '';
        const limit = parsed.data.limit;
        if (query !== '') {
          const result = await deps.gasBridge.callReadDirect(
            () => deps.wplClient.searchReports(query, limit),
            request.id
          );
          return reply.code(result.status).send(result.envelope);
        }

        const result = await deps.gasBridge.callReadDirect(
          () => deps.wplClient.recentReports(limit),
          request.id
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.get(
      '/api/wpl/rekap',
      { preHandler: [deps.guards.requireAuth] },
      async (request, reply) => {
        const result = await deps.gasBridge.callReadWithCache(
          'wpl:rekap',
          () => deps.wplClient.getRekap(),
          request.id,
          120
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.post(
      '/api/wpl/reports',
      { preHandler: [deps.guards.requireAuth, deps.guards.requireWplWrite] },
      async (request, reply) => {
        const parsed = reportSubmitBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Payload laporan WPL tidak valid.',
                request.id
              )
            );
        }

        if (parsed.data.tanggalSelesai && parsed.data.tanggalSelesai !== '') {
          const startMs = Date.parse(parsed.data.tanggalMulai);
          const endMs = Date.parse(parsed.data.tanggalSelesai);
          if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs < startMs) {
            return reply
              .code(400)
              .send(
                errEnvelope(
                  'VALIDATION',
                  'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.',
                  request.id
                )
              );
          }
        }

        const authUser = request.authUser!;
        const validated = wplReportInputSchema.safeParse({
          ...parsed.data,
          user: resolveOperatorName(authUser, parsed.data.user),
          source: 'web'
        });

        if (!validated.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                validated.error.issues[0]?.message ?? 'Data laporan WPL tidak valid.',
                request.id
              )
            );
        }

        const payload = validated.data;
        const result = await deps.gasBridge.executeIdempotentWrite({
          txnId: payload.txnId,
          action: 'wpl.report.submit',
          actor: authUser.username,
          channel: 'web',
          target: payload.lokasi,
          execute: () => deps.wplClient.submitReport(payload),
          requestId: request.id
        });
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.post(
      '/api/wpl/master/sync',
      { preHandler: [deps.guards.requireAuth, deps.guards.requireRole('admin')] },
      async (request, reply) => {
        const parsed = masterSyncBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'URL atau ID sheet Master wajib diisi.',
                request.id
              )
            );
        }

        const result = await executeWplMasterSync(deps, {
          urlOrId: parsed.data.urlOrId,
          tabName: parsed.data.tabName,
          actor: request.authUser!.username,
          requestId: request.id
        });
        return reply.code(result.status).send(result.envelope);
      }
    );
  };
}
