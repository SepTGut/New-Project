import { DatabaseSync } from 'node:sqlite';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ApiEnv, OpnameGasClient, WplGasClient } from '@app/shared';
import Fastify, { FastifyInstance } from 'fastify';
import { resolveEffectiveTelegramConfig } from './db/repositories/telegramConfigRepo.js';
import { createAuthGuards } from './modules/auth/middleware.js';
import {
  DisabledTelegramAdminClient,
  TelegramAdminClient
} from './modules/bot-bridge/telegramAdminClient.js';
import { getEnvTelegramDefaults } from './modules/bot-bridge/telegramStatusHelper.js';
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
  waEnabled?: boolean | undefined;
  telegramClient?: TelegramAdminClient | undefined;
  telegramFetchImpl?: typeof fetch | undefined;
  botReloadFetchImpl?: typeof fetch | undefined;
  logger?: boolean | undefined;
}

export const PINO_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-internal-bot-secret"]',
  'req.headers["x-telegram-bot-api-secret-token"]',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.botToken',
  '*.initData',
  '*.accessToken',
  '*.refreshToken',
  '*.*secret*',
  '*.*Secret*'
];

function extractOriginSafely(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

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

  const isAllowedOrigin = (origin: string): boolean => {
    if (allowedOrigins.includes(origin)) return true;
    const effective = resolveEffectiveTelegramConfig(
      deps.db,
      getEnvTelegramDefaults(deps.env),
      deps.env.INTERNAL_BOT_SECRET
    );
    const miniAppOrigin = extractOriginSafely(effective.miniAppUrl);
    return miniAppOrigin !== null && miniAppOrigin === origin;
  };

  await app.register(helmet);
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || isAllowedOrigin(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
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
    if (origin !== '' && !isAllowedOrigin(origin)) {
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
      env: deps.env,
      opnameClient: deps.opnameClient,
      wplClient: deps.wplClient,
      wahaClient: deps.wahaClient,
      waEnabled: deps.waEnabled ?? deps.env.WA_ENABLED,
      telegramClient: deps.telegramClient ?? new DisabledTelegramAdminClient(),
      telegramFetchImpl: deps.telegramFetchImpl,
      botReloadFetchImpl: deps.botReloadFetchImpl,
      guards
    })
  );
  await app.register(
    createInternalBotRoutes({
      db: deps.db,
      env: deps.env,
      opnameClient: deps.opnameClient,
      wplClient: deps.wplClient,
      wahaClient: deps.wahaClient,
      waEnabled: deps.waEnabled ?? deps.env.WA_ENABLED,
      telegramClient: deps.telegramClient,
      telegramFetchImpl: deps.telegramFetchImpl,
      gasBridge,
      guards
    })
  );

  return app;
}
