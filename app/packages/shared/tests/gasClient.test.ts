import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GAS_PHOTO_TIMEOUT_MS,
  DEFAULT_GAS_READ_TIMEOUT_MS,
  GasHttpClient
} from '../src/gas/client.js';
import { OpnameGasClient } from '../src/gas/opnameClient.js';
import { WplGasClient } from '../src/gas/wplClient.js';
import { verifyGasSignature } from '../src/gas/signer.js';

const SECRET = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
const EXEC_URL = 'https://script.google.com/macros/s/MOCK_DEPLOYMENT_ID/exec';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

describe('GasHttpClient, OpnameGasClient & WplGasClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses redirect:follow, JSON Content-Type, no Authorization header, and valid HMAC', async () => {
    const capturedCalls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      capturedCalls.push({ url: String(input), init });
      return jsonResponse({
        ok: true,
        data: { healthy: true },
        error: null,
        meta: {
          service: 'opname',
          action: 'opname.health',
          gasCode: null,
          executedAt: '2026-12-14T10:00:00+07:00'
        }
      });
    };

    const client = new OpnameGasClient({
      execUrl: EXEC_URL,
      secret: SECRET,
      fetchImpl: fetchMock,
      baseBackoffMs: 0
    });

    const res = await client.health();
    expect(res.ok).toBe(true);
    expect(capturedCalls).toHaveLength(1);

    const call = capturedCalls[0]!;
    expect(call.url).toBe(EXEC_URL);
    expect(call.init?.method).toBe('POST');
    expect(call.init?.redirect).toBe('follow');

    const headers = new Headers(call.init?.headers);
    expect(headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(headers.has('Authorization')).toBe(false);

    const parsedBody = JSON.parse(String(call.init?.body));
    expect(verifyGasSignature(parsedBody, SECRET)).toEqual({ ok: true });
  });

  it('dispatches Opname and WPL typed methods with expected actions and payloads', async () => {
    const actions: Array<{ action: string; payload: Record<string, unknown> }> = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      const req = JSON.parse(String(init?.body)) as {
        action: string;
        payload: Record<string, unknown>;
      };
      actions.push({ action: req.action, payload: req.payload });
      return jsonResponse({
        ok: true,
        data: {},
        error: null,
        meta: { service: 'opname', action: req.action, gasCode: null, executedAt: '2026-12-14T10:00:00+07:00' }
      });
    };

    const opname = new OpnameGasClient({ execUrl: EXEC_URL, secret: SECRET, fetchImpl: fetchMock });
    await opname.list();
    await opname.get('00042');
    await opname.search('MCB ABB', 10);
    await opname.logs(25);
    await opname.apply({ id: '00042', qty: '+5', by: 'Budi', txnId: 'WA_12345678' });
    await opname.add({
      lokasi: 'R-A1',
      spesification: 'MCB C6',
      qty: 10,
      by: 'Budi',
      txnId: 'WEB_01JF12345678'
    });
    await opname.setBad({ id: '00042', by: 'Budi', bad: true });
    await opname.rememberOperator('Budi');
    await opname.sort();
    await opname.refreshStatus();

    const wpl = new WplGasClient({ execUrl: EXEC_URL, secret: SECRET, fetchImpl: fetchMock });
    await wpl.health();
    await wpl.bootstrap();
    await wpl.listMaster({ gedung: 'G.GSG', sub: 'Elektrikal' });
    await wpl.getMasterConfig();
    await wpl.syncMaster('1abc234def567ghi890jkl', 'Master');
    await wpl.listOperators();
    await wpl.listJobs(true);
    await wpl.getJobDetail('WI-0001');
    await wpl.calcVolume(3, 4);
    await wpl.submitReport({
      txnId: 'WA_REPORT_001',
      user: 'Andi',
      lokasi: 'GSG-ELE-001',
      tanggalMulai: '2026-12-14 08:00',
      progres: 75,
      statusPerday: 'Open',
      jobStatus: 'InProgress',
      source: 'whatsapp'
    });
    await wpl.recentReports(20);
    await wpl.searchReports('Panel', 15);
    await wpl.getRekap();

    expect(actions.map((a) => a.action)).toEqual([
      'opname.list',
      'opname.get',
      'opname.search',
      'opname.logs',
      'opname.apply',
      'opname.add',
      'opname.setBad',
      'opname.rememberOperator',
      'opname.sort',
      'opname.refreshStatus',
      'wpl.health',
      'wpl.bootstrap',
      'wpl.master.list',
      'wpl.master.config',
      'wpl.master.sync',
      'wpl.operators.list',
      'wpl.jobs.list',
      'wpl.jobs.detail',
      'wpl.volume.calc',
      'wpl.report.submit',
      'wpl.report.recent',
      'wpl.report.search',
      'wpl.rekap'
    ]);
    expect(actions[2]?.payload).toEqual({ query: 'MCB ABB', limit: 10 });
    expect(actions[12]?.payload).toEqual({ gedung: 'G.GSG', sub: 'Elektrikal' });
    expect(actions[18]?.payload).toEqual({ done: 3, target: 4 });
  });

  it('retries read-only actions on transient HTTP 502 / network error with a NEW nonce & sig each attempt', async () => {
    const nonces: string[] = [];
    const sigs: string[] = [];
    const sleepCalls: number[] = [];
    let attempt = 0;

    const fetchMock: typeof fetch = async (_url, init) => {
      attempt++;
      const req = JSON.parse(String(init?.body)) as { auth: { nonce: string; sig: string } };
      nonces.push(req.auth.nonce);
      sigs.push(req.auth.sig);

      if (attempt === 1) {
        return new Response('<html>Bad Gateway</html>', { status: 502 });
      }
      if (attempt === 2) {
        throw new Error('ECONNRESET');
      }
      return jsonResponse({
        ok: true,
        data: { query: 'MCB', total: 1, count: 1, items: [] },
        error: null,
        meta: { service: 'opname', action: 'opname.search', gasCode: null, executedAt: '2026-12-14T10:00:00+07:00' }
      });
    };

    const client = new OpnameGasClient({
      execUrl: EXEC_URL,
      secret: SECRET,
      fetchImpl: fetchMock,
      maxRetries: 2,
      baseBackoffMs: 10,
      randomImpl: () => 0,
      sleepImpl: async (ms) => {
        sleepCalls.push(ms);
      }
    });

    const res = await client.search('MCB');
    expect(res.ok).toBe(true);
    expect(attempt).toBe(3);
    expect(new Set(nonces).size).toBe(3);
    expect(new Set(sigs).size).toBe(3);
    expect(sleepCalls).toEqual([10, 20]);
  });

  it('retries idempotent mutations with identical txnId and fresh nonce & sig', async () => {
    const seenBodies: Array<{ txnId: unknown; nonce: string; sig: string }> = [];
    let attempt = 0;

    const fetchMock: typeof fetch = async (_url, init) => {
      attempt++;
      const req = JSON.parse(String(init?.body)) as {
        auth: { nonce: string; sig: string };
        payload: { txnId: unknown };
      };
      seenBodies.push({
        txnId: req.payload.txnId,
        nonce: req.auth.nonce,
        sig: req.auth.sig
      });

      if (attempt === 1) {
        const abortErr = new Error('Timed out');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      return jsonResponse({
        ok: true,
        data: { idLaporan: 7, idPekerjaan: 'WI-0001' },
        error: null,
        meta: { service: 'wpl', action: 'wpl.report.submit', gasCode: null, executedAt: '2026-12-14T10:00:00+07:00' }
      });
    };

    const wpl = new WplGasClient({
      execUrl: EXEC_URL,
      secret: SECRET,
      fetchImpl: fetchMock,
      baseBackoffMs: 1,
      sleepImpl: async () => {}
    });

    const res = await wpl.submitReport({
      txnId: 'WEB_01JFRETRY999',
      user: 'Andi',
      lokasi: 'GSG-ELE-001',
      tanggalMulai: '2026-12-14 08:00',
      progres: 80,
      statusPerday: 'Open',
      jobStatus: 'InProgress',
      source: 'web'
    });

    expect(res.ok).toBe(true);
    expect(seenBodies).toHaveLength(2);
    expect(seenBodies[0]?.txnId).toBe('WEB_01JFRETRY999');
    expect(seenBodies[1]?.txnId).toBe('WEB_01JFRETRY999');
    expect(seenBodies[0]?.nonce).not.toBe(seenBodies[1]?.nonce);
    expect(seenBodies[0]?.sig).not.toBe(seenBodies[1]?.sig);
  });

  it('does NOT retry non-idempotent mutations or authoritative GAS business errors', async () => {
    let calls = 0;
    const client = new OpnameGasClient({
      execUrl: EXEC_URL,
      secret: SECRET,
      baseBackoffMs: 0,
      fetchImpl: async () => {
        calls++;
        throw new Error('Network error');
      }
    });

    const sortRes = await client.sort();
    expect(sortRes.ok).toBe(false);
    expect(sortRes.error?.code).toBe('OFFLINE');
    expect(calls).toBe(1);

    const badRes = await client.setBad({ id: '00042', by: 'Budi', bad: true });
    expect(badRes.ok).toBe(false);
    expect(calls).toBe(2);

    // Business errors from GAS (even on read-only or idempotent actions) must not retry
    for (const code of ['DUPLICATE_TXN', 'SIGNATURE_INVALID', 'ACTION_FORBIDDEN']) {
      let errCalls = 0;
      const bizClient = new GasHttpClient({
        service: 'opname',
        execUrl: EXEC_URL,
        secret: SECRET,
        maxRetries: 2,
        fetchImpl: async () => {
          errCalls++;
          return jsonResponse({
            ok: false,
            data: null,
            error: { code, message: 'Authoritative GAS rejection' },
            meta: { service: 'opname', action: 'opname.apply', gasCode: code, executedAt: '2026-12-14T10:00:00+07:00' }
          });
        }
      });

      const bizRes = await bizClient.call('opname.apply', { txnId: 'WA_DUP_123456' });
      expect(bizRes.ok).toBe(false);
      expect(bizRes.error?.code).toBe(code);
      expect(errCalls).toBe(1);
    }
  });

  it('uses 25s read timeout vs 60s photo timeout and returns TIMEOUT on exhausted aborts', async () => {
    const scheduledTimeouts: number[] = [];
    const origSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: (...args: unknown[]) => void, ms?: number) => {
      if (typeof ms === 'number' && ms >= 1000) {
        scheduledTimeouts.push(ms);
      }
      return origSetTimeout(fn, ms);
    }) as typeof setTimeout);

    const fetchOk: typeof fetch = async () =>
      jsonResponse({
        ok: true,
        data: {},
        error: null,
        meta: { service: 'opname', action: 'opname.apply', gasCode: null, executedAt: '2026-12-14T10:00:00+07:00' }
      });

    const opname = new OpnameGasClient({
      execUrl: EXEC_URL,
      secret: SECRET,
      fetchImpl: fetchOk
    });
    await opname.search('MCB');
    await opname.apply({
      id: '00042',
      qty: '+2',
      by: 'Budi',
      txnId: 'WA_PHOTO_1234',
      photo: 'data:image/jpeg;base64,/9j/4AAQ'
    });

    const wpl = new WplGasClient({
      execUrl: EXEC_URL,
      secret: SECRET,
      fetchImpl: fetchOk
    });
    await wpl.submitReport({
      txnId: 'WEB_PHOTO_1234',
      user: 'Andi',
      lokasi: 'GSG-ELE-001',
      tanggalMulai: '2026-12-14 08:00',
      progres: 50,
      statusPerday: 'Open',
      jobStatus: 'InProgress',
      fotoMulai: 'data:image/jpeg;base64,/9j/4AAQ',
      source: 'web'
    });

    expect(scheduledTimeouts).toEqual([
      DEFAULT_GAS_READ_TIMEOUT_MS,
      DEFAULT_GAS_PHOTO_TIMEOUT_MS,
      DEFAULT_GAS_PHOTO_TIMEOUT_MS
    ]);

    // Verify real AbortController firing produces error.code === 'TIMEOUT'
    let attempts = 0;
    const hangingFetch: typeof fetch = (_url, init) => {
      attempts++;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    };

    const timeoutClient = new OpnameGasClient({
      execUrl: EXEC_URL,
      secret: SECRET,
      defaultReadTimeoutMs: 10,
      maxRetries: 1,
      baseBackoffMs: 1,
      sleepImpl: async () => {},
      fetchImpl: hangingFetch
    });

    const timeoutRes = await timeoutClient.health();
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.error?.code).toBe('TIMEOUT');
    expect(attempts).toBe(2);
  });
});
