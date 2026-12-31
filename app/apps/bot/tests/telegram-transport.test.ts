import { createHash } from 'node:crypto';
import { ApiEnvelope, BotChannel, OpnameItem, WplMasterPoint } from '@app/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  BotApiClient,
  ResolveIdentityOptions,
  ResolvedIdentityResult,
  TelegramRuntimeConfig,
  WizardSession
} from '../src/apiClient.js';
import { buildBotApp } from '../src/app.js';
import { CommandRouter } from '../src/router/commandRouter.js';
import {
  BotTransport,
  InlineButton,
  InboundEnvelope,
  SendTextOptions,
  buildBotTxnId
} from '../src/transport/interface.js';
import {
  TELEGRAM_BOT_COMMANDS,
  TelegramTransport,
  formatWhatsAppMarkdownToTelegramHtml,
  splitTelegramText
} from '../src/transport/telegram/client.js';
import { parseTelegramUpdate } from '../src/transport/telegram/parser.js';
import { TelegramPoller } from '../src/transport/telegram/poller.js';
import { TelegramRuntimeManager } from '../src/transport/telegram/runtimeManager.js';
import { verifyTelegramSecretToken } from '../src/transport/telegram/webhook.js';

function envOk<T>(data: T): ApiEnvelope<T> {
  return {
    ok: true,
    data,
    error: null,
    meta: { source: 'gas-live', requestId: 'tg-test', timestamp: '2026-12-21T10:00:00Z' }
  };
}

