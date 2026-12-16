import { DatabaseSync } from 'node:sqlite';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ApiEnv, OpnameGasClient, WplGasClient } from '@app/shared';
import Fastify, { FastifyInstance } from 'fastify';
import { createAuthGuards } from './modules/auth/middleware.js';
import { WahaClient } from './modules/bot-bridge/wahaClient.js';
import { errEnvelope } from './modules/envelope.js';
import { GasBridge } from './modules/gas/gasBridge.js';
import { createAdminRoutes } from './routes/admin.js';
import { createAuthRoutes } from './routes/auth.js';
import { createFaqRoutes } from './routes/faq.js';
import { createHealthRoutes } from './routes/health.js';
import { createInternalBotRoutes } from './routes/internalBot.js';
import { createOpnameRoutes } from './routes/opname.js';
import { createWplRoutes } from './routes/wpl.js';

export interface BuildAppDeps {
  db: DatabaseSync;
  env: ApiEnv;
  opnameClient: OpnameGasClient;
  wplClient: WplGasClient;
  wahaClient: WahaClient;
  logger?: boolean | undefined;
}

export const PINO_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-internal-bot-secret"]',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.*secret*',
  '*.*Secret*'
];

export async function buildApp(deps: BuildAppDeps): Promise<FastifyInstance> {
  const loggerOption =
    deps.logger === false
      ? false
      : {
          level: deps.env.LOG_LEVEL,
          redact: {
            paths: PINO_REDACT_PATHS,
            censor: '[REDACTED]'
          }
        };

  const app = Fastify({
    logger: loggerOption,
    bodyLimit: 6 * 1024 * 1024,
    trustProxy: true
  });

  const allowedOrigins = deps.env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  await app.register(helmet);
  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
  });
  await app.register(cookie);

  // Defense-in-depth CSRF protection for cookie-authenticated /api/* mutations.
  app.addHook('onRequest', async (request, reply) => {
    const method = request.method.toUpperCase();
    if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
      return;
    }
    if (!request.url.startsWith('/api/')) {
      return;
    }

    const authHeader = request.headers.authorization;
    if (typeof authHeader === 'string' && /^Bearer\s+\S+/i.test(authHeader)) {
      return;
    }

    const secFetchSite =
      typeof request.headers['sec-fetch-site'] === 'string'
        ? request.headers['sec-fetch-site'].trim().toLowerCase()
        : '';
    if (secFetchSite === 'cross-site') {
      return reply
        .code(403)
        .send(errEnvelope('FORBIDDEN', 'Permintaan lintas-situs (CSRF) ditolak.', request.id));
    }

    const origin = typeof request.headers.origin === 'string' ? request.headers.origin.trim() : '';
    if (origin !== '' && !allowedOrigins.includes(origin)) {
      return reply
        .code(403)
        .send(errEnvelope('FORBIDDEN', 'Origin permintaan tidak diizinkan (CSRF).', request.id));
    }
  });
  await app.register(rateLimit, {
    global: true,
    max: 120,
    timeWindow: '1 minute',
    errorResponseBuilder: (request, context) => ({
      ...errEnvelope(
        'VALIDATION',
        `Terlalu banyak permintaan. Coba lagi dalam ${context.after}.`,
        request.id
      ),
      statusCode: 429
    })
  });

  app.setErrorHandler((error, request, reply) => {
    const errObj = error as { statusCode?: number; code?: string; message?: string };
    const statusCode =
      typeof errObj.statusCode === 'number' && errObj.statusCode >= 400 ? errObj.statusCode : 500;

    if (errObj.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || statusCode === 413) {
      return reply
        .code(413)
        .send(errEnvelope('VALIDATION', 'Ukuran payload melebihi batas 6 MB.', request.id));
    }

    if (statusCode === 429) {
      return reply
        .code(429)
        .send(
          errEnvelope(
            'VALIDATION',
            errObj.message || 'Terlalu banyak permintaan.',
            request.id
          )
        );
    }

    if (statusCode >= 400 && statusCode < 500) {
      return reply
        .code(statusCode)
        .send(errEnvelope('VALIDATION', errObj.message || 'Permintaan tidak valid.', request.id));
    }

    request.log.error({ err: error }, 'Unhandled API error');
    return reply
      .code(500)
      .send(errEnvelope('INTERNAL_ERROR', 'Terjadi kesalahan internal pada server.', request.id));
  });

  const guards = createAuthGuards({
    db: deps.db,
    accessSecret: deps.env.JWT_ACCESS_SECRET,
    internalBotSecret: deps.env.INTERNAL_BOT_SECRET
  });

  const gasBridge = new GasBridge(deps.db);

  await app.register(createHealthRoutes({ db: deps.db }));
  await app.register(createAuthRoutes({ db: deps.db, env: deps.env, guards }));
  await app.register(createFaqRoutes({ db: deps.db, guards }));
  await app.register(
    createOpnameRoutes({
      db: deps.db,
      opnameClient: deps.opnameClient,
      gasBridge,
      guards
    })
  );
  await app.register(
    createWplRoutes({
      db: deps.db,
      wplClient: deps.wplClient,
      gasBridge,
      guards
    })
  );
  await app.register(
    createAdminRoutes({
      db: deps.db,
      opnameClient: deps.opnameClient,
      wplClient: deps.wplClient,
      wahaClient: deps.wahaClient,
      guards
    })
  );
  await app.register(
    createInternalBotRoutes({
      db: deps.db,
      opnameClient: deps.opnameClient,
      wplClient: deps.wplClient,
      wahaClient: deps.wahaClient,
      gasBridge,
      guards
    })
  );

  return app;
}
