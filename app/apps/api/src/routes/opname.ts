import { DatabaseSync } from 'node:sqlite';
import {
  OpnameGasClient,
  TXN_ID_PATTERN,
  opnameCreateItemInputSchema,
  opnameMovementInputSchema,
  opnameSetBadInputSchema,
  parseQuantityInput
} from '@app/shared';
import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { recordAuditEvent } from '../db/repositories/auditRepo.js';
import { AuthGuards, resolveOperatorName } from '../modules/auth/middleware.js';
import { errEnvelope, mapGasErrorToHttpStatus, okEnvelope } from '../modules/envelope.js';
import { GasBridge } from '../modules/gas/gasBridge.js';

export interface OpnameRouteDeps {
  db: DatabaseSync;
  opnameClient: OpnameGasClient;
  gasBridge: GasBridge;
  guards: AuthGuards;
}

const searchQuerySchema = z.object({
  query: z.string().optional(),
  limit: z.coerce.number().int().positive().max(200).optional()
});

const logsQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(500).optional()
});

const movementBodySchema = z.object({
  id: z.string().trim().optional(),
  key: z.string().trim().optional(),
  no: z.union([z.number().int().positive(), z.string().trim().min(1)]).optional(),
  qty: z.string().trim().min(1, 'Input qty wajib diisi.'),
  by: z.string().trim().optional(),
  txnId: z.string().trim().regex(TXN_ID_PATTERN, 'txnId tidak valid.'),
  photo: z.string().max(1_500_000, 'Ukuran foto melebihi batas maksimum.').optional(),
  photoMime: z.string().trim().optional(),
  note: z.string().trim().max(400).optional()
});

const createItemBodySchema = z.object({
  lokasi: z.string().trim().min(1).max(120),
  spesification: z.string().trim().min(1).max(300),
  kodeMaterial: z.string().trim().max(120).optional(),
  qty: z.number().finite().min(0),
  uom: z.string().trim().max(30).optional(),
  description: z.string().trim().max(1000).optional(),
  by: z.string().trim().optional(),
  txnId: z.string().trim().regex(TXN_ID_PATTERN, 'txnId tidak valid.'),
  photo: z.string().max(1_500_000, 'Ukuran foto melebihi batas maksimum.').optional(),
  photoMime: z.string().trim().optional()
});

const setBadBodySchema = z.object({
  id: z.string().trim().optional(),
  key: z.string().trim().optional(),
  no: z.union([z.number().int().positive(), z.string().trim().min(1)]).optional(),
  by: z.string().trim().optional(),
  bad: z.boolean(),
  txnId: z.string().trim().regex(TXN_ID_PATTERN).optional()
});

