import { DatabaseSync } from 'node:sqlite';
import { ApiEnv } from '@app/shared';
import {
  TelegramRuntimeConfigPayload,
  resolveEffectiveTelegramConfig
} from '../../db/repositories/telegramConfigRepo.js';
import {
  DisabledTelegramAdminClient,
  HttpTelegramAdminClient,
  TelegramAdminClient,
  TelegramAdminStatus
} from './telegramAdminClient.js';

export function getEnvTelegramDefaults(env?: ApiEnv): TelegramRuntimeConfigPayload {
  return {
    enabled: env?.TELEGRAM_ENABLED ?? false,
    botToken: env?.TELEGRAM_BOT_TOKEN ?? '',
    mode: env?.TELEGRAM_MODE ?? 'polling',
    webhookUrl: env?.TELEGRAM_WEBHOOK_URL ?? '',
    webhookSecret: env?.TELEGRAM_WEBHOOK_SECRET ?? '',
    allowGroups: env?.TELEGRAM_ALLOW_GROUPS ?? false,
    miniAppUrl: env?.TELEGRAM_MINI_APP_URL ?? ''
  };
}

export async function resolveTelegramStatus(options: {
  db: DatabaseSync;
  env?: ApiEnv | undefined;
  telegramClient?: TelegramAdminClient | undefined;
  telegramFetchImpl?: typeof fetch | undefined;
}): Promise<TelegramAdminStatus> {
  const encryptionSecret = options.env?.INTERNAL_BOT_SECRET ?? '';
  const effective = resolveEffectiveTelegramConfig(
    options.db,
    getEnvTelegramDefaults(options.env),
    encryptionSecret
  );

  let base: TelegramAdminStatus;
  if (effective.source === 'env' && options.telegramClient) {
    base = await options.telegramClient.getStatus();
  } else if (effective.enabled && effective.botToken) {
    const client = new HttpTelegramAdminClient({
      token: effective.botToken,
      mode: effective.mode,
      webhookUrl: effective.webhookUrl,
      fetchImpl: options.telegramFetchImpl
    });
    base = await client.getStatus();
  } else {
    base = await new DisabledTelegramAdminClient().getStatus();
  }

  return {
    ...base,
    enabled: effective.enabled,
    mode: effective.mode,
    source: effective.source,
    hasToken: effective.hasToken,
    maskedToken: effective.maskedToken,
    allowGroups: effective.allowGroups,
    miniAppUrl: effective.miniAppUrl || null,
    updatedAt: effective.updatedAt,
    updatedBy: effective.updatedBy
  };
}
