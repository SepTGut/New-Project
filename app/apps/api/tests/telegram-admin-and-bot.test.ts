import { createHmac } from 'node:crypto';
import { GasHttpClient, OpnameGasClient, WplGasClient } from '@app/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createUser } from '../src/db/repositories/userRepo.js';
import { openDatabase } from '../src/db/sqlite.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { HttpTelegramAdminClient } from '../src/modules/bot-bridge/telegramAdminClient.js';
import { DisabledWahaClient } from '../src/modules/bot-bridge/wahaClient.js';
import {
  TEST_INTERNAL_BOT_SECRET,
  TestHarness,
  createTestEnv,
  createTestHarness,
  gasOk
} from './helpers.js';

describe('Telegram admin bindings, pending approvals, audit events & WA-disabled mode', () => {
  let h: TestHarness;
  let adminToken = '';

  beforeEach(async () => {
    h = await createTestHarness();
    await h.createTestUser({
      username: 'admin1',
      password: 'PasswordAdmin123!',
      displayName: 'Admin Utama',
      role: 'admin'
    });
    adminToken = (await h.loginAndGetToken('admin1', 'PasswordAdmin123!')).accessToken;
  });

  afterEach(async () => {
    await h.close();
  });

  it('captures unknown Telegram users as pending, approves in 1 click, manages bindings, and records channel=telegram audits', async () => {
    // 1. Unknown Telegram user messages bot -> auto-captured in telegram_pending_users
    const unknownRes = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/identity/resolve',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: {
        channel: 'telegram',
        rawFrom: 'tg:987654321',
        telegramUserId: '987654321',
        username: 'teknisi_satu',
        pushName: 'Andi Saputra'
      }
    });
    expect(unknownRes.statusCode).toBe(200);
    expect(unknownRes.json().data.authorized).toBe(false);
    expect(unknownRes.json().data.channel).toBe('telegram');
    expect(unknownRes.json().data.telegramUserId).toBe('987654321');

    const pendingRes = await h.app.inject({
      method: 'GET',
      url: '/api/admin/telegram/pending',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(pendingRes.statusCode).toBe(200);
    expect(pendingRes.json().data).toHaveLength(1);
    expect(pendingRes.json().data[0].username).toBe('teknisi_satu');

    // 2. Admin approves pending Telegram user in 1 click -> removes pending & creates binding
    const approveRes = await h.app.inject({
      method: 'POST',
      url: '/api/admin/telegram/pending/987654321/approve',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        operatorName: 'Andi Resmi',
        role: 'teknisi',
        allowOpname: true,
        allowWpl: true
      }
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().data.operatorName).toBe('Andi Resmi');
    expect(approveRes.json().data.allowOpname).toBe(true);
    expect(approveRes.json().data.active).toBe(true);

    const pendingAfter = await h.app.inject({
      method: 'GET',
      url: '/api/admin/telegram/pending',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(pendingAfter.json().data).toHaveLength(0);

    // 3. Identity resolve now authorizes user
    const resolvedRes = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/identity/resolve',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: {
        channel: 'telegram',
        rawFrom: 'tg:987654321',
        telegramUserId: '987654321',
        username: 'teknisi_satu'
      }
    });
    expect(resolvedRes.json().data.authorized).toBe(true);
    expect(resolvedRes.json().data.binding.telegramUserId).toBe('987654321');
    expect(resolvedRes.json().data.binding.operatorName).toBe('Andi Resmi');

    // 4. Bot Opname + WPL GAS writes with X-Bot-Channel: telegram log channel='telegram' and source='telegram'
    const opnApply = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/gas/opname/apply',
      headers: {
        'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET,
        'x-bot-channel': 'telegram'
      },
      payload: {
        id: '00042',
        qty: '+2',
        by: 'Andi Resmi',
        txnId: 'TG_apply_0001'
      }
    });
    expect(opnApply.statusCode).toBe(200);

    const wplSubmit = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/gas/wpl/report.submit',
      headers: {
        'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET,
        'x-bot-channel': 'telegram'
      },
      payload: {
        txnId: 'TG_wpl_0001',
        user: 'Andi Resmi',
        lokasi: 'GSG-ELE-001',
        tanggalMulai: '2026-12-21T08:00:00Z',
        progres: 65,
        statusPerday: 'Open',
        jobStatus: 'InProgress',
        source: 'telegram'
      }
    });
    expect(wplSubmit.statusCode).toBe(200);
    expect(h.calls.wplCalls.at(-1)?.payload.source).toBe('telegram');

    const auditRes = await h.app.inject({
      method: 'GET',
      url: '/api/admin/audit?limit=10',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    const events = auditRes.json().data as Array<{ action: string; channel: string }>;
    expect(events.some((e) => e.action === 'opname.apply' && e.channel === 'telegram')).toBe(true);
    expect(events.some((e) => e.action === 'wpl.report.submit' && e.channel === 'telegram')).toBe(true);

    // 5. Patch & delete binding
    const patchRes = await h.app.inject({
      method: 'PATCH',
      url: '/api/admin/telegram/bindings/987654321',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { active: false }
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.active).toBe(false);

    const delRes = await h.app.inject({
      method: 'DELETE',
      url: '/api/admin/telegram/bindings/987654321',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().data.deleted).toBe(true);
  });

  it('serves Telegram status & handles WA_ENABLED=false gracefully across admin endpoints', async () => {
    const db = openDatabase(':memory:');
    const token = '7123456789:AAH_test_valid_token_0123456789abcdef';
    const env = createTestEnv({
      WA_ENABLED: 'false',
      WAHA_BASE_URL: '',
      WAHA_API_KEY: '',
      TELEGRAM_ENABLED: 'true',
      TELEGRAM_BOT_TOKEN: token,
      TELEGRAM_MODE: 'polling'
    });

    const makeMockClient = (service: 'opname' | 'wpl') =>
      new GasHttpClient({
        service,
        execUrl: service === 'opname' ? env.OPNAME_GAS_EXEC_URL : env.WPL_GAS_EXEC_URL,
        secret: service === 'opname' ? env.OPNAME_WEBHOOK_SECRET : env.WPL_WEBHOOK_SECRET,
        fetchImpl: async () =>
          new Response(JSON.stringify(gasOk(service, `${service}.health`, { healthy: true })), {
            status: 200
          })
      });

    const telegramClient = new HttpTelegramAdminClient({
      token,
      mode: 'polling',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            ok: true,
            result: { id: 555123, username: 'OpnameWplBot', first_name: 'Opname Bot' }
          }),
          { status: 200 }
        )
    });

    const app = await buildApp({
      db,
      env,
      opnameClient: new OpnameGasClient(makeMockClient('opname')),
      wplClient: new WplGasClient(makeMockClient('wpl')),
      wahaClient: new DisabledWahaClient(),
      waEnabled: false,
      telegramClient,
      logger: false
    });

    const hash = await hashPassword('PasswordAdmin123!');
    createUser(db, {
      username: 'adm2',
      displayName: 'Admin Telegram',
      passwordHash: hash,
      role: 'admin',
      allowOpname: true,
      allowWpl: true
    });
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'adm2', password: 'PasswordAdmin123!' }
    });
    const jwt = loginRes.json().data.accessToken as string;

    const waStatus = await app.inject({
      method: 'GET',
      url: '/api/admin/bot/status',
      headers: { authorization: `Bearer ${jwt}` }
    });
    expect(waStatus.statusCode).toBe(200);
    expect(waStatus.json().data.enabled).toBe(false);
    expect(waStatus.json().data.status).toBe('DISABLED');

    const qrDisabled = await app.inject({
      method: 'GET',
      url: '/api/admin/bot/qr',
      headers: { authorization: `Bearer ${jwt}` }
    });
    expect(qrDisabled.statusCode).toBe(400);

    const tgStatus = await app.inject({
      method: 'GET',
      url: '/api/admin/telegram/status',
      headers: { authorization: `Bearer ${jwt}` }
    });
    expect(tgStatus.statusCode).toBe(200);
    expect(tgStatus.json().data.enabled).toBe(true);
    expect(tgStatus.json().data.bot.username).toBe('OpnameWplBot');

    const deep = await app.inject({
      method: 'GET',
      url: '/api/admin/health/deep',
      headers: { authorization: `Bearer ${jwt}` }
    });
    expect(deep.statusCode).toBe(200);
    expect(deep.json().data.waha.enabled).toBe(false);
    expect(deep.json().data.telegram.ok).toBe(true);
    expect(deep.json().data.telegram.bot.username).toBe('OpnameWplBot');

    await app.close();
    db.close();
  });

  it('encrypts live Telegram token config in SQLite, validates via getMe, notifies bot reload, and resets to .env', async () => {
    const db = openDatabase(':memory:');
    const reloadCalls: Array<{ url: string; secret: string | null }> = [];
    const env = createTestEnv({
      WA_ENABLED: 'true',
      TELEGRAM_ENABLED: 'false',
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_MODE: 'polling',
      BOT_INTERNAL_URL: 'http://bot.internal:4100'
    });

    const makeMockClient = (service: 'opname' | 'wpl') =>
      new GasHttpClient({
        service,
        execUrl: service === 'opname' ? env.OPNAME_GAS_EXEC_URL : env.WPL_GAS_EXEC_URL,
        secret: service === 'opname' ? env.OPNAME_WEBHOOK_SECRET : env.WPL_WEBHOOK_SECRET,
        fetchImpl: async () =>
          new Response(JSON.stringify(gasOk(service, `${service}.health`, { healthy: true })), {
            status: 200
          })
      });

    const validToken = '8123456789:AAH_live_office_bot_token_0123456789012';
    const failToken = '9123456789:AAH_bad_token_from_user_0123456789abcdef';

    const app = await buildApp({
      db,
      env,
      opnameClient: new OpnameGasClient(makeMockClient('opname')),
      wplClient: new WplGasClient(makeMockClient('wpl')),
      wahaClient: new DisabledWahaClient(),
      waEnabled: false,
      telegramFetchImpl: async (input) => {
        const url = String(input);
        if (url.includes(failToken)) {
          return new Response(
            JSON.stringify({ ok: false, description: `Unauthorized token ${failToken}` }),
            { status: 401 }
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            result: { id: 8123456789, username: 'WarehouseLiveBot', first_name: 'Warehouse Bot' }
          }),
          { status: 200 }
        );
      },
      botReloadFetchImpl: async (input, init) => {
        const headers = new Headers(init?.headers);
        reloadCalls.push({
          url: String(input),
          secret: headers.get('x-internal-bot-secret')
        });
        return new Response(JSON.stringify({ ok: true, enabled: true, mode: 'polling' }), {
          status: 200
        });
      },
      logger: false
    });

    const hash = await hashPassword('PasswordAdmin123!');
    createUser(db, {
      username: 'adm_cfg',
      displayName: 'Admin Config',
      passwordHash: hash,
      role: 'admin',
      allowOpname: true,
      allowWpl: true
    });
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'adm_cfg', password: 'PasswordAdmin123!' }
    });
    const jwt = loginRes.json().data.accessToken as string;

    // 1. Rejects malformed token
    const badFormat = await app.inject({
      method: 'PUT',
      url: '/api/admin/telegram/config',
      headers: { authorization: `Bearer ${jwt}` },
      payload: { enabled: true, botToken: 'not-valid' }
    });
    expect(badFormat.statusCode).toBe(400);

    // 2. Rejects token failing Telegram getMe and never leaks raw token
    const badProbe = await app.inject({
      method: 'PUT',
      url: '/api/admin/telegram/config',
      headers: { authorization: `Bearer ${jwt}` },
      payload: { enabled: true, botToken: failToken }
    });
    expect(badProbe.statusCode).toBe(400);
    expect(badProbe.json().error.message).not.toContain(failToken);
    expect(reloadCalls).toHaveLength(0);

    // 3. Accepts valid token, encrypts in SQLite, masks on status, and reloads bot
    const saveRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/telegram/config',
      headers: { authorization: `Bearer ${jwt}` },
      payload: { enabled: true, botToken: validToken, allowGroups: true }
    });
    expect(saveRes.statusCode).toBe(200);
    expect(saveRes.json().data.botReloaded).toBe(true);
    expect(saveRes.json().data.status.enabled).toBe(true);
    expect(saveRes.json().data.status.source).toBe('admin_db');
    expect(saveRes.json().data.status.hasToken).toBe(true);
    expect(saveRes.json().data.status.maskedToken).toBe('812345...9012');
    expect(saveRes.json().data.status.allowGroups).toBe(true);
    expect(saveRes.json().data.status.bot.username).toBe('WarehouseLiveBot');
    expect(saveRes.json().data.status.updatedBy).toBe('adm_cfg');
    expect(JSON.stringify(saveRes.json())).not.toContain(validToken);

    expect(reloadCalls).toEqual([
      {
        url: 'http://bot.internal:4100/internal/telegram/reload',
        secret: TEST_INTERNAL_BOT_SECRET
      }
    ]);

    // Verify encrypted ciphertext in SQLite never stores plaintext token
    const row = db
      .prepare("SELECT value_enc FROM bot_runtime_config WHERE key = 'telegram'")
      .get() as { value_enc: string };
    expect(row.value_enc.startsWith('v1:')).toBe(true);
    expect(row.value_enc).not.toContain(validToken);

    // 4. Internal bot endpoint rejects unauthorized callers and returns decrypted config for bot
    const unauthInternal = await app.inject({
      method: 'GET',
      url: '/internal/bot/telegram/config'
    });
    expect(unauthInternal.statusCode).toBe(401);

    const internalCfg = await app.inject({
      method: 'GET',
      url: '/internal/bot/telegram/config',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET }
    });
    expect(internalCfg.statusCode).toBe(200);
    expect(internalCfg.json().data.enabled).toBe(true);
    expect(internalCfg.json().data.botToken).toBe(validToken);
    expect(internalCfg.json().data.allowGroups).toBe(true);
    expect(internalCfg.json().data.source).toBe('admin_db');

    // 5. Audit log never contains raw token
    const audits = await app.inject({
      method: 'GET',
      url: '/api/admin/audit?limit=10',
      headers: { authorization: `Bearer ${jwt}` }
    });
    expect(audits.statusCode).toBe(200);
    expect(JSON.stringify(audits.json())).not.toContain(validToken);

    // 6. Toggle allowGroups / disable without re-typing token keeps existing token encrypted
    const toggleDisable = await app.inject({
      method: 'PUT',
      url: '/api/admin/telegram/config',
      headers: { authorization: `Bearer ${jwt}` },
      payload: { enabled: false, allowGroups: false }
    });
    expect(toggleDisable.statusCode).toBe(200);
    expect(toggleDisable.json().data.status.enabled).toBe(false);
    expect(toggleDisable.json().data.status.hasToken).toBe(true);
    expect(toggleDisable.json().data.status.maskedToken).toBe('812345...9012');

    // 7. Reset clears Admin DB override back to .env
    const resetRes = await app.inject({
      method: 'DELETE',
      url: '/api/admin/telegram/config',
      headers: { authorization: `Bearer ${jwt}` }
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().data.reset).toBe(true);
    expect(resetRes.json().data.status.source).toBe('env');
    expect(resetRes.json().data.status.hasToken).toBe(false);

    await app.close();
    db.close();
  });

  it('enforces bot admin RBAC on /internal/bot/admin/* and manages pending approvals, bindings, and audit logs', async () => {
    // 1. Seed an active admin Telegram binding, a non-admin binding, a WA binding, and a pending Telegram user
    await h.app.inject({
      method: 'POST',
      url: '/api/admin/telegram/bindings',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        telegramUserId: '100001',
        username: 'tg_admin',
        operatorName: 'Boss Admin',
        role: 'admin',
        allowOpname: true,
        allowWpl: true,
        active: true
      }
    });
    await h.app.inject({
      method: 'POST',
      url: '/api/admin/telegram/bindings',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        telegramUserId: '100002',
        username: 'tg_tech',
        operatorName: 'Teknisi Lapangan',
        role: 'teknisi',
        allowOpname: false,
        allowWpl: true,
        active: true
      }
    });
    await h.app.inject({
      method: 'POST',
      url: '/api/admin/phone-bindings',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        phoneE164: '6281234500099',
        operatorName: 'WA Operator',
        role: 'gudang',
        allowOpname: true,
        allowWpl: false,
        active: true
      }
    });
    await h.app.inject({
      method: 'POST',
      url: '/internal/bot/identity/resolve',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: {
        channel: 'telegram',
        rawFrom: 'tg:100003',
        telegramUserId: '100003',
        username: 'calon_op',
        pushName: 'Calon Operator'
      }
    });

    // 2. Rejects missing internal secret (401) and non-admin actor (403)
    const noSecret = await h.app.inject({
      method: 'GET',
      url: '/internal/bot/admin/summary',
      headers: {
        'x-bot-actor-channel': 'telegram',
        'x-bot-actor-id': '100001'
      }
    });
    expect(noSecret.statusCode).toBe(401);

    const nonAdmin = await h.app.inject({
      method: 'GET',
      url: '/internal/bot/admin/summary',
      headers: {
        'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET,
        'x-bot-actor-channel': 'telegram',
        'x-bot-actor-id': '100002'
      }
    });
    expect(nonAdmin.statusCode).toBe(403);

    const adminHeaders = {
      'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET,
      'x-bot-actor-channel': 'telegram',
      'x-bot-actor-id': '100001'
    };

    // 3. Summary returns counts & status without leaking secrets
    const sumRes = await h.app.inject({
      method: 'GET',
      url: '/internal/bot/admin/summary',
      headers: adminHeaders
    });
    expect(sumRes.statusCode).toBe(200);
    expect(sumRes.json().data.sqliteOk).toBe(true);
    expect(sumRes.json().data.counts.pendingTelegram).toBe(1);
    expect(sumRes.json().data.counts.activeTelegramBindings).toBe(2);
    expect(sumRes.json().data.counts.activePhoneBindings).toBe(1);

    // 4. Approve pending user via bot admin API
    const aprRes = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/admin/pending-telegram/100003/approve',
      headers: adminHeaders,
      payload: { role: 'gudang', allowOpname: true, allowWpl: false }
    });
    expect(aprRes.statusCode).toBe(200);
    expect(aprRes.json().data.role).toBe('gudang');
    expect(aprRes.json().data.allowOpname).toBe(true);

    const pendingAfter = await h.app.inject({
      method: 'GET',
      url: '/internal/bot/admin/pending-telegram',
      headers: adminHeaders
    });
    expect(pendingAfter.json().data).toHaveLength(0);

    // 5. Self-lockout guard rejects deactivating own admin binding (400), allows updating others
    const selfDisable = await h.app.inject({
      method: 'PATCH',
      url: '/internal/bot/admin/telegram-bindings/100001',
      headers: adminHeaders,
      payload: { active: false }
    });
    expect(selfDisable.statusCode).toBe(400);

    const updOther = await h.app.inject({
      method: 'PATCH',
      url: '/internal/bot/admin/telegram-bindings/100002',
      headers: adminHeaders,
      payload: { allowOpname: true, role: 'gudang' }
    });
    expect(updOther.statusCode).toBe(200);
    expect(updOther.json().data.allowOpname).toBe(true);
    expect(updOther.json().data.role).toBe('gudang');

    // 6. Toggle WA phone binding & read audit logs
    const waToggle = await h.app.inject({
      method: 'PATCH',
      url: '/internal/bot/admin/phone-bindings/6281234500099',
      headers: adminHeaders,
      payload: { active: false }
    });
    expect(waToggle.statusCode).toBe(200);
    expect(waToggle.json().data.active).toBe(false);

    const auditRes = await h.app.inject({
      method: 'GET',
      url: '/internal/bot/admin/audit?limit=10',
      headers: adminHeaders
    });
    expect(auditRes.statusCode).toBe(200);
    const actions = (auditRes.json().data as Array<{ action: string }>).map((e) => e.action);
    expect(actions).toContain('bot.admin.telegram_pending.approve');
    expect(actions).toContain('bot.admin.telegram_binding.update');
    expect(actions).toContain('bot.admin.phone_binding.update');
  });

  it('validates HTTPS miniAppUrl, allows dynamic CORS origin, and authenticates bound Telegram Mini App initData', async () => {
    const db = openDatabase(':memory:');
    const botToken = '8123456789:AAH_miniapp_live_token_0123456789abcdef';
    const env = createTestEnv({
      WA_ENABLED: 'false',
      TELEGRAM_ENABLED: 'false',
      TELEGRAM_BOT_TOKEN: ''
    });

    const makeMockClient = (service: 'opname' | 'wpl') =>
      new GasHttpClient({
        service,
        execUrl: service === 'opname' ? env.OPNAME_GAS_EXEC_URL : env.WPL_GAS_EXEC_URL,
        secret: service === 'opname' ? env.OPNAME_WEBHOOK_SECRET : env.WPL_WEBHOOK_SECRET,
        fetchImpl: async () =>
          new Response(JSON.stringify(gasOk(service, `${service}.health`, { healthy: true })), {
            status: 200
          })
      });

    const app = await buildApp({
      db,
      env,
      opnameClient: new OpnameGasClient(makeMockClient('opname')),
      wplClient: new WplGasClient(makeMockClient('wpl')),
      wahaClient: new DisabledWahaClient(),
      waEnabled: false,
      telegramFetchImpl: async () =>
        new Response(
          JSON.stringify({
            ok: true,
            result: { id: 8123456789, username: 'MiniAppBot', first_name: 'Mini App Bot' }
          }),
          { status: 200 }
        ),
      botReloadFetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      logger: false
    });

    const hash = await hashPassword('PasswordAdmin123!');
    createUser(db, {
      username: 'adm_mini',
      displayName: 'Admin MiniApp',
      passwordHash: hash,
      role: 'admin',
      allowOpname: true,
      allowWpl: true
    });
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'adm_mini', password: 'PasswordAdmin123!' }
    });
    const jwt = loginRes.json().data.accessToken as string;

    // 1. Rejects non-HTTPS miniAppUrl
    const badMini = await app.inject({
      method: 'PUT',
      url: '/api/admin/telegram/config',
      headers: { authorization: `Bearer ${jwt}` },
      payload: {
        enabled: true,
        botToken,
        miniAppUrl: 'http://insecure.local:8080'
      }
    });
    expect(badMini.statusCode).toBe(400);

    // 2. Accepts HTTPS miniAppUrl (normalizes trailing slash) and exposes in status & internal config
    const okMini = await app.inject({
      method: 'PUT',
      url: '/api/admin/telegram/config',
      headers: { authorization: `Bearer ${jwt}` },
      payload: {
        enabled: true,
        botToken,
        miniAppUrl: 'https://warehouse-demo.trycloudflare.com/'
      }
    });
    expect(okMini.statusCode).toBe(200);
    expect(okMini.json().data.status.miniAppUrl).toBe('https://warehouse-demo.trycloudflare.com');

    const internalCfg = await app.inject({
      method: 'GET',
      url: '/internal/bot/telegram/config',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET }
    });
    expect(internalCfg.statusCode).toBe(200);
    expect(internalCfg.json().data.miniAppUrl).toBe('https://warehouse-demo.trycloudflare.com');

    // Helper to sign genuine Telegram WebApp initData
    const signInitData = (userObj: Record<string, unknown>, authDateSec: number, token = botToken) => {
      const params = new URLSearchParams();
      params.set('auth_date', String(authDateSec));
      params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
      params.set('user', JSON.stringify(userObj));
      const dataCheck = Array.from(params.entries())
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => `${k}=${v}`)
        .join('\n');
      const secretKey = createHmac('sha256', 'WebAppData').update(token, 'utf8').digest();
      const hmac = createHmac('sha256', secretKey).update(dataCheck, 'utf8').digest('hex');
      params.set('hash', hmac);
      return params.toString();
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const tgUser = { id: 999111, username: 'mini_teknisi', first_name: 'Mini', last_name: 'Teknisi' };

    // 3. Rejects invalid HMAC & expired auth_date with 401
    const badSig = await app.inject({
      method: 'POST',
      url: '/api/auth/telegram-webapp',
      headers: { origin: 'https://warehouse-demo.trycloudflare.com' },
      payload: { initData: signInitData(tgUser, nowSec, '999:wrong_token_012345678901234567890') }
    });
    expect(badSig.statusCode).toBe(401);

    const expiredSig = await app.inject({
      method: 'POST',
      url: '/api/auth/telegram-webapp',
      payload: { initData: signInitData(tgUser, nowSec - 600) }
    });
    expect(expiredSig.statusCode).toBe(401);

    // 4. Unbound valid Telegram user -> 403 & auto-captured into pending list
    const validInitData = signInitData(tgUser, nowSec);
    const unboundRes = await app.inject({
      method: 'POST',
      url: '/api/auth/telegram-webapp',
      payload: { initData: validInitData }
    });
    expect(unboundRes.statusCode).toBe(403);

    const pendingRes = await app.inject({
      method: 'GET',
      url: '/api/admin/telegram/pending',
      headers: { authorization: `Bearer ${jwt}` }
    });
    expect(pendingRes.json().data.some((p: { telegramUserId: string }) => p.telegramUserId === '999111')).toBe(
      true
    );

    // 5. Approve user -> Mini App login issues JWT & cookie and grants access to /api/auth/me
    await app.inject({
      method: 'POST',
      url: '/api/admin/telegram/pending/999111/approve',
      headers: { authorization: `Bearer ${jwt}` },
      payload: { operatorName: 'Mini Teknisi', role: 'teknisi', allowOpname: false, allowWpl: true }
    });

    const miniLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/telegram-webapp',
      headers: { origin: 'https://warehouse-demo.trycloudflare.com' },
      payload: { initData: validInitData }
    });
    expect(miniLogin.statusCode).toBe(200);
    expect(miniLogin.json().data.user.username).toBe('tg_999111');
    expect(miniLogin.json().data.user.role).toBe('teknisi');
    const tgJwt = miniLogin.json().data.accessToken as string;

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${tgJwt}` }
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.user.displayName).toBe('Mini Teknisi');

    // 6. Deactivating binding immediately revokes access on subsequent requests
    await app.inject({
      method: 'PATCH',
      url: '/api/admin/telegram/bindings/999111',
      headers: { authorization: `Bearer ${jwt}` },
      payload: { active: false }
    });

    const revokedMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${tgJwt}` }
    });
    expect(revokedMe.statusCode).toBe(401);

    await app.close();
    db.close();
  });
});