describe('Telegram formatting, parser, webhook security & transport', () => {
  it('escapes HTML and converts WhatsApp formatting without breaking underscores', () => {
    const raw =
      '*Menu Utama* WI_001 & MCB\n• `!cari <kata/id>` — 2 * 3 = 6\nID: `[00042]`';
    const html = formatWhatsAppMarkdownToTelegramHtml(raw);
    expect(html).toContain('<b>Menu Utama</b> WI_001 &amp; MCB');
    expect(html).toContain('<code>!cari &lt;kata/id&gt;</code>');
    expect(html).toContain('2 * 3 = 6');
    expect(html).not.toContain('<i>');
  });

  it('splits oversized Telegram messages cleanly along newline boundaries', () => {
    const line = 'Baris data panjang 1234567890';
    const text = Array.from({ length: 200 }, () => line).join('\n');
    const chunks = splitTelegramText(text, 500);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.length <= 500)).toBe(true);
    expect(chunks.join('\n')).toBe(text);
  });

  it('parses text, /cmd@Bot mentions, photos, image docs, and rejects groups/bots by default', () => {
    const cmdRes = parseTelegramUpdate(
      {
        update_id: 101,
        message: {
          message_id: 55,
          date: 1700000000,
          from: { id: 99887766, is_bot: false, first_name: 'Setyo', last_name: 'Guntur', username: 'setyo_g' },
          chat: { id: 99887766, type: 'private' },
          text: '/cari@OpnameWplBot MCB ABB'
        }
      },
      { allowGroups: false, botUsername: 'OpnameWplBot' }
    );
    expect(cmdRes.kind).toBe('message');
    if (cmdRes.kind === 'message') {
      expect(cmdRes.envelope.channel).toBe('telegram');
      expect(cmdRes.envelope.rawFrom).toBe('tg:99887766');
      expect(cmdRes.envelope.telegramUserId).toBe('99887766');
      expect(cmdRes.envelope.telegramUsername).toBe('setyo_g');
      expect(cmdRes.envelope.pushName).toBe('Setyo Guntur');
      expect(cmdRes.envelope.text).toBe('/cari MCB ABB');
      expect(cmdRes.envelope.messageId).toBe('101_55');
    }

    const otherBotCmd = parseTelegramUpdate(
      {
        update_id: 102,
        message: {
          message_id: 56,
          from: { id: 99887766, is_bot: false },
          chat: { id: -10012345, type: 'supergroup' },
          text: '/menu@OtherBot'
        }
      },
      { allowGroups: true, botUsername: 'OpnameWplBot' }
    );
    expect(otherBotCmd).toEqual({ kind: 'ignored', reason: 'command_for_other_bot' });

    const blockedGroup = parseTelegramUpdate(
      {
        update_id: 103,
        message: {
          message_id: 57,
          from: { id: 99887766, is_bot: false },
          chat: { id: -10012345, type: 'group' },
          text: '/menu'
        }
      },
      { allowGroups: false }
    );
    expect(blockedGroup).toEqual({ kind: 'ignored', reason: 'group_messages_disabled' });

    const photoMsg = parseTelegramUpdate(
      {
        update_id: 104,
        message: {
          message_id: 58,
          from: { id: 12345, is_bot: false, first_name: 'Operator' },
          chat: { id: 12345, type: 'private' },
          caption: 'YA',
          photo: [
            { file_id: 'small', file_size: 1024 },
            { file_id: 'large', file_size: 40960 }
          ]
        }
      },
      { allowGroups: false }
    );
    expect(photoMsg.kind).toBe('message');
    if (photoMsg.kind === 'message') {
      expect(photoMsg.envelope.hasMedia).toBe(true);
      expect(photoMsg.envelope.mediaFileId).toBe('large');
      expect(photoMsg.envelope.text).toBe('YA');
    }

    const docImage = parseTelegramUpdate(
      {
        update_id: 105,
        message: {
          message_id: 59,
          from: { id: 12345, is_bot: false },
          chat: { id: 12345, type: 'private' },
          document: { file_id: 'doc_img_1', mime_type: 'image/png', file_size: 2048 }
        }
      },
      { allowGroups: false }
    );
    expect(docImage.kind).toBe('message');
    if (docImage.kind === 'message') {
      expect(docImage.envelope.mediaFileId).toBe('doc_img_1');
      expect(docImage.envelope.mediaMime).toBe('image/png');
    }
  });

  it('sends HTML messages with plain fallback, uploads photos, downloads media, and redacts token on failure', async () => {
    const token = '777123456:AAH_secret_unit_test_token_abcdef123456';
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    let forceFirstHtmlParseError = true;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body });

      if (url.endsWith('/sendMessage')) {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { parse_mode?: string };
        if (forceFirstHtmlParseError && parsed.parse_mode === 'HTML') {
          forceFirstHtmlParseError = false;
          return new Response(
            JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: can't parse entities" }),
            { status: 400 }
          );
        }
        return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
      }
      if (url.endsWith('/sendPhoto')) {
        return new Response(JSON.stringify({ ok: true, result: { message_id: 2 } }), { status: 200 });
      }
      if (url.endsWith('/setMyCommands')) {
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      if (url.endsWith('/getFile')) {
        return new Response(
          JSON.stringify({ ok: true, result: { file_id: 'f1', file_size: 4, file_path: 'photos/f1.jpg' } }),
          { status: 200 }
        );
      }
      if (url.endsWith('/photos/f1.jpg')) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' }
        });
      }
      return new Response('not found', { status: 404 });
    };

    const transport = new TelegramTransport({ token, fetchImpl: fakeFetch });
    await transport.sendText('tg:998877', '*Halo* Dunia');
    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[0]!.body)).chat_id).toBe('998877');
    expect(JSON.parse(String(calls[1]!.body)).parse_mode).toBeUndefined();

    await transport.sendImage('tg:998877', Buffer.from([1, 2, 3]), 'image/png', '*Bukti*');
    expect(calls[2]!.url).toContain('/sendPhoto');

    await transport.registerCommands();
    expect(JSON.parse(String(calls[3]!.body)).commands).toHaveLength(TELEGRAM_BOT_COMMANDS.length);

    const downloaded = await transport.downloadMedia({
      channel: 'telegram',
      messageId: '1_1',
      rawFrom: 'tg:998877',
      fromLid: null,
      resolvedPhone: null,
      pushName: 'Test',
      timestampSec: 1700000000,
      text: '',
      hasMedia: true,
      mediaFileId: 'f1',
      mediaMime: 'image/jpeg'
    });
    expect(downloaded.mime).toBe('image/jpeg');
    expect(downloaded.buffer.length).toBe(4);

    // Ensure token is stripped if fetch throws containing token URL
    const leakingTransport = new TelegramTransport({
      token,
      fetchImpl: async () => {
        throw new Error(`network error at https://api.telegram.org/bot${token}/getMe`);
      }
    });
    await expect(leakingTransport.getMe()).rejects.not.toThrow(token);
  });

  it('verifies Telegram webhook secret tokens and polls updates with clean stop', async () => {
    const secret = 'tg_webhook_secret_token_0123456789abcdef';
    expect(verifyTelegramSecretToken(secret, secret)).toBe(true);
    expect(verifyTelegramSecretToken('wrong', secret)).toBe(false);
    expect(verifyTelegramSecretToken(undefined, secret)).toBe(false);

    expect(buildBotTxnId('telegram', '55_12')).toBe('TG_55_12');
    expect(buildBotTxnId('telegram', 'x'.repeat(100))).toMatch(/^TG_[0-9a-f]{32}$/);

    // Test Poller calling getUpdates & dispatching to CommandRouter
    const sent: Array<{ chatId: string; text: string }> = [];
    const mockApi: BotApiClient = {
      resolveIdentity: async (rawFrom) =>
        envOk({
          channel: 'telegram',
          rawFrom,
          resolvedPhone: null,
          telegramUserId: '555000',
          binding: {
            channel: 'telegram',
            phoneE164: '',
            telegramUserId: '555000',
            operatorName: 'Tester',
            role: 'admin',
            allowOpname: true,
            allowWpl: true,
            active: true
          },
          authorized: true
        }),
      getSession: async () => envOk({ session: null }),
      putSession: async (chatId, module, step, state) =>
        envOk({ session: { chatId, module, step, state, expiresAt: '', updatedAt: '' } }),
      deleteSession: async () => envOk({ deleted: false }),
      callOpname: async <T = unknown>() => envOk({} as T),
      callWpl: async <T = unknown>() => envOk({} as T),
      searchFaq: async () => envOk({ query: '', sop: [], procurement: [], totalProcurement: 0 })
    };

    let pollCount = 0;
    const pollFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/deleteWebhook') || url.endsWith('/setMyCommands')) {
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      if (url.endsWith('/getMe')) {
        return new Response(
          JSON.stringify({ ok: true, result: { id: 99, is_bot: true, username: 'OpnameBot' } }),
          { status: 200 }
        );
      }
      if (url.endsWith('/sendMessage')) {
        const b = JSON.parse(String(init?.body ?? '{}')) as {
          chat_id: string;
          text: string;
        };
        sent.push({ chatId: b.chat_id, text: b.text });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
      }
      if (url.endsWith('/getUpdates')) {
        pollCount++;
        if (pollCount === 1) {
          return new Response(
            JSON.stringify({
              ok: true,
              result: [
                {
                  update_id: 900,
                  message: {
                    message_id: 12,
                    date: 1700000000,
                    from: { id: 555000, is_bot: false, first_name: 'Tester' },
                    chat: { id: 555000, type: 'private' },
                    text: '/start'
                  }
                }
              ]
            }),
            { status: 200 }
          );
        }
        return await new Promise<Response>((_, reject) => {
          const signal = init?.signal;
          signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
          );
        });
      }
      return new Response('not found', { status: 404 });
    };

    const tgTransport = new TelegramTransport({
      token: '777123456:AAH_secret_unit_test_token_abcdef123456',
      fetchImpl: pollFetch
    });
    const router = new CommandRouter({
      apiClient: mockApi,
      transports: { telegram: tgTransport }
    });
    const poller = new TelegramPoller({
      transport: tgTransport,
      router,
      allowGroups: false,
      pollTimeoutSec: 5
    });

    await poller.start();
    await vi.waitFor(() => {
      expect(sent.length).toBeGreaterThanOrEqual(1);
    });
    await poller.stop();

    expect(sent[0]?.chatId).toBe('555000');
    expect(sent[0]?.text).toContain('/cari');
  });
});

