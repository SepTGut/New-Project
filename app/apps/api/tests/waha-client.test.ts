import { describe, expect, it } from 'vitest';
import { HttpWahaClient, WahaHttpError } from '../src/modules/bot-bridge/wahaClient.js';

describe('HttpWahaClient resilience & session auto-start', () => {
  it('returns STOPPED cleanly when GET /api/sessions/:session responds 404', async () => {
    const client = new HttpWahaClient({
      baseUrl: 'http://waha:3000',
      apiKey: 'test-key',
      session: 'default',
      qrRetryDelayMs: 0,
      fetchImpl: async () => new Response(JSON.stringify({ message: 'Not found' }), { status: 404 })
    });

    const status = await client.getStatus();
    expect(status).toEqual({ name: 'default', status: 'STOPPED' });
  });

  it('auto-creates/starts a STOPPED session after HTTP 422 and returns the PNG QR image', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    let sessionCreated = false;
    let qrPollCount = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ method, url });

      if (url.endsWith('/api/default/auth/qr?format=image')) {
        qrPollCount += 1;
        if (!sessionCreated || qrPollCount < 3) {
          return new Response(
            JSON.stringify({ error: 'Session status is not SCAN_QR_CODE' }),
            { status: 422, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(Uint8Array.from([137, 80, 78, 71]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' }
        });
      }

      if (url.endsWith('/api/sessions/default') && method === 'GET') {
        return new Response(
          JSON.stringify({ name: 'default', status: sessionCreated ? 'STARTING' : 'STOPPED' }),
          { status: sessionCreated ? 200 : 404, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/api/sessions/default/start') && method === 'POST') {
        return new Response(JSON.stringify({ message: 'Session not found' }), { status: 404 });
      }

      if (url.endsWith('/api/sessions') && method === 'POST') {
        sessionCreated = true;
        return new Response(JSON.stringify({ name: 'default', status: 'STARTING' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      return new Response('Unexpected route', { status: 500 });
    };

    const client = new HttpWahaClient({
      baseUrl: 'http://waha:3000',
      apiKey: 'test-key',
      session: 'default',
      qrRetryDelayMs: 0,
      fetchImpl: fakeFetch
    });

    const qr = await client.getQr();
    expect(qr.contentType).toBe('image/png');
    expect(qr.dataUrl).toBe('data:image/png;base64,iVBORw==');
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/api/sessions'))).toBe(true);
  });

  it('throws clear WahaHttpError(409) when session is already WORKING', async () => {
    const client = new HttpWahaClient({
      baseUrl: 'http://waha:3000',
      apiKey: 'test-key',
      session: 'default',
      qrRetryDelayMs: 0,
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/qr?format=image')) {
          return new Response(JSON.stringify({ error: 'Not SCAN_QR_CODE' }), { status: 422 });
        }
        return new Response(JSON.stringify({ name: 'default', status: 'WORKING' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    });

    await expect(client.getQr()).rejects.toMatchObject({
      name: 'WahaHttpError',
      statusCode: 409,
      message: expect.stringContaining('WORKING')
    });
  });
});
