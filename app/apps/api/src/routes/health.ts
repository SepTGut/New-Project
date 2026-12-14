import { DatabaseSync } from 'node:sqlite';
import { FastifyPluginAsync } from 'fastify';
import { checkDatabaseHealth } from '../db/sqlite.js';
import { errEnvelope, okEnvelope } from '../modules/envelope.js';

export interface HealthRouteDeps {
  db: DatabaseSync;
}

export function createHealthRoutes(deps: HealthRouteDeps): FastifyPluginAsync {
  return async (app) => {
    app.get('/health/live', async (request, reply) => {
      const sqliteOk = checkDatabaseHealth(deps.db);
      if (!sqliteOk) {
        return reply
          .code(503)
          .send(errEnvelope('INTERNAL_ERROR', 'Database SQLite tidak sehat.', request.id));
      }
      return reply.code(200).send(
        okEnvelope(
          {
            status: 'live',
            sqlite: true
          },
          request.id
        )
      );
    });
  };
}
