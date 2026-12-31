import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildBotApp } from '../src/app.js';
import { CommandRouter } from '../src/router/commandRouter.js';
import { buildWaTxnId, InboundEnvelope } from '../src/transport/interface.js';
import { WahaTransport } from '../src/transport/waha/client.js';
import { parseWahaInboundEvent, verifyWahaHmac } from '../src/transport/waha/webhook.js';

const HOOK_SECRET = 'waha_hook_secret_0123456789abcdef0123456789abcdef';

function signRaw(raw: string, secret = HOOK_SECRET, alg: 'sha512' | 'sha256' = 'sha512'): string {
  return createHmac(alg, secret).update(Buffer.from(raw, 'utf8')).digest('hex');
}

describe('WAHA webhook HMAC, event filtering & WahaTransport', () => {
  it('verifies raw-byte HMAC signatures and rejects tampered payloads with 401', async () => {
    const handledEnvelopes: InboundEnvelope[] = [];
    const fakeRouter = {
      handleEnvelope: async (env: InboundEnvelope) => {
        handledEnvelopes.push(env);
        return { handled: true };
      }
    } as unknown as CommandRouter;

    const app = await buildBotApp({
      router: fakeRouter,
      hookHmacKey: HOOK_SECRET,
      allowGroups: false,
      logger: false
    });

    try {
      const rawJson = JSON.stringify({
        event: 'message',
        payload: {
          id: 'MSG_100',
          from: '6281234567890@c.us',
          fromMe: false,
          timestamp: 1796985600,
          body: '!menu',
          hasMedia: false
        }
      });

      // Missing signature -> 401
      const noSig = await app.inject({
        method: 'POST',
        url: '/webhook/waha',
        headers: { 'content-type': 'application/json' },
        payload: rawJson
      });
      expect(noSig.statusCode).toBe(401);

      // Tampered signature -> 401
      const badSig = await app.inject({
        method: 'POST',
        url: '/webhook/waha',
        headers: {
          'content-type': 'application/json',
          'x-webhook-hmac': '0'.repeat(128)
        },
        payload: rawJson
      });
      expect(badSig.statusCode).toBe(401);

      // Valid SHA-512 HMAC -> 200 and dispatches
      const goodSig = await app.inject({
        method: 'POST',
        url: '/webhook/waha',
        headers: {
          'content-type': 'application/json',
          'x-webhook-hmac': signRaw(rawJson)
        },
        payload: rawJson
      });
      expect(goodSig.statusCode).toBe(200);
      expect(handledEnvelopes).toHaveLength(1);
      expect(handledEnvelopes[0]?.rawFrom).toBe('6281234567890@c.us');

      // verifyWahaHmac unit edge cases
      expect(
        verifyWahaHmac(Buffer.from('{"a":1}'), `sha256=${signRaw('{"a":1}', HOOK_SECRET, 'sha256')}`, HOOK_SECRET, 'sha256')
      ).toBe(true);
      expect(verifyWahaHmac(Buffer.from('{"a":1}'), 'not-hex', HOOK_SECRET)).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('ignores fromMe, broadcasts, and @g.us groups unless allowGroups is true', () => {
    expect(
      parseWahaInboundEvent(
        { event: 'message', payload: { from: '62812@c.us', fromMe: true, body: 'hi' } },
        { allowGroups: false }
      )
    ).toEqual({ kind: 'ignored', reason: 'fromMe' });

    expect(
      parseWahaInboundEvent(
        { event: 'message', payload: { from: 'status@broadcast', fromMe: false, body: 'st' } },
        { allowGroups: false }
      )
    ).toEqual({ kind: 'ignored', reason: 'broadcast' });

    expect(
      parseWahaInboundEvent(
        { event: 'message', payload: { from: '1203630001@g.us', fromMe: false, body: '!menu' } },
        { allowGroups: false }
      )
    ).toEqual({ kind: 'ignored', reason: 'group_disabled' });

    const groupAllowed = parseWahaInboundEvent(
      { event: 'message', payload: { id: 'G1', from: '1203630001@g.us', fromMe: false, body: '!menu' } },
      { allowGroups: true }
    );
    expect(groupAllowed.kind).toBe('message');
  });

  it('rewrites localhost media URLs in WahaTransport and enforces 10MB download limit', async () => {
    const requestedUrls: Array<{ url: string; apiKey: string | null }> = [];
    const transport = new WahaTransport({
      baseUrl: 'http://waha:3000',
      apiKey: 'secret_key_123',
      session: 'default',
      maxMediaBytes: 100,
      fetchImpl: async (url, init) => {
        const headers = new Headers(init?.headers);
        requestedUrls.push({ url: String(url), apiKey: headers.get('X-Api-Key') });
        if (String(url).includes('too-big')) {
          return new Response(Buffer.alloc(150, 1), {
            status: 200,
            headers: { 'content-type': 'image/jpeg' }
          });
        }
        return new Response(Buffer.from('ok-bytes'), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' }
        });
      }
    });

    await transport.sendText('11459258007709@lid', 'Halo');
    expect(requestedUrls[0]).toEqual({
      url: 'http://waha:3000/api/sendText',
      apiKey: 'secret_key_123'
    });

    const media = await transport.downloadMedia({
      messageId: 'M1',
      rawFrom: '62812@c.us',
      fromLid: null,
      resolvedPhone: '62812',
      pushName: '',
      timestampSec: 1,
      text: '',
      hasMedia: true,
      mediaUrl: 'http://localhost:3000/api/files/sample.jpg',
      mediaMime: 'image/jpeg'
    });
    expect(media.buffer.toString('utf8')).toBe('ok-bytes');
    expect(requestedUrls[1]?.url).toBe('http://waha:3000/api/files/sample.jpg');

    await expect(
      transport.downloadMedia({
        messageId: 'M2',
        rawFrom: '62812@c.us',
        fromLid: null,
        resolvedPhone: '62812',
        pushName: '',
        timestampSec: 1,
        text: '',
        hasMedia: true,
        mediaUrl: 'http://127.0.0.1:3000/api/files/too-big.jpg'
      })
    ).rejects.toThrow(/batas/);

    // buildWaTxnId always produces TXN_ID_PATTERN-compliant strings
    expect(buildWaTxnId('3EB0ABC')).toBe('WA_3EB0ABC');
    expect(buildWaTxnId('false_6281234567890@c.us_3EB0XYZ987654321')).toMatch(/^WA_[0-9a-f]{32}$/);
  });
});
