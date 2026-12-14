import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestHarness,
  gasOk,
  TEST_INTERNAL_BOT_SECRET,
  TestHarness
} from './helpers.js';

describe('Admin routes, WAHA proxy, LID resolution & Internal Bot bridge', () => {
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

  it('manages phone bindings, resolves @c.us and @lid, and links pending LIDs', async () => {
    // 1. Admin creates binding (with 08... normalized to 628...)
    const upsertRes = await h.app.inject({
      method: 'POST',
      url: '/api/admin/phone-bindings',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        phoneE164: '081234567890',
        operatorName: 'Ahmad Fauzi',
        role: 'teknisi',
        allowOpname: false,
        allowWpl: true,
        active: true
      }
    });
    expect(upsertRes.statusCode).toBe(200);
    expect(upsertRes.json().data.phoneE164).toBe('6281234567890');

    // 2. Internal bot resolves @c.us -> authorized binding
    const cusRes = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/identity/resolve',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: { rawFrom: '6281234567890@c.us', pushName: 'Ahmad' }
    });
    expect(cusRes.statusCode).toBe(200);
    expect(cusRes.json().data.authorized).toBe(true);
    expect(cusRes.json().data.binding.operatorName).toBe('Ahmad Fauzi');

    // 3. Internal bot sees unknown @lid -> recorded as pending
    const unknownLid = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/identity/resolve',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: { rawFrom: '11459258007709@lid', pushName: 'Fauzi HP' }
    });
    expect(unknownLid.statusCode).toBe(200);
    expect(unknownLid.json().data.authorized).toBe(false);
    expect(unknownLid.json().data.resolvedPhone).toBeNull();

    const pendingRes = await h.app.inject({
      method: 'GET',
      url: '/api/admin/lids/pending',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(pendingRes.json().data).toHaveLength(1);
    expect(pendingRes.json().data[0].lid).toBe('11459258007709@lid');

    // 4. Admin links pending LID -> next resolve succeeds
    const linkRes = await h.app.inject({
      method: 'POST',
      url: '/api/admin/lids/11459258007709%40lid/link',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { phoneE164: '6281234567890' }
    });
    expect(linkRes.statusCode).toBe(200);

    const resolvedLid = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/identity/resolve',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: { rawFrom: '11459258007709@lid' }
    });
    expect(resolvedLid.json().data.authorized).toBe(true);
    expect(resolvedLid.json().data.binding.operatorName).toBe('Ahmad Fauzi');

    // 5. Internal bot resolves @lid automatically via WAHA API when mapping exists in WAHA
    h.mockWaha.lidMap['99887766554433@lid'] = '6281234567890';
    const wahaLid = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/identity/resolve',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: { rawFrom: '99887766554433@lid' }
    });
    expect(wahaLid.json().data.authorized).toBe(true);
    expect(wahaLid.json().data.resolvedPhone).toBe('6281234567890');
  });

  it('persists wizard sessions and clears expired sessions', async () => {
    const putRes = await h.app.inject({
      method: 'PUT',
      url: '/internal/bot/sessions/11459258007709%40lid',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: {
        module: 'wpl',
        step: 'CHOOSE_POINT',
        state: { gedung: 'G.GSG' },
        ttlSeconds: 900
      }
    });
    expect(putRes.statusCode).toBe(200);

    const getRes = await h.app.inject({
      method: 'GET',
      url: '/internal/bot/sessions/11459258007709%40lid',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET }
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().data.session.step).toBe('CHOOSE_POINT');
    expect(getRes.json().data.session.state.gedung).toBe('G.GSG');

    const delRes = await h.app.inject({
      method: 'DELETE',
      url: '/internal/bot/sessions/11459258007709%40lid',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET }
    });
    expect(delRes.json().data.deleted).toBe(true);

    const afterDel = await h.app.inject({
      method: 'GET',
      url: '/internal/bot/sessions/11459258007709%40lid',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET }
    });
    expect(afterDel.json().data.session).toBeNull();
  });

  it('enforces internal bot GAS allowlist and blocks forbidden/admin actions', async () => {
    const forbiddenOpn = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/gas/opname/opnameSetup',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: {}
    });
    expect(forbiddenOpn.statusCode).toBe(403);
    expect(forbiddenOpn.json().error.code).toBe('ACTION_FORBIDDEN');

    const forbiddenWpl = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/gas/wpl/master.sync',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: { urlOrId: '1abc' }
    });
    expect(forbiddenWpl.statusCode).toBe(403);
    expect(forbiddenWpl.json().error.code).toBe('ACTION_FORBIDDEN');

    h.setWplHandler((action, payload) =>
      gasOk('wpl', action, {
        idLaporan: 12,
        idPekerjaan: 'WI-0005',
        sourceSent: payload.source
      })
    );
    const botWplSubmit = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/gas/wpl/report.submit',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: {
        txnId: 'WA_3EB0ABC123',
        user: 'Ahmad Fauzi',
        lokasi: 'GSG-ELE-001',
        tanggalMulai: '2026-12-14 08:00',
        progres: 60,
        statusPerday: 'Open',
        jobStatus: 'InProgress',
        source: 'web' // server forces 'whatsapp' on bot route
      }
    });
    expect(botWplSubmit.statusCode).toBe(200);
    expect(h.calls.wplCalls[0]?.payload.source).toBe('whatsapp');
  });

  it('proxies WAHA status, QR, pairing code, reset-session, and deep health for admin', async () => {
    const statusRes = await h.app.inject({
      method: 'GET',
      url: '/api/admin/bot/status',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().data.status).toBe('WORKING');

    const qrRes = await h.app.inject({
      method: 'GET',
      url: '/api/admin/bot/qr',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(qrRes.statusCode).toBe(200);
    expect(qrRes.json().data.dataUrl).toMatch(/^data:image\/png;base64,/);

    const pairRes = await h.app.inject({
      method: 'POST',
      url: '/api/admin/bot/pairing-code',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { phoneNumber: '628111000222' }
    });
    expect(pairRes.statusCode).toBe(200);
    expect(pairRes.json().data.code).toBe('1234-5678');

    const resetRes = await h.app.inject({
      method: 'POST',
      url: '/api/admin/bot/reset-session',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(resetRes.statusCode).toBe(200);
    expect(h.mockWaha.resetCount).toBe(1);

    h.setOpnameHandler((action) => gasOk('opname', action, { healthy: true }));
    h.setWplHandler((action) => gasOk('wpl', action, { healthy: true }));

    const deepRes = await h.app.inject({
      method: 'GET',
      url: '/api/admin/health/deep',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(deepRes.statusCode).toBe(200);
    expect(deepRes.json().data.sqlite.ok).toBe(true);
    expect(deepRes.json().data.opname.ok).toBe(true);
    expect(deepRes.json().data.wpl.ok).toBe(true);
    expect(deepRes.json().data.waha.ok).toBe(true);

    const auditRes = await h.app.inject({
      method: 'GET',
      url: '/api/admin/audit?limit=10',
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(auditRes.statusCode).toBe(200);
    expect(
      auditRes.json().data.some((ev: { action: string }) => ev.action === 'admin.bot.reset_session')
    ).toBe(true);
  });
});