describe('Simultaneous WhatsApp + Telegram routing & /webhook/telegram Fastify endpoint', () => {
  it('routes concurrent WhatsApp and Telegram users independently through one CommandRouter', async () => {
    const sessions = new Map<string, WizardSession>();
    const waSent: Array<{ chatId: string; text: string }> = [];
    const tgSent: Array<{ chatId: string; text: string }> = [];
    const recordedChannels: BotChannel[] = [];
    const recordedTxnIds: string[] = [];

    const waTransport: BotTransport = {
      sendText: async (chatId, text) => {
        waSent.push({ chatId, text });
      },
      sendImage: async () => {},
      downloadMedia: async () => ({ buffer: Buffer.alloc(0), mime: 'image/jpeg' }),
      resolvePhoneFromLid: async () => null
    };

    const tgTransport: BotTransport = {
      sendText: async (chatId, text) => {
        tgSent.push({ chatId, text });
      },
      sendImage: async () => {},
      downloadMedia: async () => ({ buffer: Buffer.alloc(0), mime: 'image/jpeg' }),
      resolvePhoneFromLid: async () => null
    };

    const sampleItem: OpnameItem = {
      rowIndex: 6,
      no: 1,
      id: '00042',
      key: '00042',
      lokasi: 'R-A2',
      kodeMaterial: 'MAT-042',
      spesification: 'MCB ABB S201 MT C6',
      status: 'good',
      statusLabel: 'Tersedia',
      qty: 10,
      uom: 'Pcs',
      description: '',
      latestUpdate: '2026-12-21 10:00:00',
      by: 'Admin',
      foto: ''
    };

    const samplePoint: WplMasterPoint = {
      id: 'GSG-ELE-001',
      gedung: 'G.GSG',
      sub: 'Elektrikal',
      titik: 'Lighting Lantai 1',
      label: 'G.GSG | Elektrikal | Lighting Lantai 1',
      target: null,
      satuan: '',
      aktif: true
    };

    const apiClient: BotApiClient = {
      resolveIdentity: async (rawFrom, _pushName, opts?: ResolveIdentityOptions) => {
        if (opts?.channel === 'telegram' || rawFrom.startsWith('tg:')) {
          return envOk<ResolvedIdentityResult>({
            channel: 'telegram',
            rawFrom,
            resolvedPhone: null,
            telegramUserId: '888001',
            binding: {
              channel: 'telegram',
              phoneE164: '',
              telegramUserId: '888001',
              telegramUsername: 'tele_user',
              operatorName: 'Rina Telegram',
              role: 'teknisi',
              allowOpname: true,
              allowWpl: true,
              active: true
            },
            authorized: true
          });
        }
        return envOk<ResolvedIdentityResult>({
          channel: 'whatsapp',
          rawFrom,
          resolvedPhone: '628111222333',
          binding: {
            channel: 'whatsapp',
            phoneE164: '628111222333',
            operatorName: 'Budi WhatsApp',
            role: 'gudang',
            allowOpname: true,
            allowWpl: false,
            active: true
          },
          authorized: true
        });
      },
      getSession: async (chatId) => envOk({ session: sessions.get(chatId) ?? null }),
      putSession: async (chatId, module, step, state) => {
        const s: WizardSession = { chatId, module, step, state, expiresAt: '', updatedAt: '' };
        sessions.set(chatId, s);
        return envOk({ session: s });
      },
      deleteSession: async (chatId) => envOk({ deleted: sessions.delete(chatId) }),
      callOpname: async <T = unknown>(action: string, payload?: Record<string, unknown>, channel: BotChannel = 'whatsapp') => {
        recordedChannels.push(channel);
        if (typeof payload?.txnId === 'string') {
          recordedTxnIds.push(payload.txnId);
        }
        if (action === 'health') return envOk({ healthy: true } as unknown as T);
        if (action === 'search') return envOk({ items: [sampleItem], total: 1 } as unknown as T);
        if (action === 'get') return envOk({ item: sampleItem } as unknown as T);
        if (action === 'apply') {
          return envOk({
            item: { ...sampleItem, qty: 15 },
            beforeQty: 10,
            afterQty: 15,
            delta: 5,
            clamped: false,
            changeLabel: 'Add +5',
            photoWarning: null,
            txnId: String(payload?.txnId ?? '')
          } as unknown as T);
        }
        return envOk({} as T);
      },
      callWpl: async <T = unknown>(action: string, _payload?: Record<string, unknown>, channel: BotChannel = 'whatsapp') => {
        recordedChannels.push(channel);
        if (action === 'health') return envOk({ healthy: true } as unknown as T);
        if (action === 'bootstrap') {
          return envOk({
            gedung: ['G.GSG'],
            subPekerjaan: ['Elektrikal']
          } as unknown as T);
        }
        if (action === 'master.list') return envOk([samplePoint] as unknown as T);
        return envOk({} as T);
      },
      searchFaq: async () => envOk({ query: 'mcb', sop: [], procurement: [], totalProcurement: 0 })
    };

    const router = new CommandRouter({
      apiClient,
      transports: {
        whatsapp: waTransport,
        telegram: tgTransport
      }
    });

    const tgWebhookSecret = 'tg_hook_secret_0123456789abcdef0123456789';
    const app = await buildBotApp({
      router,
      waEnabled: false,
      telegramEnabled: true,
      telegramMode: 'webhook',
      telegramWebhookSecret: tgWebhookSecret,
      telegramAllowGroups: false,
      telegramBotUsername: 'OpnameWplBot',
      logger: false
    });

    // 1. Live health reports channel configuration
    const healthRes = await app.inject({ method: 'GET', url: '/health/live' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json().channels).toEqual({
      whatsapp: false,
      telegram: true,
      telegramMode: 'webhook'
    });

    // 2. Disabled WAHA webhook cleanly returns 404
    const waDisabledRes = await app.inject({ method: 'POST', url: '/webhook/waha', payload: {} });
    expect(waDisabledRes.statusCode).toBe(404);

    // 3. Telegram webhook rejects bad secret token (401)
    const badTgRes = await app.inject({
      method: 'POST',
      url: '/webhook/telegram',
      headers: { 'x-telegram-bot-api-secret-token': 'invalid' },
      payload: { update_id: 1, message: { message_id: 1, from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/menu' } }
    });
    expect(badTgRes.statusCode).toBe(401);

    // 4. Simultaneous Telegram (/lapor via webhook) + WhatsApp (!opname) wizards stay isolated
    const tgHookRes = await app.inject({
      method: 'POST',
      url: '/webhook/telegram',
      headers: { 'x-telegram-bot-api-secret-token': tgWebhookSecret },
      payload: {
        update_id: 7001,
        message: {
          message_id: 10,
          date: 1700000000,
          from: { id: 888001, is_bot: false, first_name: 'Rina', username: 'tele_user' },
          chat: { id: 888001, type: 'private' },
          text: '/lapor'
        }
      }
    });
    expect(tgHookRes.statusCode).toBe(200);
    expect(sessions.get('tg:888001')?.module).toBe('wpl');

    await router.handleEnvelope({
      channel: 'whatsapp',
      messageId: 'wa_msg_001',
      rawFrom: '628111222333@c.us',
      fromLid: null,
      resolvedPhone: '628111222333',
      pushName: 'Budi',
      timestampSec: 1700000001,
      text: '!opname 00042 +5',
      hasMedia: false
    });
    expect(sessions.get('628111222333@c.us')?.module).toBe('stock');
    expect(sessions.get('tg:888001')?.module).toBe('wpl');

    // Confirm WA mutation -> gets WA_ prefix; check Telegram /opname -> gets TG_ prefix
    await router.handleEnvelope({
      channel: 'whatsapp',
      messageId: 'wa_msg_002',
      rawFrom: '628111222333@c.us',
      fromLid: null,
      resolvedPhone: '628111222333',
      pushName: 'Budi',
      timestampSec: 1700000002,
      text: 'YA',
      hasMedia: false
    });
    expect(recordedTxnIds).toContain('WA_wa_msg_002');
    expect(createHash('sha256').update('x').digest('hex')).toHaveLength(64);

    await router.handleEnvelope({
      channel: 'telegram',
      messageId: '7002_11',
      rawFrom: 'tg:888001',
      fromLid: null,
      resolvedPhone: null,
      telegramUserId: '888001',
      telegramUsername: 'tele_user',
      pushName: 'Rina',
      timestampSec: 1700000003,
      text: '/opname 00042 +5',
      hasMedia: false
    });
    await router.handleEnvelope({
      channel: 'telegram',
      messageId: '7003_12',
      rawFrom: 'tg:888001',
      fromLid: null,
      resolvedPhone: null,
      telegramUserId: '888001',
      telegramUsername: 'tele_user',
      pushName: 'Rina',
      timestampSec: 1700000004,
      text: 'YA',
      hasMedia: false
    });
    expect(recordedTxnIds).toContain('TG_7003_12');

    // Status on Telegram renders `/` & Telegram ID (not WhatsApp phone)
    await router.handleEnvelope({
      channel: 'telegram',
      messageId: '7004_13',
      rawFrom: 'tg:888001',
      fromLid: null,
      resolvedPhone: null,
      telegramUserId: '888001',
      telegramUsername: 'tele_user',
      pushName: 'Rina',
      timestampSec: 1700000005,
      text: '/status',
      hasMedia: false
    });

    expect(tgSent.some((m) => m.text.includes('Telegram : 888001 (@tele_user)'))).toBe(true);
    expect(waSent.some((m) => m.text.includes('Tersimpan ke OpName Sheet'))).toBe(true);
    expect(recordedChannels).toContain('telegram');
    expect(recordedChannels).toContain('whatsapp');

    await app.close();
  });

  it('parses callback_query updates, sends inline keyboards, acknowledges callbacks, and drives interactive button flows', async () => {
    const token = '777123456:AAH_secret_unit_test_token_abcdef123456';
    const apiRequests: Array<{ method: string; body: Record<string, unknown> }> = [];
    let capturedAllowedUpdates: unknown = null;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = url.split('/').pop() ?? '';
      const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      apiRequests.push({ method, body: parsedBody });
      if (method === 'getUpdates') {
        capturedAllowedUpdates = parsedBody.allowed_updates;
        return new Response(JSON.stringify({ ok: true, result: [] }), { status: 200 });
      }
      if (method === 'sendMessage') {
        return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), { status: 200 });
      }
      if (method === 'answerCallbackQuery') {
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    };

    const transport = new TelegramTransport({ token, fetchImpl: fakeFetch });
    await transport.getUpdates(0, 1);
    expect(capturedAllowedUpdates).toEqual(['message', 'callback_query']);

    await transport.sendText('tg:12345', '*Menu*', {
      buttons: [[{ text: '🔎 Cari', data: '/cari' }]]
    });
    const sendCall = apiRequests.find((r) => r.method === 'sendMessage');
    expect(sendCall?.body.reply_markup).toEqual({
      inline_keyboard: [[{ text: '🔎 Cari', callback_data: '/cari' }]]
    });

    await transport.answerCallback('cbq_123');
    const cbCall = apiRequests.find((r) => r.method === 'answerCallbackQuery');
    expect(cbCall?.body.callback_query_id).toBe('cbq_123');

    // parseTelegramUpdate handles callback_query in private DMs and blocks groups by default
    const parsedCb = parseTelegramUpdate(
      {
        update_id: 801,
        callback_query: {
          id: 'cq_77',
          from: { id: 99887766, is_bot: false, first_name: 'Setyo', username: 'setyo_g' },
          message: {
            message_id: 10,
            date: 1700000010,
            chat: { id: 99887766, type: 'private' }
          },
          data: '/opname'
        }
      },
      { allowGroups: false }
    );
    expect(parsedCb.kind).toBe('message');
    if (parsedCb.kind === 'message') {
      expect(parsedCb.envelope.text).toBe('/opname');
      expect(parsedCb.envelope.callbackQueryId).toBe('cq_77');
      expect(parsedCb.envelope.rawFrom).toBe('tg:99887766');
    }

    const groupCb = parseTelegramUpdate(
      {
        update_id: 802,
        callback_query: {
          id: 'cq_78',
          from: { id: 99887766, is_bot: false },
          message: { chat: { id: -100999, type: 'supergroup' } },
          data: '/menu'
        }
      },
      { allowGroups: false }
    );
    expect(groupCb).toEqual({ kind: 'ignored', reason: 'group_messages_disabled' });

    // Interactive end-to-end Opname button tap wizard via CommandRouter
    const sessions = new Map<string, WizardSession>();
    const sentReplies: Array<{ text: string; buttons?: InlineButton[][] | undefined }> = [];
    const answeredCallbacks: string[] = [];
    const sampleItem: OpnameItem = {
      rowIndex: 6,
      no: 1,
      id: '00042',
      key: '00042',
      lokasi: 'R-A2',
      kodeMaterial: 'MAT-042',
      spesification: 'MCB ABB S201 MT C6',
      status: 'good',
      statusLabel: 'Tersedia',
      qty: 10,
      uom: 'Pcs',
      description: '',
      latestUpdate: '2026-12-21 10:00:00',
      by: 'Setyo',
      foto: ''
    };

    const spyTransport: BotTransport = {
      sendText: async (_chatId: string, text: string, opts?: SendTextOptions) => {
        sentReplies.push({ text, buttons: opts?.buttons });
      },
      sendImage: async () => {},
      downloadMedia: async () => ({ buffer: Buffer.alloc(0), mime: 'image/jpeg' }),
      resolvePhoneFromLid: async () => null,
      answerCallback: async (id: string) => {
        answeredCallbacks.push(id);
      }
    };

    const mockApi: BotApiClient = {
      resolveIdentity: async (rawFrom) =>
        envOk({
          channel: 'telegram',
          rawFrom,
          resolvedPhone: null,
          telegramUserId: '99887766',
          binding: {
            channel: 'telegram',
            phoneE164: '',
            telegramUserId: '99887766',
            operatorName: 'Setyo',
            role: 'admin',
            allowOpname: true,
            allowWpl: true,
            active: true
          },
          authorized: true
        }),
      getSession: async (chatId) => envOk({ session: sessions.get(chatId) ?? null }),
      putSession: async (chatId, module, step, state) => {
        const s: WizardSession = { chatId, module, step, state, expiresAt: '', updatedAt: '' };
        sessions.set(chatId, s);
        return envOk({ session: s });
      },
      deleteSession: async (chatId) => envOk({ deleted: sessions.delete(chatId) }),
      callOpname: async <T = unknown>(action: string, payload?: Record<string, unknown>) => {
        if (action === 'search') return envOk({ items: [sampleItem], total: 1 } as unknown as T);
        if (action === 'apply') {
          return envOk({
            item: { ...sampleItem, qty: 15 },
            beforeQty: 10,
            afterQty: 15,
            delta: 5,
            clamped: false,
            changeLabel: 'Add +5',
            photoWarning: null,
            txnId: String(payload?.txnId ?? '')
          } as unknown as T);
        }
        return envOk({} as T);
      },
      callWpl: async <T = unknown>() => envOk({} as T),
      searchFaq: async () => envOk({ query: '', sop: [], procurement: [], totalProcurement: 0 })
    };

    const router = new CommandRouter({
      apiClient: mockApi,
      transports: { telegram: spyTransport }
    });

    const sendStep = async (msgId: string, text: string, cbId?: string) =>
      router.handleEnvelope({
        channel: 'telegram',
        messageId: msgId,
        rawFrom: 'tg:99887766',
        fromLid: null,
        resolvedPhone: null,
        telegramUserId: '99887766',
        callbackQueryId: cbId,
        pushName: 'Setyo',
        timestampSec: 1700000100,
        text,
        hasMedia: false
      });

    // 1. /start shows Main Menu inline buttons
    await sendStep('m1', '/start');
    expect(sentReplies[0]?.buttons?.flat().map((b) => b.data)).toContain('/opname');
    expect(sentReplies[0]?.buttons?.flat().map((b) => b.data)).toContain('/lapor');

    // 2. Tap Opname button -> asks query with Cancel button
    await sendStep('m2', '/opname', 'cb_1');
    expect(sentReplies[1]?.buttons?.flat().map((b) => b.data)).toContain('/batal');

    // 3. Send search text -> lists item button '1'
    await sendStep('m3', 'MCB');
    expect(sentReplies[2]?.buttons?.flat().map((b) => b.data)).toContain('1');

    // 4. Tap item '1' -> shows +1/+5/+10/-1/-5/-10/rusak buttons
    await sendStep('m4', '1', 'cb_2');
    expect(sentReplies[3]?.buttons?.flat().map((b) => b.data)).toContain('+5');

    // 5. Tap '+5' -> shows Confirm button ('YA')
    await sendStep('m5', '+5', 'cb_3');
    expect(sentReplies[4]?.buttons?.flat().map((b) => b.data)).toContain('YA');

    // 6. Tap 'YA' -> commits & shows Done keyboard
    await sendStep('cb_801_cq4', 'YA', 'cb_4');
    expect(sentReplies[5]?.text).toContain('Tersimpan ke OpName Sheet');
    expect(sentReplies[5]?.text).toContain('TG_cb_801_cq4');
    expect(sentReplies[5]?.buttons?.flat().map((b) => b.data)).toContain('/menu');
    expect(answeredCallbacks).toEqual(['cb_1', 'cb_2', 'cb_3', 'cb_4']);
  });

  it('hot-swaps Telegram bot tokens via /internal/telegram/reload and enforces X-Internal-Bot-Secret', async () => {
    const tokenAlpha = '111111111:AAH_alpha_token_0123456789abcdef012345';
    const tokenBeta = '222222222:AAH_beta_token_0123456789abcdef0123456';
    const internalSecret = '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';

    let currentConfig: TelegramRuntimeConfig = {
      enabled: true,
      botToken: tokenAlpha,
      mode: 'polling',
      webhookUrl: '',
      webhookSecret: '',
      allowGroups: false,
      source: 'admin_db'
    };

    const getMeCalls: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/deleteWebhook') || url.endsWith('/setMyCommands')) {
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      if (url.endsWith('/getMe')) {
        const isBeta = url.includes(tokenBeta);
        getMeCalls.push(isBeta ? 'beta' : 'alpha');
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              id: isBeta ? 222 : 111,
              is_bot: true,
              username: isBeta ? 'BotBeta' : 'BotAlpha'
            }
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/getUpdates')) {
        return await new Promise<Response>((_, reject) => {
          const signal = init?.signal;
          if (signal?.aborted) {
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
            return;
          }
          signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
          );
        });
      }
      return new Response('not found', { status: 404 });
    };

    const mockApi: BotApiClient = {
      resolveIdentity: async () =>
        envOk({ channel: 'telegram', rawFrom: 'tg:1', resolvedPhone: null, binding: null, authorized: false }),
      getSession: async () => envOk({ session: null }),
      putSession: async (chatId, module, step, state) =>
        envOk({ session: { chatId, module, step, state, expiresAt: '', updatedAt: '' } }),
      deleteSession: async () => envOk({ deleted: false }),
      callOpname: async <T = unknown>() => envOk({} as T),
      callWpl: async <T = unknown>() => envOk({} as T),
      searchFaq: async () => envOk({ query: '', sop: [], procurement: [], totalProcurement: 0 }),
      getTelegramRuntimeConfig: async () => envOk(currentConfig)
    };

    const router = new CommandRouter({
      apiClient: mockApi,
      allowNoInitialTransport: true
    });

    const manager = new TelegramRuntimeManager({
      apiClient: mockApi,
      router,
      fetchImpl: mockFetch
    });

    const app = await buildBotApp({
      router,
      waEnabled: false,
      internalSecret,
      getTelegramState: () => manager.getState(),
      onTelegramReload: () => manager.syncFromApi({ retries: 0 }),
      logger: false
    });

    // 1. Rejects missing / invalid secret with 401
    const unauth = await app.inject({ method: 'POST', url: '/internal/telegram/reload' });
    expect(unauth.statusCode).toBe(401);

    const wrongSecret = await app.inject({
      method: 'POST',
      url: '/internal/telegram/reload',
      headers: { 'x-internal-bot-secret': 'wrong-secret' }
    });
    expect(wrongSecret.statusCode).toBe(401);

    // 2. Loads Token Alpha
    const reload1 = await app.inject({
      method: 'POST',
      url: '/internal/telegram/reload',
      headers: { 'x-internal-bot-secret': internalSecret }
    });
    expect(reload1.statusCode).toBe(200);
    expect(reload1.json()).toEqual({
      ok: true,
      enabled: true,
      mode: 'polling',
      botUsername: 'BotAlpha'
    });

    const live1 = await app.inject({ method: 'GET', url: '/health/live' });
    expect(live1.json().channels.telegram).toBe(true);

    // 3. Hot-swaps to Token Beta
    currentConfig = { ...currentConfig, botToken: tokenBeta, allowGroups: true };
    const reload2 = await app.inject({
      method: 'POST',
      url: '/internal/telegram/reload',
      headers: { 'x-internal-bot-secret': internalSecret }
    });
    expect(reload2.statusCode).toBe(200);
    expect(reload2.json()).toEqual({
      ok: true,
      enabled: true,
      mode: 'polling',
      botUsername: 'BotBeta'
    });
    expect(getMeCalls).toEqual(['alpha', 'beta']);

    // 4. Disables Telegram live
    currentConfig = { ...currentConfig, enabled: false };
    const reload3 = await app.inject({
      method: 'POST',
      url: '/internal/telegram/reload',
      headers: { 'x-internal-bot-secret': internalSecret }
    });
    expect(reload3.statusCode).toBe(200);
    expect(reload3.json()).toEqual({
      ok: true,
      enabled: false,
      mode: null,
      botUsername: null
    });

    const live3 = await app.inject({ method: 'GET', url: '/health/live' });
    expect(live3.json().channels.telegram).toBe(false);

    await manager.stop();
    await app.close();
  });

  it('renders role-aware sub-menus (Opname/WPL/FAQ) and full Admin Control Center with RBAC enforcement', async () => {
    const sentReplies: Array<{ to: string; text: string; buttons?: InlineButton[][] }> = [];
    const sessions = new Map<string, WizardSession>();
    let currentRole: 'admin' | 'teknisi' = 'teknisi';
    let pendingList = [
      {
        telegramUserId: '777888',
        chatId: 'tg:777888',
        username: 'teknisi_baru',
        displayName: 'Teknisi Baru',
        seenAt: '2026-12-23T06:00:00Z',
        updatedAt: '2026-12-23T06:00:00Z'
      }
    ];

    const spyTransport: BotTransport = {
      sendText: async (to, text, opts?: SendTextOptions) => {
        sentReplies.push({ to, text, ...(opts?.buttons ? { buttons: opts.buttons } : {}) });
      },
      sendImage: async () => {},
      downloadMedia: async () => ({ buffer: Buffer.from(''), mime: 'image/jpeg' }),
      resolvePhoneFromLid: async () => null,
      answerCallback: async () => {}
    };

    const mockApi: BotApiClient = {
      resolveIdentity: async (rawFrom) =>
        envOk({
          channel: 'telegram',
          rawFrom,
          resolvedPhone: null,
          telegramUserId: '100001',
          binding: {
            channel: 'telegram',
            phoneE164: '',
            telegramUserId: '100001',
            telegramUsername: 'tester',
            operatorName: currentRole === 'admin' ? 'Boss Admin' : 'Teknisi Biasa',
            role: currentRole,
            allowOpname: true,
            allowWpl: true,
            active: true
          },
          authorized: true
        }),
      getSession: async (chatId) => envOk({ session: sessions.get(chatId) ?? null }),
      putSession: async (chatId, module, step, state) => {
        const s: WizardSession = { chatId, module, step, state, expiresAt: '', updatedAt: '' };
        sessions.set(chatId, s);
        return envOk({ session: s });
      },
      deleteSession: async (chatId) => envOk({ deleted: sessions.delete(chatId) }),
      callOpname: async <T = unknown>(action: string) => {
        if (action === 'list') {
          return envOk({
            total: 2,
            sortMode: 'id',
            items: [
              {
                rowIndex: 2,
                no: 1,
                id: '00042',
                key: '00042',
                lokasi: 'R-A1',
                kodeMaterial: 'MAT-042',
                spesification: 'MCB ABB 6A',
                status: 'low',
                statusLabel: 'Menipis',
                qty: 2,
                uom: 'Pcs',
                description: '',
                latestUpdate: '2026-12-23',
                by: 'Admin',
                foto: ''
              },
              {
                rowIndex: 3,
                no: 2,
                id: '00043',
                key: '00043',
                lokasi: 'R-A2',
                kodeMaterial: 'MAT-043',
                spesification: 'Kabel NYY 4x10',
                status: 'good',
                statusLabel: 'Aman',
                qty: 50,
                uom: 'Meter',
                description: '',
                latestUpdate: '2026-12-23',
                by: 'Admin',
                foto: ''
              }
            ]
          } as unknown as T);
        }
        return envOk({} as T);
      },
      callWpl: async <T = unknown>(action: string) => {
        if (action === 'report.recent') {
          return envOk([
            {
              no: 1,
              idLaporan: 11,
              tanggal: '2026-12-23',
              user: 'Andi',
              astatus: '✅',
              lokasi: 'GSG-001',
              bangunan: 'G.GSG',
              job: 'Elektrikal',
              pekerjaan: 'Panel SDP',
              tanggalMulai: '08:00',
              tanggalSelesai: '10:00',
              progres: 80,
              statusPerday: 'Closed',
              keterangan: '',
              jobStatus: 'InProgress',
              fotoMulai: '',
              fotoSelesai: ''
            }
          ] as unknown as T);
        }
        return envOk({} as T);
      },
      searchFaq: async () =>
        envOk({
          query: '',
          sop: [],
          procurement: [
            {
              id: 1,
              kodeMaterial: 'MAT-999',
              bangunan: 'G.GSG',
              description: 'Lampu LED 50W',
              specTech: '50W IP65',
              qtyBom: 20,
              unit: 'Pcs',
              rev: 'A',
              qtyPr: 20,
              nomorPr: 'PR-100',
              tanggalPr: '2026-12-01',
              targetEta: '2026-12-30',
              nomorPo: 'PO-200',
              statusPo: 'OPEN PO',
              etaPo: '2026-12-30',
              statusKedatangan: 'ON DELIVERY',
              tanggalKedatangan: '',
              qtyKedatangan: null,
              deviasi: 0,
              importedAt: '2026-12-20T00:00:00Z'
            }
          ],
          totalProcurement: 1
        }),
      adminListPendingTelegram: async () => envOk(pendingList),
      adminApprovePendingTelegram: async (_actor, tgId, input) => {
        pendingList = pendingList.filter((p) => p.telegramUserId !== tgId);
        return envOk({
          telegramUserId: tgId,
          username: 'teknisi_baru',
          displayName: 'Teknisi Baru',
          operatorName: 'Teknisi Baru',
          role: input.role,
          allowOpname: input.allowOpname,
          allowWpl: input.allowWpl,
          active: true,
          boundBy: 'Boss Admin',
          createdAt: '2026-12-23T06:05:00Z',
          updatedAt: '2026-12-23T06:05:00Z'
        });
      },
      adminListAudit: async () =>
        envOk([
          {
            id: 99,
            actor: 'Boss Admin',
            channel: 'telegram',
            action: 'bot.admin.telegram_pending.approve',
            target: '777888',
            ok: true,
            detail: null,
            createdAt: '2026-12-23T06:05:00Z'
          }
        ])
    };

    const router = new CommandRouter({
      apiClient: mockApi,
      transports: { telegram: spyTransport }
    });

    const tap = async (id: string, text: string, cbId?: string) =>
      router.handleEnvelope({
        channel: 'telegram',
        messageId: id,
        rawFrom: 'tg:100001',
        fromLid: null,
        resolvedPhone: null,
        telegramUserId: '100001',
        ...(cbId ? { callbackQueryId: cbId } : {}),
        pushName: 'Tester',
        timestampSec: 1700000200,
        text,
        hasMedia: false
      });

    // 1. Non-admin does not see admin buttons on /start and is blocked on /admin
    await tap('u1', '/start');
    const techMenuBtns = sentReplies[0]?.buttons?.flat().map((b) => b.data) ?? [];
    expect(techMenuBtns).toContain('menu:stock');
    expect(techMenuBtns).toContain('menu:wpl');
    expect(techMenuBtns).toContain('menu:faq');
    expect(techMenuBtns).not.toContain('menu:admin');

    await tap('u2', '/admin');
    expect(sentReplies[1]?.text).toContain('khusus untuk pengguna dengan role *admin*');

    // 2. Promote to admin -> /start exposes Panel Admin & Pending Approval
    currentRole = 'admin';
    await tap('a1', '/start');
    const adminMenuBtns = sentReplies[2]?.buttons?.flat().map((b) => b.data) ?? [];
    expect(adminMenuBtns).toContain('menu:admin');
    expect(adminMenuBtns).toContain('admin:pending');

    // 3. Open Stock sub-menu & Low Stock list
    await tap('a2', 'menu:stock', 'cb_s1');
    expect(sentReplies[3]?.buttons?.flat().map((b) => b.data)).toContain('stock:low');

    await tap('a3', 'stock:low', 'cb_s2');
    expect(sentReplies[4]?.text).toContain('MCB ABB 6A');
    expect(sentReplies[4]?.buttons?.flat().map((b) => b.data)).toContain('/opname 00042');

    // 4. Open WPL sub-menu & Recent Reports, plus FAQ Procurement
    await tap('a4', 'menu:wpl', 'cb_w1');
    expect(sentReplies[5]?.buttons?.flat().map((b) => b.data)).toContain('wpl:recent');

    await tap('a5', 'wpl:recent', 'cb_w2');
    expect(sentReplies[6]?.text).toContain('Panel SDP');

    await tap('a6', 'faq:proc', 'cb_f1');
    expect(sentReplies[7]?.text).toContain('Lampu LED 50W');

    // 5. Open Admin Control Center -> Pending Approval -> 1-tap Approve -> Audit Log
    await tap('a7', 'menu:admin', 'cb_a1');
    expect(sentReplies[8]?.buttons?.flat().map((b) => b.data)).toContain('admin:tg_users');

    await tap('a8', 'admin:pending', 'cb_a2');
    expect(sentReplies[9]?.text).toContain('777888');
    expect(sentReplies[9]?.buttons?.flat().map((b) => b.data)).toContain(
      'adm:apr:777888:teknisi'
    );

    await tap('a9', 'adm:apr:777888:teknisi', 'cb_a3');
    expect(sentReplies[10]?.text).toContain('Disetujui');
    expect(sentReplies[10]?.text).toContain('Kosong');

    await tap('a10', 'admin:audit', 'cb_a4');
    expect(sentReplies[11]?.text).toContain('bot.admin.telegram_pending.approve');
  });

  it('serializes Mini App web_app buttons, configures Chat Menu Button, and adds deep links across menus', async () => {
    const apiCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const transport = new TelegramTransport({
      token: '777123456:AAH_mini_app_unit_test_token_abcdef123456',
      fetchImpl: async (input, init) => {
        const method = String(input).split('/').pop() ?? '';
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        apiCalls.push({ method, body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), { status: 200 });
      }
    });

    // 1. TelegramTransport serializes web_app buttons and Chat Menu Button
    await transport.setChatMenuButton('https://mini.example.com');
    await transport.setChatMenuButton(null);
    await transport.sendText('tg:100001', 'Buka app:', {
      buttons: [
        [
          { text: '📱 Mini App', webAppUrl: 'https://mini.example.com/opname' },
          { text: '🏠 Menu', data: '/menu' }
        ]
      ]
    });

    expect(apiCalls[0]?.method).toBe('setChatMenuButton');
    expect(apiCalls[0]?.body.menu_button).toEqual({
      type: 'web_app',
      text: 'Buka App',
      web_app: { url: 'https://mini.example.com' }
    });
    expect(apiCalls[1]?.body.menu_button).toEqual({ type: 'commands' });

    const markup = apiCalls[2]?.body.reply_markup as {
      inline_keyboard: Array<Array<Record<string, unknown>>>;
    };
    expect(markup.inline_keyboard[0]?.[0]).toEqual({
      text: '📱 Mini App',
      web_app: { url: 'https://mini.example.com/opname' }
    });
    expect(markup.inline_keyboard[0]?.[1]).toEqual({
      text: '🏠 Menu',
      callback_data: '/menu'
    });

    // 2. CommandRouter exposes Mini App buttons for Telegram but omits them for WhatsApp
    const tgReplies: Array<{ text: string; buttons?: InlineButton[][] }> = [];
    const waReplies: Array<{ text: string; buttons?: InlineButton[][] }> = [];

    const mockApi: BotApiClient = {
      resolveIdentity: async (rawFrom) =>
        envOk({
          channel: rawFrom.startsWith('tg:') ? 'telegram' : 'whatsapp',
          rawFrom,
          resolvedPhone: rawFrom.startsWith('tg:') ? null : '628111222333',
          telegramUserId: rawFrom.startsWith('tg:') ? '100001' : null,
          binding: {
            channel: rawFrom.startsWith('tg:') ? 'telegram' : 'whatsapp',
            phoneE164: rawFrom.startsWith('tg:') ? '' : '628111222333',
            telegramUserId: rawFrom.startsWith('tg:') ? '100001' : undefined,
            operatorName: 'Admin Mini',
            role: 'admin',
            allowOpname: true,
            allowWpl: true,
            active: true
          },
          authorized: true
        }),
      getSession: async () => envOk({ session: null }),
      putSession: async (chatId, module, step, state) =>
        envOk({ session: { chatId, module, step, state, expiresAt: '', updatedAt: '' } }),
      deleteSession: async () => envOk({ deleted: false }),
      callOpname: async <T = unknown>() => envOk({} as T),
      callWpl: async <T = unknown>() => envOk({} as T),
      searchFaq: async () => envOk({ query: '', sop: [], procurement: [], totalProcurement: 0 })
    };

    const router = new CommandRouter({
      apiClient: mockApi,
      miniAppUrl: 'https://mini.example.com/',
      transports: {
        telegram: {
          sendText: async (_to, text, opts) => {
            tgReplies.push({ text, ...(opts?.buttons ? { buttons: opts.buttons } : {}) });
          },
          sendImage: async () => {},
          downloadMedia: async () => ({ buffer: Buffer.from(''), mime: 'image/jpeg' }),
          resolvePhoneFromLid: async () => null
        },
        whatsapp: {
          sendText: async (_to, text, opts) => {
            waReplies.push({ text, ...(opts?.buttons ? { buttons: opts.buttons } : {}) });
          },
          sendImage: async () => {},
          downloadMedia: async () => ({ buffer: Buffer.from(''), mime: 'image/jpeg' }),
          resolvePhoneFromLid: async () => null
        }
      }
    });

    await router.handleEnvelope({
      channel: 'telegram',
      messageId: 'mini_1',
      rawFrom: 'tg:100001',
      fromLid: null,
      resolvedPhone: null,
      telegramUserId: '100001',
      pushName: 'Admin Mini',
      timestampSec: 1700000300,
      text: '/app',
      hasMedia: false
    });

    const appUrls = (tgReplies[0]?.buttons ?? [])
      .flat()
      .map((b) => b.webAppUrl)
      .filter((u): u is string => Boolean(u));
    expect(appUrls).toContain('https://mini.example.com');
    expect(appUrls).toContain('https://mini.example.com/opname');
    expect(appUrls).toContain('https://mini.example.com/wpl/lapor');
    expect(appUrls).toContain('https://mini.example.com/admin');

    await router.handleEnvelope({
      channel: 'telegram',
      messageId: 'mini_2',
      rawFrom: 'tg:100001',
      fromLid: null,
      resolvedPhone: null,
      telegramUserId: '100001',
      pushName: 'Admin Mini',
      timestampSec: 1700000301,
      text: 'menu:stock',
      hasMedia: false
    });
    expect(
      (tgReplies[1]?.buttons ?? []).flat().map((b) => b.webAppUrl).filter(Boolean)
    ).toContain('https://mini.example.com/opname');

    // WhatsApp never attaches webAppUrl
    await router.handleEnvelope({
      channel: 'whatsapp',
      messageId: 'mini_wa_1',
      rawFrom: '628111222333@c.us',
      fromLid: null,
      resolvedPhone: '628111222333',
      pushName: 'Admin Mini',
      timestampSec: 1700000302,
      text: '!menu',
      hasMedia: false
    });
    expect(
      (waReplies[0]?.buttons ?? []).flat().some((b) => Boolean(b.webAppUrl))
    ).toBe(false);
  });
});
