import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GasHttpClient, OpnameGasClient, WplGasClient } from '@app/shared';
import { buildApp } from '../src/app.js';
import { WahaClient } from '../src/modules/bot-bridge/wahaClient.js';
import { createTestEnv, createTestHarness, gasErr, gasOk, TestHarness } from './helpers.js';

describe('Auth, JWT rotation, RBAC & S1/S7/S9 security guards', () => {
  let h: TestHarness;

  beforeEach(async () => {
    h = await createTestHarness();
    await h.createTestUser({
      username: 'admin1',
      password: 'PasswordAdmin123!',
      displayName: 'Admin Satu',
      role: 'admin'
    });
    await h.createTestUser({
      username: 'gudang1',
      password: 'PasswordGudang123!',
      displayName: 'Petugas Gudang',
      role: 'gudang',
      allowOpname: true,
      allowWpl: false
    });
    await h.createTestUser({
      username: 'teknisi1',
      password: 'PasswordTeknisi123!',
      displayName: 'Teknisi Lapangan',
      role: 'teknisi',
      allowOpname: false,
      allowWpl: true
    });
    await h.createTestUser({
      username: 'viewer1',
      password: 'PasswordViewer123!',
      displayName: 'Viewer Saja',
      role: 'viewer'
    });
    await h.createTestUser({
      username: 'kiosk1',
      password: 'PasswordKiosk123!',
      displayName: 'Tablet Gudang A',
      role: 'gudang',
      allowOpname: true,
      allowWpl: false,
      isSharedKiosk: true
    });
  });

  afterEach(async () => {
    await h.close();
  });

  it('rejects unauthenticated access to /api/admin/bot/reset-session with 401 (S9) and invalid internal secret with 401', async () => {
    const adminReset = await h.app.inject({
      method: 'POST',
      url: '/api/admin/bot/reset-session'
    });
    expect(adminReset.statusCode).toBe(401);

    const badInternal = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/identity/resolve',
      headers: { 'x-internal-bot-secret': 'wrong-secret' },
      payload: { rawFrom: '6281234567890@c.us' }
    });
    expect(badInternal.statusCode).toBe(401);
  });

  it('logs in via HttpOnly cookies, exposes /me, rotates refresh tokens, and revokes on token reuse', async () => {
    const loginRes = await h.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin1', password: 'PasswordAdmin123!' }
    });
    expect(loginRes.statusCode).toBe(200);
    const loginBody = loginRes.json() as { ok: boolean; data: { user: { username: string }; accessToken: string } };
    expect(loginBody.ok).toBe(true);
    expect(loginBody.data.user.username).toBe('admin1');
    expect((loginBody.data.user as Record<string, unknown>).passwordHash).toBeUndefined();

    const accessCookie = loginRes.cookies.find((c) => c.name === 'access_token');
    const refreshCookie = loginRes.cookies.find((c) => c.name === 'refresh_token');
    expect(accessCookie?.httpOnly).toBe(true);
    expect(refreshCookie?.httpOnly).toBe(true);

    // Access /me using cookie
    const meRes = await h.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: { access_token: accessCookie!.value }
    });
    expect(meRes.statusCode).toBe(200);

    // Rotate refresh token once
    const refresh1 = await h.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: { refresh_token: refreshCookie!.value }
    });
    expect(refresh1.statusCode).toBe(200);
    const rotatedRefreshCookie = refresh1.cookies.find((c) => c.name === 'refresh_token');
    expect(rotatedRefreshCookie?.value).toBeTruthy();
    expect(rotatedRefreshCookie?.value).not.toBe(refreshCookie!.value);

    // Reusing the OLD refresh token must trigger session revocation & return 401
    const reuseAttempt = await h.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: { refresh_token: refreshCookie!.value }
    });
    expect(reuseAttempt.statusCode).toBe(401);

    // Even the rotated token is now revoked due to reuse detection
    const afterRevoke = await h.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: { refresh_token: rotatedRefreshCookie!.value }
    });
    expect(afterRevoke.statusCode).toBe(401);
  });

  it('never allows login bypass when GAS times out or is offline (S1)', async () => {
    h.setOpnameHandler(() => gasErr('opname', 'opname.health', 'TIMEOUT', 'GAS timeout'));
    h.setWplHandler(() => gasErr('wpl', 'wpl.health', 'TIMEOUT', 'GAS timeout'));

    const badLogin = await h.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'admin123' }
    });
    expect(badLogin.statusCode).toBe(401);
  });

  it('enforces full RBAC matrix across admin, gudang, teknisi, and viewer', async () => {
    const adminAuth = await h.loginAndGetToken('admin1', 'PasswordAdmin123!');
    const gudangAuth = await h.loginAndGetToken('gudang1', 'PasswordGudang123!');
    const teknisiAuth = await h.loginAndGetToken('teknisi1', 'PasswordTeknisi123!');
    const viewerAuth = await h.loginAndGetToken('viewer1', 'PasswordViewer123!');

    // Teknisi cannot access Opname write/create or Admin endpoints
    const tekMove = await h.app.inject({
      method: 'POST',
      url: '/api/opname/movements',
      headers: { authorization: `Bearer ${teknisiAuth.accessToken}` },
      payload: { id: '00042', qty: '+5', txnId: 'WEB_TEK_0001' }
    });
    expect(tekMove.statusCode).toBe(403);

    const tekCreate = await h.app.inject({
      method: 'POST',
      url: '/api/opname/items',
      headers: { authorization: `Bearer ${teknisiAuth.accessToken}` },
      payload: { lokasi: 'R-A1', spesification: 'MCB', qty: 1, txnId: 'WEB_TEK_0002' }
    });
    expect(tekCreate.statusCode).toBe(403);

    const tekAdmin = await h.app.inject({
      method: 'GET',
      url: '/api/admin/phone-bindings',
      headers: { authorization: `Bearer ${teknisiAuth.accessToken}` }
    });
    expect(tekAdmin.statusCode).toBe(403);

    // Viewer can read Opname/WPL, cannot write anything
    const viewRead = await h.app.inject({
      method: 'GET',
      url: '/api/opname/items',
      headers: { authorization: `Bearer ${viewerAuth.accessToken}` }
    });
    expect(viewRead.statusCode).toBe(200);

    const viewWriteWpl = await h.app.inject({
      method: 'POST',
      url: '/api/wpl/reports',
      headers: { authorization: `Bearer ${viewerAuth.accessToken}` },
      payload: {
        txnId: 'WEB_VIEW_001',
        lokasi: 'GSG-ELE-001',
        tanggalMulai: '2026-12-14 08:00',
        progres: 50,
        statusPerday: 'Open',
        jobStatus: 'InProgress'
      }
    });
    expect(viewWriteWpl.statusCode).toBe(403);

    // Gudang can write Opname, cannot sync WPL master or submit WPL without allow_wpl
    const gudangSync = await h.app.inject({
      method: 'POST',
      url: '/api/wpl/master/sync',
      headers: { authorization: `Bearer ${gudangAuth.accessToken}` },
      payload: { urlOrId: '1abc2345678901234567890' }
    });
    expect(gudangSync.statusCode).toBe(403);

    const gudangWpl = await h.app.inject({
      method: 'POST',
      url: '/api/wpl/reports',
      headers: { authorization: `Bearer ${gudangAuth.accessToken}` },
      payload: {
        txnId: 'WEB_GUD_0001',
        lokasi: 'GSG-ELE-001',
        tanggalMulai: '2026-12-14 08:00',
        progres: 50,
        statusPerday: 'Open',
        jobStatus: 'InProgress'
      }
    });
    expect(gudangWpl.statusCode).toBe(403);

    // Admin can sync WPL master
    h.setWplHandler((action) => gasOk('wpl', action, { total: 100 }));
    const adminSync = await h.app.inject({
      method: 'POST',
      url: '/api/wpl/master/sync',
      headers: { authorization: `Bearer ${adminAuth.accessToken}` },
      payload: { urlOrId: '1abc2345678901234567890' }
    });
    expect(adminSync.statusCode).toBe(200);
  });

  it('overrides spoofed operator names from JWT identity and tags shared kiosk actors', async () => {
    const gudangAuth = await h.loginAndGetToken('gudang1', 'PasswordGudang123!');
    const teknisiAuth = await h.loginAndGetToken('teknisi1', 'PasswordTeknisi123!');
    const kioskAuth = await h.loginAndGetToken('kiosk1', 'PasswordKiosk123!');

    h.setOpnameHandler((action, payload) => gasOk('opname', action, { txnId: payload.txnId }));
    h.setWplHandler((action, payload) => gasOk('wpl', action, { idLaporan: 1, idPekerjaan: 'WI-0001', ...payload }));

    // Normal user trying to spoof "by: Bos Besar" -> server forces JWT displayName
    await h.app.inject({
      method: 'POST',
      url: '/api/opname/movements',
      headers: { authorization: `Bearer ${gudangAuth.accessToken}` },
      payload: { id: '00042', qty: '+5', by: 'Bos Besar', txnId: 'WEB_SPOOF_001' }
    });
    expect(h.calls.opnameCalls[0]?.payload.by).toBe('Petugas Gudang');

    // Teknisi trying to spoof "user" or "source: whatsapp" on WPL -> forced to displayName + web
    await h.app.inject({
      method: 'POST',
      url: '/api/wpl/reports',
      headers: { authorization: `Bearer ${teknisiAuth.accessToken}` },
      payload: {
        txnId: 'WEB_SPOOF_002',
        user: 'Admin Palsu',
        source: 'whatsapp',
        lokasi: 'GSG-ELE-001',
        tanggalMulai: '2026-12-14 08:00',
        progres: 80,
        statusPerday: 'Open',
        jobStatus: 'InProgress'
      }
    });
    expect(h.calls.wplCalls[0]?.payload.user).toBe('Teknisi Lapangan');
    expect(h.calls.wplCalls[0]?.payload.source).toBe('web');

    // Shared kiosk account records both operator & kiosk name
    await h.app.inject({
      method: 'POST',
      url: '/api/opname/movements',
      headers: { authorization: `Bearer ${kioskAuth.accessToken}` },
      payload: { id: '00042', qty: '-1', by: 'Rudi', txnId: 'WEB_KIOSK_001' }
    });
    expect(h.calls.opnameCalls[1]?.payload.by).toBe('Rudi (Kiosk: Tablet Gudang A)');
  });

  it('blocks cross-site CSRF Origin/Sec-Fetch-Site mutations and rejects oversized photo payloads', async () => {
    const loginRes = await h.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin1', password: 'PasswordAdmin123!' }
    });
    const accessCookie = loginRes.cookies.find((c) => c.name === 'access_token')!.value;

    const badOrigin = await h.app.inject({
      method: 'POST',
      url: '/api/opname/movements',
      cookies: { access_token: accessCookie },
      headers: { origin: 'https://evil.example' },
      payload: { id: '00042', qty: '+1', txnId: 'CSRF_ORIGIN_001' }
    });
    expect(badOrigin.statusCode).toBe(403);

    const badFetchSite = await h.app.inject({
      method: 'POST',
      url: '/api/admin/bot/reset-session',
      cookies: { access_token: accessCookie },
      headers: { 'sec-fetch-site': 'cross-site' }
    });
    expect(badFetchSite.statusCode).toBe(403);

    const oversizedPhoto = await h.app.inject({
      method: 'POST',
      url: '/api/opname/movements',
      cookies: { access_token: accessCookie },
      headers: { origin: 'https://opname.test.local' },
      payload: {
        id: '00042',
        qty: '+1',
        txnId: 'PHOTO_CAP_001',
        photo: 'A'.repeat(1_500_005)
      }
    });
    expect(oversizedPhoto.statusCode).toBe(400);
  });

  it('sets Secure auth cookies for HTTPS and omits Secure for plain HTTP LAN in production mode', async () => {
    const prodEnv = createTestEnv({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://opname.test.local,http://192.168.13.188'
    });
    const dummyFetch: typeof fetch = async () =>
      new Response(JSON.stringify(gasOk('opname', 'opname.health', {})), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    const opnameClient = new OpnameGasClient(
      new GasHttpClient({
        service: 'opname',
        execUrl: prodEnv.OPNAME_GAS_EXEC_URL,
        secret: prodEnv.OPNAME_WEBHOOK_SECRET,
        maxRetries: 0,
        fetchImpl: dummyFetch
      })
    );
    const wplClient = new WplGasClient(
      new GasHttpClient({
        service: 'wpl',
        execUrl: prodEnv.WPL_GAS_EXEC_URL,
        secret: prodEnv.WPL_WEBHOOK_SECRET,
        maxRetries: 0,
        fetchImpl: dummyFetch
      })
    );
    const wahaClient: WahaClient = {
      getStatus: async () => ({ name: 'default', status: 'WORKING' }),
      getQr: async () => ({ contentType: 'image/png', dataUrl: '' }),
      requestPairingCode: async () => ({ code: '0000-0000' }),
      resetSession: async () => ({ restarted: true, status: 'SCAN_QR_CODE' }),
      resolveLid: async () => null
    };

    const prodApp = await buildApp({
      db: h.db,
      env: prodEnv,
      opnameClient,
      wplClient,
      wahaClient,
      logger: false
    });

    try {
      const httpsRes = await prodApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: {
          origin: 'https://opname.test.local',
          'x-forwarded-proto': 'https'
        },
        payload: { username: 'admin1', password: 'PasswordAdmin123!' }
      });
      expect(httpsRes.statusCode).toBe(200);
      const httpsAccess = httpsRes.cookies.find((c) => c.name === 'access_token');
      const httpsRefresh = httpsRes.cookies.find((c) => c.name === 'refresh_token');
      expect(httpsAccess?.secure).toBe(true);
      expect(httpsAccess?.httpOnly).toBe(true);
      expect(String(httpsAccess?.sameSite).toLowerCase()).toBe('lax');
      expect(httpsRefresh?.secure).toBe(true);

      const httpRes = await prodApp.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: {
          origin: 'http://192.168.13.188',
          'x-forwarded-proto': 'http'
        },
        payload: { username: 'admin1', password: 'PasswordAdmin123!' }
      });
      expect(httpRes.statusCode).toBe(200);
      const httpAccess = httpRes.cookies.find((c) => c.name === 'access_token');
      const httpRefresh = httpRes.cookies.find((c) => c.name === 'refresh_token');
      expect(httpAccess?.secure).toBeFalsy();
      expect(httpAccess?.httpOnly).toBe(true);
      expect(String(httpAccess?.sameSite).toLowerCase()).toBe('lax');
      expect(httpRefresh?.secure).toBeFalsy();
    } finally {
      await prodApp.close();
    }
  });
});
