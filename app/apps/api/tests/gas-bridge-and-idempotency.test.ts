import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestHarness, gasErr, gasOk, TestHarness } from './helpers.js';

describe('GAS bridge, idempotency cache & read-cache fallback', () => {
  let h: TestHarness;
  let gudangToken = '';
  let teknisiToken = '';

  beforeEach(async () => {
    h = await createTestHarness();
    await h.createTestUser({
      username: 'gudang1',
      password: 'PasswordGudang123!',
      displayName: 'Budi Gudang',
      role: 'gudang'
    });
    await h.createTestUser({
      username: 'teknisi1',
      password: 'PasswordTeknisi123!',
      displayName: 'Andi Teknisi',
      role: 'teknisi'
    });
    gudangToken = (await h.loginAndGetToken('gudang1', 'PasswordGudang123!')).accessToken;
    teknisiToken = (await h.loginAndGetToken('teknisi1', 'PasswordTeknisi123!')).accessToken;
  });

  afterEach(async () => {
    await h.close();
  });

  it('replays opname movement & WPL report idempotently from SQLite cache without re-calling GAS', async () => {
    h.setOpnameHandler((action, payload) =>
      gasOk('opname', action, {
        beforeQty: 10,
        afterQty: 15,
        delta: 5,
        txnId: payload.txnId
      })
    );

    const movePayload = {
      id: '00042',
      qty: '+5',
      txnId: 'WEB_01JF_OPNAME_IDEMP'
    };

    const firstMove = await h.app.inject({
      method: 'POST',
      url: '/api/opname/movements',
      headers: { authorization: `Bearer ${gudangToken}` },
      payload: movePayload
    });
    expect(firstMove.statusCode).toBe(200);
    expect(firstMove.json().meta.source).toBe('gas-live');
    expect(h.calls.opnameCalls).toHaveLength(1);

    const replayMove = await h.app.inject({
      method: 'POST',
      url: '/api/opname/movements',
      headers: { authorization: `Bearer ${gudangToken}` },
      payload: movePayload
    });
    expect(replayMove.statusCode).toBe(200);
    expect(replayMove.json().meta.source).toBe('api-cache');
    expect(replayMove.json().data.afterQty).toBe(15);
    expect(h.calls.opnameCalls).toHaveLength(1);

    // Same for WPL report submission
    h.setWplHandler((action) =>
      gasOk('wpl', action, {
        idLaporan: 88,
        idPekerjaan: 'WI-0012',
        progres: 75
      })
    );

    const wplPayload = {
      txnId: 'WEB_01JF_WPL_IDEMP',
      lokasi: 'GSG-ELE-001',
      tanggalMulai: '2026-12-14 08:00',
      progres: 75,
      statusPerday: 'Open',
      jobStatus: 'InProgress'
    };

    const firstWpl = await h.app.inject({
      method: 'POST',
      url: '/api/wpl/reports',
      headers: { authorization: `Bearer ${teknisiToken}` },
      payload: wplPayload
    });
    expect(firstWpl.statusCode).toBe(200);
    expect(h.calls.wplCalls).toHaveLength(1);

    const replayWpl = await h.app.inject({
      method: 'POST',
      url: '/api/wpl/reports',
      headers: { authorization: `Bearer ${teknisiToken}` },
      payload: wplPayload
    });
    expect(replayWpl.statusCode).toBe(200);
    expect(replayWpl.json().meta.source).toBe('api-cache');
    expect(replayWpl.json().data.idLaporan).toBe(88);
    expect(h.calls.wplCalls).toHaveLength(1);
  });

  it('maps uncached GAS DUPLICATE_TXN / DUPLICATE_SUBMIT to HTTP 409', async () => {
    h.setOpnameHandler((action) =>
      gasErr('opname', action, 'DUPLICATE_TXN', 'Transaksi sudah diproses GAS.')
    );
    const dupMove = await h.app.inject({
      method: 'POST',
      url: '/api/opname/movements',
      headers: { authorization: `Bearer ${gudangToken}` },
      payload: { id: '00042', qty: '+1', txnId: 'WA_DUP_UNSEEN_123' }
    });
    expect(dupMove.statusCode).toBe(409);
    expect(dupMove.json().error.gasCode).toBe('DUPLICATE_TXN');

    h.setWplHandler((action) =>
      gasErr('wpl', action, 'DUPLICATE_SUBMIT', 'Laporan sudah diproses GAS.')
    );
    const dupWpl = await h.app.inject({
      method: 'POST',
      url: '/api/wpl/reports',
      headers: { authorization: `Bearer ${teknisiToken}` },
      payload: {
        txnId: 'WA_DUP_WPL_1234',
        lokasi: 'GSG-ELE-001',
        tanggalMulai: '2026-12-14 08:00',
        progres: 50,
        statusPerday: 'Open',
        jobStatus: 'InProgress'
      }
    });
    expect(dupWpl.statusCode).toBe(409);
    expect(dupWpl.json().error.gasCode).toBe('DUPLICATE_SUBMIT');
  });

  it('falls back to read_cache on GAS timeout after warm read, and returns 504 when uncached', async () => {
    // Uncached timeout -> 504
    h.setOpnameHandler((action) => gasErr('opname', action, 'TIMEOUT', 'Timeout'));
    const coldTimeout = await h.app.inject({
      method: 'GET',
      url: '/api/opname/items',
      headers: { authorization: `Bearer ${gudangToken}` }
    });
    expect(coldTimeout.statusCode).toBe(504);

    // Warm read succeeds -> populates read_cache
    h.setOpnameHandler((action) =>
      gasOk('opname', action, { total: 1, items: [{ id: '00042', spesification: 'MCB C6' }], sortMode: 'SPEC' })
    );
    const warm = await h.app.inject({
      method: 'GET',
      url: '/api/opname/items',
      headers: { authorization: `Bearer ${gudangToken}` }
    });
    expect(warm.statusCode).toBe(200);
    expect(warm.json().meta.source).toBe('gas-live');

    // Subsequent timeout serves api-cache
    h.setOpnameHandler((action) => gasErr('opname', action, 'TIMEOUT', 'Timeout'));
    const fallback = await h.app.inject({
      method: 'GET',
      url: '/api/opname/items',
      headers: { authorization: `Bearer ${gudangToken}` }
    });
    expect(fallback.statusCode).toBe(200);
    expect(fallback.json().meta.source).toBe('api-cache');
    expect(fallback.json().data.total).toBe(1);
  });
});
