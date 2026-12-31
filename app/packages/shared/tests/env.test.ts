import { describe, expect, it } from 'vitest';
import { EnvValidationError, parseApiEnv, parseBotEnv } from '../src/env.js';

const SECRET_A = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const SECRET_B = 'f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f';
const SECRET_C = '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';
const SECRET_D = 'ffeeddccbbaa00998877665544332211ffeeddccbbaa00998877665544332211';
const SECRET_E = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const SECRET_F = '99887766554433221100ffeeddccbbaa99887766554433221100ffeeddccbbaa';

function validApiEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    TZ: 'Asia/Jakarta',
    LOG_LEVEL: 'info',
    API_HOST: '0.0.0.0',
    API_PORT: '4000',
    SQLITE_PATH: '/data/app.db',
    CORS_ORIGIN: 'https://opname.internal.local',
    JWT_ACCESS_SECRET: SECRET_A,
    JWT_REFRESH_SECRET: SECRET_B,
    JWT_ACCESS_TTL: '15m',
    JWT_REFRESH_TTL: '7d',
    INTERNAL_BOT_SECRET: SECRET_C,
    WAHA_BASE_URL: 'http://waha:3000',
    WAHA_API_KEY: SECRET_D,
    WAHA_SESSION: 'default',
    OPNAME_GAS_EXEC_URL: 'https://script.google.com/macros/s/OPN_DEPLOY_123/exec',
    OPNAME_WEBHOOK_SECRET: SECRET_E,
    WPL_GAS_EXEC_URL: 'https://script.google.com/macros/s/WPL_DEPLOY_456/exec',
    WPL_WEBHOOK_SECRET: SECRET_F,
    ...overrides
  };
}

function validBotEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    TZ: 'Asia/Jakarta',
    LOG_LEVEL: 'info',
    BOT_HOST: '0.0.0.0',
    BOT_PORT: '4100',
    API_INTERNAL_URL: 'http://api:4000',
    INTERNAL_BOT_SECRET: SECRET_C,
    WAHA_BASE_URL: 'http://waha:3000',
    WAHA_API_KEY: SECRET_D,
    WAHA_SESSION: 'default',
    WHATSAPP_HOOK_HMAC_KEY: SECRET_E,
    WA_ALLOW_GROUPS: 'false',
    ...overrides
  };
}

