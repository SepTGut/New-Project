import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export type TelegramRuntimeMode = 'polling' | 'webhook';

export interface TelegramRuntimeConfigPayload {
  enabled: boolean;
  botToken: string;
  mode: TelegramRuntimeMode;
  webhookUrl: string;
  webhookSecret: string;
  allowGroups: boolean;
  miniAppUrl: string;
}

export interface StoredTelegramConfigRecord extends TelegramRuntimeConfigPayload {
  updatedBy: string | null;
  updatedAt: string;
}

export interface EffectiveTelegramConfig extends TelegramRuntimeConfigPayload {
  source: 'admin_db' | 'env';
  hasToken: boolean;
  maskedToken: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

const TELEGRAM_CONFIG_KEY = 'telegram';

function deriveAesKey(encryptionSecret: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(`telegram-config-v1:${encryptionSecret}`, 'utf8')
    .digest();
}

function encryptPayload(payload: TelegramRuntimeConfigPayload, encryptionSecret: string): string {
  const key = deriveAesKey(encryptionSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptPayload(
  encoded: string,
  encryptionSecret: string
): TelegramRuntimeConfigPayload | null {
  try {
    const parts = encoded.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') {
      return null;
    }
    const iv = Buffer.from(parts[1] ?? '', 'hex');
    const authTag = Buffer.from(parts[2] ?? '', 'hex');
    const ciphertext = Buffer.from(parts[3] ?? '', 'hex');
    if (iv.length !== 12 || authTag.length !== 16) {
      return null;
    }

    const key = deriveAesKey(encryptionSecret);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as Partial<TelegramRuntimeConfigPayload> | null;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }

    return {
      enabled: Boolean(parsed.enabled),
      botToken: typeof parsed.botToken === 'string' ? parsed.botToken.trim() : '',
      mode: parsed.mode === 'webhook' ? 'webhook' : 'polling',
      webhookUrl: typeof parsed.webhookUrl === 'string' ? parsed.webhookUrl.trim() : '',
      webhookSecret: typeof parsed.webhookSecret === 'string' ? parsed.webhookSecret.trim() : '',
      allowGroups: Boolean(parsed.allowGroups),
      miniAppUrl:
        typeof parsed.miniAppUrl === 'string'
          ? parsed.miniAppUrl.trim().replace(/\/+$/, '')
          : ''
    };
  } catch {
    return null;
  }
}

export function maskTelegramToken(token: string): string | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.length >= 12) {
    return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
  }
  return '***';
}

export function getStoredTelegramConfig(
  db: DatabaseSync,
  encryptionSecret: string
): StoredTelegramConfigRecord | null {
  const row = db
    .prepare(
      'SELECT value_enc, updated_by, updated_at FROM bot_runtime_config WHERE key = ?'
    )
    .get(TELEGRAM_CONFIG_KEY) as
    | { value_enc?: string; updated_by?: string | null; updated_at?: string }
    | undefined;

  if (!row || typeof row.value_enc !== 'string') {
    return null;
  }

  const decrypted = decryptPayload(row.value_enc, encryptionSecret);
  if (!decrypted) {
    return null;
  }

  return {
    ...decrypted,
    updatedBy: typeof row.updated_by === 'string' && row.updated_by ? row.updated_by : null,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString()
  };
}

export function saveStoredTelegramConfig(
  db: DatabaseSync,
  encryptionSecret: string,
  config: TelegramRuntimeConfigPayload,
  updatedBy: string
): StoredTelegramConfigRecord {
  const normalized: TelegramRuntimeConfigPayload = {
    enabled: Boolean(config.enabled),
    botToken: config.botToken.trim(),
    mode: config.mode === 'webhook' ? 'webhook' : 'polling',
    webhookUrl: config.webhookUrl.trim(),
    webhookSecret: config.webhookSecret.trim(),
    allowGroups: Boolean(config.allowGroups),
    miniAppUrl: config.miniAppUrl.trim().replace(/\/+$/, '')
  };
  const now = new Date().toISOString();
  const encrypted = encryptPayload(normalized, encryptionSecret);

  db.prepare(
    `INSERT INTO bot_runtime_config (key, value_enc, updated_by, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_enc = excluded.value_enc,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`
  ).run(TELEGRAM_CONFIG_KEY, encrypted, updatedBy, now);

  return {
    ...normalized,
    updatedBy,
    updatedAt: now
  };
}

export function clearStoredTelegramConfig(db: DatabaseSync): boolean {
  const result = db
    .prepare('DELETE FROM bot_runtime_config WHERE key = ?')
    .run(TELEGRAM_CONFIG_KEY);
  return Number(result.changes ?? 0) > 0;
}

export function resolveEffectiveTelegramConfig(
  db: DatabaseSync,
  envDefaults: TelegramRuntimeConfigPayload,
  encryptionSecret: string
): EffectiveTelegramConfig {
  const stored = getStoredTelegramConfig(db, encryptionSecret);
  if (stored) {
    return {
      ...stored,
      source: 'admin_db',
      hasToken: stored.botToken.length > 0,
      maskedToken: maskTelegramToken(stored.botToken)
    };
  }

  const normalizedEnv: TelegramRuntimeConfigPayload = {
    enabled: Boolean(envDefaults.enabled),
    botToken: envDefaults.botToken.trim(),
    mode: envDefaults.mode === 'webhook' ? 'webhook' : 'polling',
    webhookUrl: envDefaults.webhookUrl.trim(),
    webhookSecret: envDefaults.webhookSecret.trim(),
    allowGroups: Boolean(envDefaults.allowGroups),
    miniAppUrl: envDefaults.miniAppUrl.trim().replace(/\/+$/, '')
  };

  return {
    ...normalizedEnv,
    source: 'env',
    hasToken: normalizedEnv.botToken.length > 0,
    maskedToken: maskTelegramToken(normalizedEnv.botToken),
    updatedAt: null,
    updatedBy: null
  };
}
