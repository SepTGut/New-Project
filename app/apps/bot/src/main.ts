import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import { parseBotEnv } from '@app/shared';
import { HttpBotApiClient } from './apiClient.js';
import { buildBotApp } from './app.js';
import { CommandRouter } from './router/commandRouter.js';
import { WahaTransport } from './transport/waha/client.js';

async function main(): Promise<void> {
  const env = parseBotEnv();

  const apiClient = new HttpBotApiClient({
    baseUrl: env.API_INTERNAL_URL,
    internalSecret: env.INTERNAL_BOT_SECRET
  });

  const transport = new WahaTransport({
    baseUrl: env.WAHA_BASE_URL,
    apiKey: env.WAHA_API_KEY,
    session: env.WAHA_SESSION
  });

  const router = new CommandRouter({
    apiClient,
    transport
  });

  const app = await buildBotApp({
    router,
    hookHmacKey: env.WHATSAPP_HOOK_HMAC_KEY,
    allowGroups: env.WA_ALLOW_GROUPS,
    logLevel: env.LOG_LEVEL
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Shutting down bot worker...');
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({
    host: env.BOT_HOST,
    port: env.BOT_PORT
  });
}

main().catch((err) => {
  console.error('[bot] Startup failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