describe('Fail-fast env validation (S2, S11)', () => {
  it('parses valid API and Bot environment objects cleanly', () => {
    const api = parseApiEnv(validApiEnv());
    expect(api.API_PORT).toBe(4000);
    expect(api.CORS_ORIGIN).toBe('https://opname.internal.local');

    const bot = parseBotEnv(validBotEnv());
    expect(bot.BOT_PORT).toBe(4100);
    expect(bot.WA_ALLOW_GROUPS).toBe(false);

    const botWithGroups = parseBotEnv(validBotEnv({ WA_ALLOW_GROUPS: 'true' }));
    expect(botWithGroups.WA_ALLOW_GROUPS).toBe(true);
  });

  it('rejects missing keys, short secrets, placeholders, and never leaks secret values in error messages', () => {
    const shortSecret = 'short_secret_value_for_test';
    try {
      parseApiEnv(
        validApiEnv({
          JWT_ACCESS_SECRET: shortSecret,
          OPNAME_WEBHOOK_SECRET: '<generate-64-hex-chars>',
          WPL_WEBHOOK_SECRET: 'change-me-to-something-much-longer-than-32-chars',
          SQLITE_PATH: undefined
        })
      );
      expect.unreachable('Expected parseApiEnv to throw EnvValidationError');
    } catch (err) {
      expect(err).toBeInstanceOf(EnvValidationError);
      const envErr = err as EnvValidationError;
      const keys = envErr.issues.map((i) => i.key);
      expect(keys).toContain('JWT_ACCESS_SECRET');
      expect(keys).toContain('OPNAME_WEBHOOK_SECRET');
      expect(keys).toContain('WPL_WEBHOOK_SECRET');
      expect(keys).toContain('SQLITE_PATH');

      // Secret raw values must never appear in the thrown error message
      expect(envErr.message).not.toContain(shortSecret);
      expect(envErr.message).not.toContain('change-me-to-something');
    }
  });

  it('rejects identical JWT access and refresh secrets', () => {
    expect(() =>
      parseApiEnv(
        validApiEnv({
          JWT_ACCESS_SECRET: SECRET_A,
          JWT_REFRESH_SECRET: SECRET_A
        })
      )
    ).toThrowError(EnvValidationError);
  });

  it('requires HTTPS GAS URLs in production but allows HTTP in development/test', () => {
    expect(() =>
      parseApiEnv(
        validApiEnv({
          NODE_ENV: 'production',
          OPNAME_GAS_EXEC_URL: 'http://localhost:8787/exec'
        })
      )
    ).toThrowError(EnvValidationError);

    const dev = parseApiEnv(
      validApiEnv({
        NODE_ENV: 'development',
        OPNAME_GAS_EXEC_URL: 'http://localhost:8787/exec',
        WPL_GAS_EXEC_URL: 'http://localhost:8788/exec'
      })
    );
    expect(dev.OPNAME_GAS_EXEC_URL).toBe('http://localhost:8787/exec');
  });

  it('rejects invalid boolean strings for WA_ALLOW_GROUPS instead of coercing truthy', () => {
    expect(() =>
      parseBotEnv(validBotEnv({ WA_ALLOW_GROUPS: 'maybe' }))
    ).toThrowError(EnvValidationError);
  });

  it('supports Telegram-only polling without requiring WAHA secrets or URLs', () => {
    const api = parseApiEnv(
      validApiEnv({
        WA_ENABLED: 'false',
        WAHA_BASE_URL: '',
        WAHA_API_KEY: '',
        TELEGRAM_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: '7123456789:AAH_test_valid_token_0123456789abcdef',
        TELEGRAM_MODE: 'polling'
      })
    );
    expect(api.WA_ENABLED).toBe(false);
    expect(api.TELEGRAM_ENABLED).toBe(true);
    expect(api.TELEGRAM_MODE).toBe('polling');

    const bot = parseBotEnv(
      validBotEnv({
        WA_ENABLED: 'false',
        WAHA_BASE_URL: '',
        WAHA_API_KEY: '',
        WHATSAPP_HOOK_HMAC_KEY: '',
        TELEGRAM_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: '7123456789:AAH_test_valid_token_0123456789abcdef',
        TELEGRAM_MODE: 'polling'
      })
    );
    expect(bot.WA_ENABLED).toBe(false);
    expect(bot.TELEGRAM_ENABLED).toBe(true);
    expect(bot.TELEGRAM_ALLOW_GROUPS).toBe(false);
  });

  it('supports both WhatsApp and Telegram active simultaneously', () => {
    const bot = parseBotEnv(
      validBotEnv({
        WA_ENABLED: 'true',
        TELEGRAM_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: '7123456789:AAH_test_valid_token_0123456789abcdef',
        TELEGRAM_MODE: 'webhook',
        TELEGRAM_WEBHOOK_URL: 'https://bot.internal.local/webhook/telegram',
        TELEGRAM_WEBHOOK_SECRET: SECRET_A
      })
    );
    expect(bot.WA_ENABLED).toBe(true);
    expect(bot.TELEGRAM_ENABLED).toBe(true);
    expect(bot.TELEGRAM_MODE).toBe('webhook');
  });

  it('fails fast when both WA_ENABLED and TELEGRAM_ENABLED are false, or on bad Telegram credentials', () => {
    expect(() =>
      parseBotEnv(validBotEnv({ WA_ENABLED: 'false', TELEGRAM_ENABLED: 'false' }))
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseApiEnv(
        validApiEnv({
          TELEGRAM_ENABLED: 'true',
          TELEGRAM_BOT_TOKEN: 'not-a-valid-token'
        })
      )
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseBotEnv(
        validBotEnv({
          NODE_ENV: 'production',
          TELEGRAM_ENABLED: 'true',
          TELEGRAM_BOT_TOKEN: '7123456789:AAH_test_valid_token_0123456789abcdef',
          TELEGRAM_MODE: 'webhook',
          TELEGRAM_WEBHOOK_URL: 'http://insecure.local/webhook/telegram',
          TELEGRAM_WEBHOOK_SECRET: 'short'
        })
      )
    ).toThrowError(EnvValidationError);
  });
});
