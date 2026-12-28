import { OpnameGasClient, WplGasClient, parseApiEnv } from '@app/shared';
import { buildApp } from './app.js';
import { openDatabase } from './db/sqlite.js';
import {
  DisabledTelegramAdminClient,
  HttpTelegramAdminClient
} from './modules/bot-bridge/telegramAdminClient.js';
import { DisabledWahaClient, HttpWahaClient } from './modules/bot-bridge/wahaClient.js';

async function main(): Promise<void> {
  const env = parseApiEnv();
  const db = openDatabase(env.SQLITE_PATH);

  const opnameClient = new OpnameGasClient({
    execUrl: env.OPNAME_GAS_EXEC_URL,
    secret: env.OPNAME_WEBHOOK_SECRET
  });

  const wplClient = new WplGasClient({
    execUrl: env.WPL_GAS_EXEC_URL,
    secret: env.WPL_WEBHOOK_SECRET
  });

  const wahaClient = env.WA_ENABLED
    ? new HttpWahaClient({
        baseUrl: env.WAHA_BASE_URL,
        apiKey: env.WAHA_API_KEY,
        session: env.WAHA_SESSION
      })
    : new DisabledWahaClient(env.WAHA_SESSION);

  const telegramClient = env.TELEGRAM_ENABLED
    ? new HttpTelegramAdminClient({
        token: env.TELEGRAM_BOT_TOKEN,
        mode: env.TELEGRAM_MODE,
        webhookUrl: env.TELEGRAM_WEBHOOK_URL
      })
    : new DisabledTelegramAdminClient();

  const app = await buildApp({
    db,
    env,
    opnameClient,
    wplClient,
    wahaClient,
    waEnabled: env.WA_ENABLED,
    telegramClient
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Shutting down API gateway...');
    try {
      await app.close();
    } finally {
      db.close();
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({
    host: env.API_HOST,
    port: env.API_PORT
  });
}

main().catch((err) => {
  console.error('[api] Startup failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