export function createOpnameRoutes(deps: OpnameRouteDeps): FastifyPluginAsync {
  return async (app) => {
    app.get(
      '/api/opname/items',
      { preHandler: [deps.guards.requireAuth, deps.guards.requireOpnameRead] },
      async (request, reply) => {
        const parsed = searchQuerySchema.safeParse(request.query);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Parameter query tidak valid.', request.id));
        }

        const query = (parsed.data.query ?? '').trim();
        const limit = parsed.data.limit;

        if (query === '' && limit === undefined) {
          const result = await deps.gasBridge.callReadWithCache(
            'opname:list',
            () => deps.opnameClient.list(),
            request.id,
            180
          );
          return reply.code(result.status).send(result.envelope);
        }

        const result = await deps.gasBridge.callReadDirect(
          () => deps.opnameClient.search(query, limit),
          request.id
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.get<{ Params: { key: string } }>(
      '/api/opname/items/:key',
      { preHandler: [deps.guards.requireAuth, deps.guards.requireOpnameRead] },
      async (request, reply) => {
        const key = request.params.key.trim();
        if (!key) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Key item wajib diisi.', request.id));
        }

        const result = await deps.gasBridge.callReadDirect(
          () => deps.opnameClient.get(key),
          request.id
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.get(
      '/api/opname/logs',
      { preHandler: [deps.guards.requireAuth, deps.guards.requireOpnameRead] },
      async (request, reply) => {
        const parsed = logsQuerySchema.safeParse(request.query);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Parameter limit log tidak valid.', request.id));
        }

        const result = await deps.gasBridge.callReadDirect(
          () => deps.opnameClient.logs(parsed.data.limit),
          request.id
        );
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.post(
      '/api/opname/movements',
      { preHandler: [deps.guards.requireAuth, deps.guards.requireOpnameWrite] },
      async (request, reply) => {
        const parsed = movementBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Payload mutasi tidak valid.',
                request.id
              )
            );
        }

        const qtyParsed = parseQuantityInput(parsed.data.qty);
        if (!qtyParsed.ok) {
          return reply.code(400).send(errEnvelope('VALIDATION', qtyParsed.error, request.id));
        }

        const authUser = request.authUser!;
        const payloadCheck = opnameMovementInputSchema.safeParse({
          ...parsed.data,
          by: resolveOperatorName(authUser, parsed.data.by)
        });
        if (!payloadCheck.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                payloadCheck.error.issues[0]?.message ?? 'Identitas item wajib diisi.',
                request.id
              )
            );
        }

        const payload = payloadCheck.data;
        const target = payload.id ?? payload.key ?? String(payload.no ?? '');

        const result = await deps.gasBridge.executeIdempotentWrite({
          txnId: payload.txnId,
          action: 'opname.apply',
          actor: authUser.username,
          channel: 'web',
          target,
          execute: () => deps.opnameClient.apply(payload),
          requestId: request.id
        });
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.post(
      '/api/opname/items',
      { preHandler: [deps.guards.requireAuth, deps.guards.requireOpnameCreate] },
      async (request, reply) => {
        const parsed = createItemBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Payload tambah item tidak valid.',
                request.id
              )
            );
        }

        const authUser = request.authUser!;
        const payloadCheck = opnameCreateItemInputSchema.safeParse({
          ...parsed.data,
          by: resolveOperatorName(authUser, parsed.data.by)
        });
        if (!payloadCheck.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                payloadCheck.error.issues[0]?.message ?? 'Data item baru tidak valid.',
                request.id
              )
            );
        }

        const payload = payloadCheck.data;
        const result = await deps.gasBridge.executeIdempotentWrite({
          txnId: payload.txnId,
          action: 'opname.add',
          actor: authUser.username,
          channel: 'web',
          target: payload.spesification,
          execute: () => deps.opnameClient.add(payload),
          requestId: request.id
        });
        return reply.code(result.status).send(result.envelope);
      }
    );

    app.post(
      '/api/opname/bad-flag',
      { preHandler: [deps.guards.requireAuth, deps.guards.requireOpnameWrite] },
      async (request, reply) => {
        const parsed = setBadBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Payload bad-flag tidak valid.',
                request.id
              )
            );
        }

        const authUser = request.authUser!;
        const payloadCheck = opnameSetBadInputSchema.safeParse({
          ...parsed.data,
          by: resolveOperatorName(authUser, parsed.data.by)
        });
        if (!payloadCheck.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                payloadCheck.error.issues[0]?.message ?? 'Identitas item wajib diisi.',
                request.id
              )
            );
        }

        const payload = payloadCheck.data;
        const target = payload.id ?? payload.key ?? String(payload.no ?? '');
        const gasRes = await deps.opnameClient.setBad(payload);

        recordAuditEvent(deps.db, {
          actor: authUser.username,
          channel: 'web',
          action: 'opname.setBad',
          target,
          ok: gasRes.ok,
          detail: { bad: payload.bad, gasCode: gasRes.meta.gasCode }
        });

        if (gasRes.ok && gasRes.data !== null) {
          return reply.code(200).send(okEnvelope(gasRes.data, request.id, 'gas-live'));
        }

        const code = gasRes.error?.code ?? 'INTERNAL_ERROR';
        const gasCode = gasRes.meta.gasCode ?? code;
        return reply
          .code(mapGasErrorToHttpStatus(gasCode))
          .send(
            errEnvelope(
              code,
              gasRes.error?.message ?? 'Gagal mengubah status rusak.',
              request.id,
              { gasCode }
            )
          );
      }
    );
  };
}
