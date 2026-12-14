import { DatabaseSync } from 'node:sqlite';
import {
  ApiEnv,
  AppRole,
  GasHttpClient,
  GasServiceName,
  GasWebhookEnvelope,
  OpnameGasClient,
  WplGasClient,
  parseApiEnv
} from '@app/shared';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createUser } from '../src/db/repositories/userRepo.js';
import { openDatabase } from '../src/db/sqlite.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { WahaClient, WahaQrResult, WahaSessionStatus } from '../src/modules/bot-bridge/wahaClient.js';

export const TEST_INTERNAL_BOT_SECRET =
  '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';

export function createTestEnv(overrides: Record<string, string | undefined> = {}): ApiEnv {
  return parseApiEnv({
    NODE_ENV: 'test',
    TZ: 'Asia/Jakarta',
    LOG_LEVEL: 'silent',
    API_HOST: '127.0.0.1',
    API_PORT: '4000',
    SQLITE_PATH: ':memory:',
    CORS_ORIGIN: 'https://opname.test.local',
    JWT_ACCESS_SECRET: 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990000',
    JWT_REFRESH_SECRET: '9999000088887777666655554444333322221111ffffffeeeeddddccccbbbbaaaa',
    JWT_ACCESS_TTL: '15m',
    JWT_REFRESH_TTL: '7d',
    INTERNAL_BOT_SECRET: TEST_INTERNAL_BOT_SECRET,
    WAHA_BASE_URL: 'http://waha.local:3000',
    WAHA_API_KEY: 'waha_key_0123456789abcdef0123456789abcdef0123456789abcdef',
    WAHA_SESSION: 'default',
    OPNAME_GAS_EXEC_URL: 'https://script.google.com/macros/s/OPN_TEST_ID/exec',
    OPNAME_WEBHOOK_SECRET: 'opn_sec_0123456789abcdef0123456789abcdef0123456789abcdef',
    WPL_GAS_EXEC_URL: 'https://script.google.com/macros/s/WPL_TEST_ID/exec',
    WPL_WEBHOOK_SECRET: 'wpl_sec_0123456789abcdef0123456789abcdef0123456789abcdef',
    ...overrides
  });
}

export function gasOk<T>(
  service: GasServiceName,
  action: string,
  data: T
): GasWebhookEnvelope<T> {
  return {
    ok: true,
    data,
    error: null,
    meta: {
      service,
      action,
      gasCode: null,
      executedAt: '2026-12-14T10:00:00+07:00'
    }
  };
}

export function gasErr<T = never>(
  service: GasServiceName,
  action: string,
  code: string,
  message: string
): GasWebhookEnvelope<T> {
  return {
    ok: false,
    data: null,
    error: { code, message },
    meta: {
      service,
      action,
      gasCode: code,
      executedAt: '2026-12-14T10:00:00+07:00'
    }
  };
}

export interface MockGasCalls {
  opnameCalls: Array<{ action: string; payload: Record<string, unknown> }>;
  wplCalls: Array<{ action: string; payload: Record<string, unknown> }>;
}

export interface TestHarness {
  db: DatabaseSync;
  env: ApiEnv;
  app: FastifyInstance;
  calls: MockGasCalls;
  setOpnameHandler: (
    fn: (action: string, payload: Record<string, unknown>) => Promise<GasWebhookEnvelope<unknown>> | GasWebhookEnvelope<unknown>
  ) => void;
  setWplHandler: (
    fn: (action: string, payload: Record<string, unknown>) => Promise<GasWebhookEnvelope<unknown>> | GasWebhookEnvelope<unknown>
  ) => void;
  mockWaha: {
    status: WahaSessionStatus;
    qr: WahaQrResult;
    pairingCode: string;
    lidMap: Record<string, string | null>;
    resetCount: number;
  };
  createTestUser: (opts: {
    username: string;
    password: string;
    displayName: string;
    role: AppRole;
    allowOpname?: boolean;
    allowWpl?: boolean;
    isSharedKiosk?: boolean;
    active?: boolean;
  }) => Promise<number>;
  loginAndGetToken: (username: string, password: string) => Promise<{
    accessToken: string;
    cookiesHeader: string;
  }>;
  close: () => Promise<void>;
}

