import Fastify, { FastifyInstance } from 'fastify';
import { CommandRouter } from './router/commandRouter.js';
import { parseWahaInboundEvent, verifyWahaHmac } from './transport/waha/webhook.js';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: Buffer | undefined;
  }
}

export interface BuildBotAppDeps {
  router: CommandRouter;
  hookHmacKey: string;
  allowGroups: boolean;
  logLevel?: string | undefined;
  logger?: boolean | undefined;
}

function readSingleHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export async function buildBotApp(deps: BuildBotAppDeps): Promise<FastifyInstance> {
  const loggerOption =
    deps.logger === false
      ? false
      : {
          level: deps.logLevel ?? 'info',
          redact: {
            paths: [
              'req.headers["x-api-key"]',
              'req.headers["x-webhook-hmac"]',
              'req.headers["x-internal-bot-secret"]'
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

  app.get('/health/live', async () => {
    return { ok: true, status: 'live' };
  });

  app.post('/webhook/waha', async (request, reply) => {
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
      allowGroups: deps.allowGroups
    });
    if (parsed.kind === 'ignored') {
      return reply.code(200).send({ ok: true, ignored: parsed.reason });
    }

    const result = await deps.router.handleEnvelope(parsed.envelope);
    return reply.code(200).send({ ok: true, ...result });
  });

  return app;
}
