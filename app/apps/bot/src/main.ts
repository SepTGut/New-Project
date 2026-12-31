import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import { BotChannel, parseBotEnv } from '@app/shared';
import { HttpBotApiClient } from './apiClient.js';
import { buildBotApp } from './app.js';
import { CommandRouter } from './router/commandRouter.js';
import { BotTransport } from './transport/interface.js';
import { TelegramRuntimeManager } from './transport/telegram/runtimeManager.js';
import { WahaTransport } from './transport/waha/client.js';

async function main(): Promise<void> {
  const env = parseBotEnv();

  const apiClient = new HttpBotApiClient({
    baseUrl: env.API_INTERNAL_URL,
    internalSecret: env.INTERNAL_BOT_SECRET
  });

  const transports: Partial<Record<BotChannel, BotTransport>> = {};

  if (env.WA_ENABLED) {
    transports.whatsapp = new WahaTransport({
      baseUrl: env.WAHA_BASE_URL,
      apiKey: env.WAHA_API_KEY,
      session: env.WAHA_SESSION
    });
  }

  const router = new CommandRouter({
    apiClient,
    transports,
    allowNoInitialTransport: true
  });

  let telegramManager: TelegramRuntimeManager;

  const app = await buildBotApp({
    router,
    waEnabled: env.WA_ENABLED,
    hookHmacKey: env.WHATSAPP_HOOK_HMAC_KEY,
    allowGroups: env.WA_ALLOW_GROUPS,
    telegramEnabled: env.TELEGRAM_ENABLED,
    telegramMode: env.TELEGRAM_MODE,
    telegramWebhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
    telegramAllowGroups: env.TELEGRAM_ALLOW_GROUPS,
    internalSecret: env.INTERNAL_BOT_SECRET,
    getTelegramState: () => telegramManager.getState(),
    onTelegramReload: () => telegramManager.syncFromApi({ retries: 0 }),
    logLevel: env.LOG_LEVEL
  });

  telegramManager = new TelegramRuntimeManager({
    apiClient,
    router,
    logger: app.log
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Shutting down bot worker...');
    await telegramManager.stop();
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({
    host: env.BOT_HOST,
    port: env.BOT_PORT
  });

  try {
    await telegramManager.syncFromApi({ retries: 5, retryDelayMs: 1_500 });
  } catch (err) {
    app.log.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Failed to sync Telegram config from API on startup; falling back to env config'
    );
    await telegramManager.applyConfig({
      enabled: env.TELEGRAM_ENABLED,
      botToken: env.TELEGRAM_BOT_TOKEN,
      mode: env.TELEGRAM_MODE,
      webhookUrl: env.TELEGRAM_WEBHOOK_URL,
      webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
      allowGroups: env.TELEGRAM_ALLOW_GROUPS,
      miniAppUrl: env.TELEGRAM_MINI_APP_URL,
      source: 'env'
    });
  }
}

main().catch((err) => {
  console.error('[bot] Startup failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
