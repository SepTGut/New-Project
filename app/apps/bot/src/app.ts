import crypto from 'node:crypto';
import Fastify, { FastifyInstance } from 'fastify';
import { CommandRouter } from './router/commandRouter.js';
import { parseTelegramUpdate } from './transport/telegram/parser.js';
import { TelegramReloadResult, TelegramRuntimeState } from './transport/telegram/runtimeManager.js';
import { verifyTelegramSecretToken } from './transport/telegram/webhook.js';
import { parseWahaInboundEvent, verifyWahaHmac } from './transport/waha/webhook.js';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: Buffer | undefined;
  }
}

export interface BuildBotAppDeps {
  router: CommandRouter;
  waEnabled?: boolean | undefined;
  hookHmacKey?: string | undefined;
  allowGroups?: boolean | undefined;
  telegramEnabled?: boolean | undefined;
  telegramMode?: 'polling' | 'webhook' | undefined;
  telegramWebhookSecret?: string | undefined;
  telegramAllowGroups?: boolean | undefined;
  telegramBotUsername?: string | undefined;
  internalSecret?: string | undefined;
  getTelegramState?: (() => TelegramRuntimeState) | undefined;
  onTelegramReload?: (() => Promise<TelegramReloadResult>) | undefined;
  logLevel?: string | undefined;
  logger?: boolean | undefined;
}

function readSingleHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function verifyInternalSecret(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const digestA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export async function buildBotApp(deps: BuildBotAppDeps): Promise<FastifyInstance> {
  const waEnabled = deps.waEnabled !== false;
  const telegramEnabled = Boolean(deps.telegramEnabled);
  const telegramMode = deps.telegramMode ?? 'polling';
  const allowGroups = Boolean(deps.allowGroups);
  const telegramAllowGroups = Boolean(deps.telegramAllowGroups);

  const loggerOption =
    deps.logger === false
      ? false
      : {
          level: deps.logLevel ?? 'info',
          redact: {
            paths: [
              'req.headers["x-api-key"]',
              'req.headers["x-webhook-hmac"]',
              'req.headers["x-internal-bot-secret"]',
              'req.headers["x-telegram-bot-api-secret-token"]'
            ],
            censor: '[REDACTED]'
          }
        };

  const app = Fastify({
    logger: loggerOption,
    bodyLimit: 12 * 1024 * 1024
  });

  // Preserve exact raw JSON body bytes for WAHA HMAC verification.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (request, payload, done) => {
      const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
      request.rawBody = buf;
      if (buf.length === 0) {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(buf.toString('utf8')));
      } catch (err) {
        done(err as Error, undefined);
      }
    }
  );

  const readTelegramState = (): TelegramRuntimeState => {
    if (deps.getTelegramState) {
      return deps.getTelegramState();
    }
    return {
      enabled: telegramEnabled,
      mode: telegramMode,
      allowGroups: telegramAllowGroups,
      botUsername: deps.telegramBotUsername,
      webhookSecret: deps.telegramWebhookSecret
    };
  };

  app.get('/health/live', async () => {
    const tg = readTelegramState();
    return {
      ok: true,
      status: 'live',
      channels: {
        whatsapp: waEnabled,
        telegram: tg.enabled,
        telegramMode: tg.enabled ? tg.mode : null
      }
    };
  });

  app.post('/webhook/waha', async (request, reply) => {
    if (!waEnabled || !deps.hookHmacKey) {
      return reply.code(404).send({
        ok: false,
        error: { code: 'CHANNEL_DISABLED', message: 'WhatsApp channel is disabled.' }
      });
    }

    const rawBody = request.rawBody ?? Buffer.from('');
    const sig = readSingleHeader(request.headers['x-webhook-hmac']);
    const alg = readSingleHeader(request.headers['x-webhook-hmac-algorithm']);

    if (!verifyWahaHmac(rawBody, sig, deps.hookHmacKey, alg)) {
      return reply.code(401).send({
        ok: false,
        error: { code: 'SIGNATURE_INVALID', message: 'Invalid WAHA webhook HMAC signature.' }
      });
    }

    const parsed = parseWahaInboundEvent(request.body, {
      allowGroups
    });
    if (parsed.kind === 'ignored') {
      return reply.code(200).send({ ok: true, ignored: parsed.reason });
    }

    const result = await deps.router.handleEnvelope(parsed.envelope);
    return reply.code(200).send({ ok: true, ...result });
  });

  app.post('/webhook/telegram', async (request, reply) => {
    const tg = readTelegramState();
    if (!tg.enabled || tg.mode !== 'webhook' || !tg.webhookSecret) {
      return reply.code(404).send({
        ok: false,
        error: {
          code: 'WEBHOOK_DISABLED',
          message: 'Telegram webhook mode is not active.'
        }
      });
    }

    const secretHeader = readSingleHeader(request.headers['x-telegram-bot-api-secret-token']);
    if (!verifyTelegramSecretToken(secretHeader, tg.webhookSecret)) {
      return reply.code(401).send({
        ok: false,
        error: {
          code: 'SIGNATURE_INVALID',
          message: 'Invalid Telegram webhook secret token.'
        }
      });
    }

    const parsed = parseTelegramUpdate(request.body, {
      allowGroups: tg.allowGroups,
      botUsername: tg.botUsername
    });
    if (parsed.kind === 'ignored') {
      return reply.code(200).send({ ok: true, ignored: parsed.reason });
    }

    const result = await deps.router.handleEnvelope(parsed.envelope);
    return reply.code(200).send({ ok: true, ...result });
  });

  app.post('/internal/telegram/reload', async (request, reply) => {
    const provided = readSingleHeader(request.headers['x-internal-bot-secret']);
    if (!verifyInternalSecret(provided, deps.internalSecret)) {
      return reply.code(401).send({
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Invalid internal bot secret.'
        }
      });
    }

    if (!deps.onTelegramReload) {
      return reply.code(501).send({
        ok: false,
        error: {
          code: 'NOT_CONFIGURED',
          message: 'Telegram runtime reload is not configured.'
        }
      });
    }

    const result = await deps.onTelegramReload();
    return reply.code(200).send({
      ok: true,
      ...result
    });
  });

  return app;
}
