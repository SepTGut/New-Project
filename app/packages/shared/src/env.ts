import { z } from 'zod';

export interface EnvValidationIssue {
  key: string;
  message: string;
}

/**
 * Thrown during fail-fast startup when environment variables are missing,
 * malformed, or contain placeholder/weak values. Never includes raw secret values.
 */
export class EnvValidationError extends Error {
  readonly issues: readonly EnvValidationIssue[];

  constructor(issues: EnvValidationIssue[]) {
    const summary = issues.map((i) => `- ${i.key}: ${i.message}`).join('\n');
    super(`Environment validation failed:\n${summary}`);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /<[^>]+>/,
  /change[-_]?me/i,
  /replace[-_]?me/i,
  /example/i,
  /admin123/i,
  /default[-_]?secret/i
];

function containsPlaceholder(value: string): boolean {
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value));
}

function secretSchema(minLength = 32): z.ZodType<string, z.ZodTypeDef, unknown> {
  return z
    .string({ required_error: 'Wajib diisi.' })
    .trim()
    .min(1, 'Wajib diisi dan tidak boleh kosong.')
    .refine((val) => val.length >= minLength, {
      message: `Panjang secret minimal ${minLength} karakter.`
    })
    .refine((val) => !containsPlaceholder(val), {
      message: 'Secret masih berisi nilai placeholder atau contoh tidak aman.'
    });
}

/**
 * Strict boolean string parser (never uses `z.coerce.boolean()` because
 * `Boolean("false") === true`).
 */
export function envBoolean(defaultVal: boolean): z.ZodType<boolean, z.ZodTypeDef, unknown> {
  return z
    .union([z.string(), z.boolean(), z.undefined()])
    .transform((raw, ctx) => {
      if (typeof raw === 'boolean') return raw;
      if (raw === undefined) return defaultVal;
      const normalized = raw.trim().toLowerCase();
      if (normalized === '') return defaultVal;
      if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
      if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Nilai boolean tidak valid (gunakan true/false, 1/0, atau yes/no).'
      });
      return z.NEVER;
    });
}

function isValidHttpUrl(raw: string): URL | null {
  if (containsPlaceholder(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function envUrl(options: { requireHttpsInProd?: boolean } = {}): z.ZodType<string, z.ZodTypeDef, unknown> {
  return z
    .string({ required_error: 'URL wajib diisi.' })
    .trim()
    .min(1, 'URL tidak boleh kosong.')
    .superRefine((val, ctx) => {
      const parsed = isValidHttpUrl(val);
      if (!parsed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: options.requireHttpsInProd
            ? 'URL harus berupa HTTP/HTTPS valid tanpa placeholder.'
            : 'URL harus berupa HTTP/HTTPS valid tanpa placeholder.'
        });
      }
    });
}

const nodeEnvSchema = z.enum(['development', 'test', 'production']).default('production');
const logLevelSchema = z
  .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
  .default('info');

const portSchema = (defaultPort: number) =>
  z.preprocess(
    (val) => (val === undefined || String(val).trim() === '' ? defaultPort : Number(val)),
    z
      .number({ invalid_type_error: 'Port harus berupa angka.' })
      .int('Port harus bilangan bulat.')
      .min(1, 'Port minimal 1.')
      .max(65535, 'Port maksimal 65535.')
  );

const corsOriginSchema = z
  .string({ required_error: 'CORS_ORIGIN wajib diisi.' })
  .trim()
  .min(1, 'CORS_ORIGIN tidak boleh kosong.')
  .superRefine((val, ctx) => {
    const origins = val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (origins.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'CORS_ORIGIN minimal berisi 1 origin URL valid.'
      });
      return;
    }
    for (const origin of origins) {
      if (!isValidHttpUrl(origin)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Setiap origin CORS harus berupa URL HTTP/HTTPS valid tanpa placeholder.'
        });
        return;
      }
    }
  });

export const apiEnvSchema = z
  .object({
    NODE_ENV: nodeEnvSchema,
    TZ: z.string().trim().min(1).default('Asia/Jakarta'),
    LOG_LEVEL: logLevelSchema,
    API_HOST: z.string().trim().min(1).default('0.0.0.0'),
    API_PORT: portSchema(4000),
    SQLITE_PATH: z.string().trim().min(1, 'SQLITE_PATH wajib diisi.'),
    CORS_ORIGIN: corsOriginSchema,
    JWT_ACCESS_SECRET: secretSchema(32),
    JWT_REFRESH_SECRET: secretSchema(32),
    JWT_ACCESS_TTL: z.string().trim().min(1).default('15m'),
    JWT_REFRESH_TTL: z.string().trim().min(1).default('7d'),
    INTERNAL_BOT_SECRET: secretSchema(32),
    WAHA_BASE_URL: envUrl(),
    WAHA_API_KEY: secretSchema(32),
    WAHA_SESSION: z.string().trim().min(1).default('default'),
    OPNAME_GAS_EXEC_URL: envUrl({ requireHttpsInProd: true }),
    OPNAME_WEBHOOK_SECRET: secretSchema(32),
    WPL_GAS_EXEC_URL: envUrl({ requireHttpsInProd: true }),
    WPL_WEBHOOK_SECRET: secretSchema(32)
  })
  .superRefine((data, ctx) => {
    if (data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET tidak boleh sama dengan JWT_ACCESS_SECRET.'
      });
    }
    if (data.NODE_ENV === 'production') {
      if (!data.OPNAME_GAS_EXEC_URL.startsWith('https://')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OPNAME_GAS_EXEC_URL'],
          message: 'OPNAME_GAS_EXEC_URL wajib menggunakan HTTPS saat NODE_ENV=production.'
        });
      }
      if (!data.WPL_GAS_EXEC_URL.startsWith('https://')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WPL_GAS_EXEC_URL'],
          message: 'WPL_GAS_EXEC_URL wajib menggunakan HTTPS saat NODE_ENV=production.'
        });
      }
    }
  });

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export const botEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  TZ: z.string().trim().min(1).default('Asia/Jakarta'),
  LOG_LEVEL: logLevelSchema,
  BOT_HOST: z.string().trim().min(1).default('0.0.0.0'),
  BOT_PORT: portSchema(4100),
  API_INTERNAL_URL: envUrl(),
  INTERNAL_BOT_SECRET: secretSchema(32),
  WAHA_BASE_URL: envUrl(),
  WAHA_API_KEY: secretSchema(32),
  WAHA_SESSION: z.string().trim().min(1).default('default'),
  WHATSAPP_HOOK_HMAC_KEY: secretSchema(32),
  WA_ALLOW_GROUPS: envBoolean(false)
});

export type BotEnv = z.infer<typeof botEnvSchema>;

function formatAndThrowZodError(error: z.ZodError): never {
  const issues: EnvValidationIssue[] = error.issues.map((issue) => ({
    key: issue.path.length > 0 ? issue.path.join('.') : 'env',
    message: issue.message
  }));
  throw new EnvValidationError(issues);
}

export function parseApiEnv(rawEnv: Record<string, string | undefined> = process.env): ApiEnv {
  const parsed = apiEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    formatAndThrowZodError(parsed.error);
  }
  return parsed.data;
}

export function parseBotEnv(rawEnv: Record<string, string | undefined> = process.env): BotEnv {
  const parsed = botEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    formatAndThrowZodError(parsed.error);
  }
  return parsed.data;
}
