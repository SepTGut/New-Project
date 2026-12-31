import { DatabaseSync } from 'node:sqlite';
import {
  faqSopCreateSchema,
  faqSopUpdateSchema,
  procurementImportBatchSchema
} from '@app/shared';
import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { recordAuditEvent } from '../db/repositories/auditRepo.js';
import {
  createSopFaq,
  deleteSopFaq,
  listAllSopFaqs,
  replaceProcurementItems,
  searchDualFaq,
  updateSopFaq
} from '../db/repositories/faqRepo.js';
import { AuthGuards } from '../modules/auth/middleware.js';
import { errEnvelope, okEnvelope } from '../modules/envelope.js';

export interface FaqRouteDeps {
  db: DatabaseSync;
  guards: AuthGuards;
}

const searchQuerySchema = z.object({
  query: z.string().optional(),
  limit: z.coerce.number().int().positive().max(200).optional()
});

const sopIdParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

export function createFaqRoutes(deps: FaqRouteDeps): FastifyPluginAsync {
  const adminOnly = [deps.guards.requireAuth, deps.guards.requireRole('admin')];

  return async (app) => {
    app.get(
      '/api/faq/search',
      { preHandler: [deps.guards.requireAuth] },
      async (request, reply) => {
        const parsed = searchQuerySchema.safeParse(request.query);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Parameter pencarian FAQ tidak valid.', request.id));
        }

        const query = parsed.data.query ?? '';
        const limit = parsed.data.limit ?? 50;
        const result = searchDualFaq(deps.db, query, {
          sopLimit: Math.min(limit, 50),
          procurementLimit: limit
        });

        return reply.code(200).send(okEnvelope(result, request.id, 'api-cache'));
      }
    );

    app.get(
      '/api/admin/faq/sop',
      { preHandler: adminOnly },
      async (request, reply) => {
        const rows = listAllSopFaqs(deps.db);
        return reply.code(200).send(okEnvelope(rows, request.id, 'api-cache'));
      }
    );

    app.post(
      '/api/admin/faq/sop',
      { preHandler: adminOnly },
      async (request, reply) => {
        const parsed = faqSopCreateSchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Data SOP FAQ tidak valid.',
                request.id
              )
            );
        }

        const actor = request.authUser!.username;
        const created = createSopFaq(deps.db, parsed.data, actor);
        recordAuditEvent(deps.db, {
          actor,
          channel: 'web',
          action: 'admin.faq_sop.create',
          target: String(created.id),
          ok: true
        });
        return reply.code(201).send(okEnvelope(created, request.id, 'api-cache'));
      }
    );

    app.patch(
      '/api/admin/faq/sop/:id',
      { preHandler: adminOnly },
      async (request, reply) => {
        const params = sopIdParamSchema.safeParse(request.params);
        if (!params.success) {
          return reply.code(400).send(errEnvelope('VALIDATION', 'ID SOP tidak valid.', request.id));
        }
        const body = faqSopUpdateSchema.safeParse(request.body);
        if (!body.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                body.error.issues[0]?.message ?? 'Perubahan SOP tidak valid.',
                request.id
              )
            );
        }

        const actor = request.authUser!.username;
        const updated = updateSopFaq(deps.db, params.data.id, body.data, actor);
        if (!updated) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Entri SOP tidak ditemukan.', request.id));
        }
        recordAuditEvent(deps.db, {
          actor,
          channel: 'web',
          action: 'admin.faq_sop.update',
          target: String(updated.id),
          ok: true
        });
        return reply.code(200).send(okEnvelope(updated, request.id, 'api-cache'));
      }
    );

    app.delete(
      '/api/admin/faq/sop/:id',
      { preHandler: adminOnly },
      async (request, reply) => {
        const params = sopIdParamSchema.safeParse(request.params);
        if (!params.success) {
          return reply.code(400).send(errEnvelope('VALIDATION', 'ID SOP tidak valid.', request.id));
        }

        const deleted = deleteSopFaq(deps.db, params.data.id);
        if (!deleted) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Entri SOP tidak ditemukan.', request.id));
        }
        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.faq_sop.delete',
          target: String(params.data.id),
          ok: true
        });
        return reply.code(200).send(okEnvelope({ deleted: true }, request.id, 'api-cache'));
      }
    );

    app.post(
      '/api/admin/faq/import-procurement',
      { preHandler: adminOnly },
      async (request, reply) => {
        const parsed = procurementImportBatchSchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Payload impor pengadaan tidak valid.',
                request.id
              )
            );
        }

        const actor = request.authUser!.username;
        const imported = replaceProcurementItems(deps.db, parsed.data.items);
        recordAuditEvent(deps.db, {
          actor,
          channel: 'web',
          action: 'admin.faq_procurement.import',
          target: `${imported} rows`,
          ok: true,
          detail: { imported }
        });
        return reply.code(200).send(okEnvelope({ imported }, request.id, 'api-cache'));
      }
    );
  };
}
