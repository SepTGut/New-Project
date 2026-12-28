import { z } from 'zod';

export const APP_ROLES = ['admin', 'gudang', 'teknisi', 'viewer'] as const;
export type AppRole = (typeof APP_ROLES)[number];
export const appRoleSchema = z.enum(APP_ROLES);

export const BOT_CHANNELS = ['whatsapp', 'telegram'] as const;
export type BotChannel = (typeof BOT_CHANNELS)[number];
export const botChannelSchema = z.enum(BOT_CHANNELS);

export const MUTATION_SOURCES = ['whatsapp', 'telegram', 'web'] as const;
export type MutationSource = (typeof MUTATION_SOURCES)[number];
export const mutationSourceSchema = z.enum(MUTATION_SOURCES);

export type GasServiceName = 'opname' | 'wpl';

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION'
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'SIGNATURE_INVALID'
  | 'ACTION_FORBIDDEN'
  | 'DUPLICATE_TXN'
  | 'DUPLICATE_SUBMIT'
  | 'NOT_FOUND'
  | 'LOCK_TIMEOUT'
  | 'PHOTO_FAILED'
  | 'INTERNAL_ERROR'
  | 'WEBHOOK_NOT_CONFIGURED'
  | 'TIMESTAMP_EXPIRED'
  | 'NONCE_REPLAYED'
  | 'INVALID_JSON'
  | 'INVALID_REQUEST'
  | 'UNKNOWN_ACTION';

export interface ApiEnvelope<T> {
  ok: boolean;
  data: T | null;
  error: {
    code: ApiErrorCode | string;
    message: string;
    gasCode?: string | undefined;
  } | null;
  meta: {
    source: 'gas-live' | 'api-cache' | 'offline-outbox';
    requestId: string;
    timestamp: string;
  };
}

export interface GasWebhookEnvelope<T> {
  ok: boolean;
  data: T | null;
  error: {
    code: string;
    message: string;
  } | null;
  meta: {
    service: GasServiceName;
    action: string;
    gasCode: string | null;
    executedAt: string;
  };
}

export interface GasAboutInfo {
  appName: string;
  version: string;
  author: string;
  institution: string;
}

export const TXN_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export const operatorBindingSchema = z.object({
  phoneE164: z.string().trim().regex(/^\d{8,15}$/, 'Nomor WA wajib format digit E.164 tanpa tanda +'),
  operatorName: z.string().trim().min(1, 'Nama operator wajib diisi').max(80),
  role: appRoleSchema,
  allowOpname: z.boolean(),
  allowWpl: z.boolean(),
  active: z.boolean()
});

export type OperatorBinding = z.infer<typeof operatorBindingSchema>;

export const telegramBindingSchema = z.object({
  telegramUserId: z
    .string()
    .trim()
    .regex(/^\d{4,20}$/, 'Telegram User ID wajib berupa angka 4-20 digit'),
  username: z.string().trim().max(64).nullable().optional(),
  displayName: z.string().trim().max(120).nullable().optional(),
  operatorName: z.string().trim().min(1, 'Nama operator wajib diisi').max(80),
  role: appRoleSchema,
  allowOpname: z.boolean(),
  allowWpl: z.boolean(),
  active: z.boolean()
});

export type TelegramBinding = z.infer<typeof telegramBindingSchema>;

export interface BotOperatorBinding extends OperatorBinding {
  channel?: BotChannel | undefined;
  telegramUserId?: string | undefined;
  telegramUsername?: string | null | undefined;
}