export async function createTestHarness(): Promise<TestHarness> {
  const db = openDatabase(':memory:');
  const env = createTestEnv();
  const calls: MockGasCalls = { opnameCalls: [], wplCalls: [] };

  let opnameHandler: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<GasWebhookEnvelope<unknown>> | GasWebhookEnvelope<unknown> = (action) =>
    gasOk('opname', action, {});

  let wplHandler: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<GasWebhookEnvelope<unknown>> | GasWebhookEnvelope<unknown> = (action) =>
    gasOk('wpl', action, {});

  const opnameHttp = new GasHttpClient({
    service: 'opname',
    execUrl: env.OPNAME_GAS_EXEC_URL,
    secret: env.OPNAME_WEBHOOK_SECRET,
    maxRetries: 0,
    fetchImpl: async (_url, init) => {
      const parsed = JSON.parse(String(init?.body)) as {
        action: string;
        payload: Record<string, unknown>;
      };
      calls.opnameCalls.push({ action: parsed.action, payload: parsed.payload });
      const envelope = await opnameHandler(parsed.action, parsed.payload);
      return new Response(JSON.stringify(envelope), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    }
  });

  const wplHttp = new GasHttpClient({
    service: 'wpl',
    execUrl: env.WPL_GAS_EXEC_URL,
    secret: env.WPL_WEBHOOK_SECRET,
    maxRetries: 0,
    fetchImpl: async (_url, init) => {
      const parsed = JSON.parse(String(init?.body)) as {
        action: string;
        payload: Record<string, unknown>;
      };
      calls.wplCalls.push({ action: parsed.action, payload: parsed.payload });
      const envelope = await wplHandler(parsed.action, parsed.payload);
      return new Response(JSON.stringify(envelope), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    }
  });

  const opnameClient = new OpnameGasClient(opnameHttp);
  const wplClient = new WplGasClient(wplHttp);

  const mockWaha = {
    status: {
      name: 'default',
      status: 'WORKING',
      me: { id: '628111000222@c.us', pushName: 'Bot PKL' }
    } as WahaSessionStatus,
    qr: {
      contentType: 'image/png',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo='
    } as WahaQrResult,
    pairingCode: '1234-5678',
    lidMap: {} as Record<string, string | null>,
    resetCount: 0
  };

  const wahaClient: WahaClient = {
    getStatus: async () => mockWaha.status,
    getQr: async () => mockWaha.qr,
    requestPairingCode: async () => ({ code: mockWaha.pairingCode }),
    resetSession: async () => {
      mockWaha.resetCount++;
      return { restarted: true, status: 'SCAN_QR_CODE' };
    },
    resolveLid: async (lid: string) => mockWaha.lidMap[lid] ?? null
  };

  const app = await buildApp({
    db,
    env,
    opnameClient,
    wplClient,
    wahaClient,
    logger: false
  });

  return {
    db,
    env,
    app,
    calls,
    setOpnameHandler: (fn) => {
      opnameHandler = fn;
    },
    setWplHandler: (fn) => {
      wplHandler = fn;
    },
    mockWaha,
    createTestUser: async (opts) => {
      const passwordHash = await hashPassword(opts.password);
      const user = createUser(db, {
        username: opts.username,
        displayName: opts.displayName,
        passwordHash,
        role: opts.role,
        allowOpname: opts.allowOpname ?? true,
        allowWpl: opts.allowWpl ?? true,
        isSharedKiosk: opts.isSharedKiosk ?? false,
        active: opts.active ?? true
      });
      return user.id;
    },
    loginAndGetToken: async (username: string, password: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username, password }
      });
      const json = res.json() as {
        ok: boolean;
        data: { accessToken: string } | null;
      };
      if (!json.ok || !json.data) {
        throw new Error(`Login failed in test helper for ${username}: ${res.body}`);
      }
      const rawCookies = res.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
      return {
        accessToken: json.data.accessToken,
        cookiesHeader: rawCookies
      };
    },
    close: async () => {
      await app.close();
      db.close();
    }
  };
}
