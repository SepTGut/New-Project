import { createHmac } from 'node:crypto';
import {
  ApiEnvelope,
  OperatorBinding,
  OpnameItem,
  WplMasterPoint,
  WplWorkItem
} from '@app/shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { BotApiClient, ResolvedIdentityResult, WizardSession } from '../src/apiClient.js';
import { buildBotApp } from '../src/app.js';
import { CommandRouter } from '../src/router/commandRouter.js';
import { InboundEnvelope, WhatsAppTransport } from '../src/transport/interface.js';

const HOOK_SECRET = 'waha_simulator_secret_0123456789abcdef0123456789abcdef';

function envOk<T>(data: T): ApiEnvelope<T> {
  return {
    ok: true,
    data,
    error: null,
    meta: { source: 'gas-live', requestId: 'sim', timestamp: '2026-12-14T10:00:00Z' }
  };
}

function envErr<T = never>(code: string, message: string): ApiEnvelope<T> {
  return {
    ok: false,
    data: null,
    error: { code, message },
    meta: { source: 'gas-live', requestId: 'sim', timestamp: '2026-12-14T10:00:00Z' }
  };
}

function createSimulatorHarness() {
  const sessions = new Map<string, WizardSession>();
  const identities = new Map<string, ResolvedIdentityResult>();
  const sentMessages: Array<{ chatId: string; text: string }> = [];
  const opnameCalls: Array<{ action: string; payload: Record<string, unknown> }> = [];
  const wplCalls: Array<{ action: string; payload: Record<string, unknown> }> = [];

  let failWplSubmit = false;
  let mediaBuffer: Buffer = Buffer.from('');

  const sampleItems: OpnameItem[] = [
    {
      rowIndex: 6,
      no: 1,
      id: '00042',
      key: '00042',
      lokasi: 'R-A2',
      kodeMaterial: 'MAT-042',
      spesification: 'MCB ABB S201 MT C6',
      status: 'good',
      statusLabel: 'Tersedia',
      qty: 12,
      uom: 'Pcs',
      description: '',
      latestUpdate: '2026-12-14 09:00:00',
      by: 'Admin',
      foto: ''
    },
    {
      rowIndex: 7,
      no: 2,
      id: '00058',
      key: '00058',
      lokasi: 'R-A2',
      kodeMaterial: '-',
      spesification: 'MCB ABB S201 MT C10',
      status: 'low',
      statusLabel: 'Menipis',
      qty: 4,
      uom: 'Pcs',
      description: '',
      latestUpdate: '2026-12-14 09:00:00',
      by: 'Admin',
      foto: ''
    }
  ];

  const masterPoints: WplMasterPoint[] = [
    {
      id: 'GSG-ELE-001',
      gedung: 'G.GSG',
      sub: 'Elektrikal',
      titik: 'Panel MDP',
      label: 'G.GSG | Elektrikal | Panel MDP',
      target: 4,
      satuan: 'unit',
      aktif: true
    }
  ];

  const openJobs: WplWorkItem[] = [
    {
      idPekerjaan: 'WI-0007',
      lokasi: 'GSG-ELE-001',
      bangunan: 'G.GSG',
      job: 'Elektrikal',
      pekerjaan: 'Wiring Panel MDP',
      tanggalAssign: '2026-12-14',
      status: 'InProgress',
      progres: 50,
      totalLaporan: 1,
      dibuatAt: '2026-12-14T08:00:00+07:00',
      dibuatOleh: 'Ahmad Fauzi'
    }
  ];

  const apiClient: BotApiClient = {
    resolveIdentity: async (rawFrom) => {
      const hit = identities.get(rawFrom);
      if (hit) return envOk(hit);
      return envOk({
        rawFrom,
        resolvedPhone: rawFrom.endsWith('@c.us') ? rawFrom.split('@')[0]! : null,
        binding: null,
        authorized: false
      });
    },
    getSession: async (chatId) => envOk({ session: sessions.get(chatId) ?? null }),
    putSession: async (chatId, module, step, state) => {
      const s: WizardSession = {
        chatId,
        module,
        step,
        state,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
        updatedAt: new Date().toISOString()
      };
      sessions.set(chatId, s);
      return envOk({ session: s });
    },
    deleteSession: async (chatId) => {
      const deleted = sessions.delete(chatId);
      return envOk({ deleted });
    },
    callOpname: async <T>(action: string, payload: Record<string, unknown> = {}) => {
      opnameCalls.push({ action, payload });
      if (action === 'health') return envOk({ healthy: true } as T);
      if (action === 'search') {
        const q = String(payload.query ?? '').toLowerCase();
        const matches = sampleItems.filter(
          (i) => i.spesification.toLowerCase().includes(q) || i.id.includes(q)
        );
        return envOk({ query: q, total: sampleItems.length, count: matches.length, items: matches } as T);
      }
      if (action === 'apply') {
        return envOk({
          item: { ...sampleItems[0]!, qty: 17, status: 'good', statusLabel: 'Tersedia' },
          beforeQty: 12,
          afterQty: 17,
          delta: 5,
          clamped: false,
          changeLabel: 'Add +5',
          photoWarning: null,
          txnId: String(payload.txnId)
        } as T);
      }
      if (action === 'add') {
        return envOk({
          item: {
            ...sampleItems[0]!,
            id: '00099',
            key: '00099',
            lokasi: String(payload.lokasi),
            spesification: String(payload.spesification),
            qty: Number(payload.qty)
          },
          placedAtRow: 8,
          photoWarning: null,
          txnId: String(payload.txnId)
        } as T);
      }
      return envOk({} as T);
    },
    callWpl: async <T>(action: string, payload: Record<string, unknown> = {}) => {
      wplCalls.push({ action, payload });
      if (action === 'health') return envOk({ healthy: true } as T);
      if (action === 'bootstrap') {
        return envOk({
          gedung: ['G.GSG', 'Rumah Pompa'],
          subPekerjaan: ['Elektrikal', 'Mekanikal']
        } as T);
      }
      if (action === 'master.list') {
        return envOk(masterPoints as T);
      }
      if (action === 'jobs.list') {
        return envOk(openJobs as T);
      }
      if (action === 'volume.calc') {
        const done = Number(payload.done);
        const target = Number(payload.target);
        return envOk({
          percent: Math.min(100, Math.round((done / target) * 10000) / 100),
          done,
          target,
          rawRatio: `${done}/${target}`,
          clamped: false
        } as T);
      }
      if (action === 'report.submit') {
        if (failWplSubmit) {
          return envErr('LOCK_TIMEOUT', 'Sheet sedang sibuk.');
        }
        return envOk({
          idLaporan: 45,
          idPekerjaan: String(payload.idPekerjaan || 'WI-0010'),
          row: 12,
          no: 6,
          tanggal: '2026-12-14',
          user: String(payload.user),
          astatus: '✅',
          progres: Number(payload.progres),
          fotoMulaiTersimpan: Boolean(payload.fotoMulai),
          fotoSelesaiTersimpan: Boolean(payload.fotoSelesai),
          fotoMulaiUrl: payload.fotoMulai ? 'https://drive.google.com/file/1' : '',
          fotoSelesaiUrl: '',
          fotoMulaiSha: 'abc',
          fotoSelesaiSha: '',
          totalLaporan: 1,
          warnings: []
        } as T);
      }
      if (action === 'rekap') {
        return envOk([
          {
            gedung: 'G.GSG',
            totalTitik: 10,
            titikDilaporkan: 4,
            laporan: 8,
            rataRataProgres: 65,
            latestProgresAvg: 75
          }
        ] as T);
      }
      return envOk({} as T);
    },
    searchFaq: async (query) => {
      const q = query.toLowerCase();
      return envOk({
        query,
        sop: q.includes('lapor')
          ? [
              {
                id: 1,
                question: 'Bagaimana cara mengisi WPL?',
                answer: 'Ketik !lapor atau !lanjut.',
                keywords: 'lapor',
                sortOrder: 10,
                active: true,
                updatedBy: 'system',
                updatedAt: '2026-12-15T00:00:00Z'
              }
            ]
          : [],
        procurement: q.includes('4 way')
          ? [
              {
                id: 1,
                kodeMaterial: '22B50EN20004XXX20',
                bangunan: 'Asrama PA/PI',
                description: '4 way Dos',
                specTech: '4 way Dos',
                qtyBom: 150,
                unit: 'Pcs',
                rev: 'B',
                qtyPr: 150,
                nomorPr: '1710004644',
                tanggalPr: '2026-02-06',
                targetEta: '2026-06-19',
                nomorPo: '',
                statusPo: 'BELUM PO',
                etaPo: '',
                statusKedatangan: 'BELUM DATANG',
                tanggalKedatangan: '',
                qtyKedatangan: null,
                deviasi: -150,
                importedAt: '2026-12-15T00:00:00Z'
              }
            ]
          : [],
        totalProcurement: 1
      });
    }
  };

  const transport: WhatsAppTransport = {
    sendText: async (chatId, text) => {
      sentMessages.push({ chatId, text });
    },
    sendImage: async () => {},
    downloadMedia: async () => ({ buffer: mediaBuffer, mime: 'image/png' }),
    resolvePhoneFromLid: async () => null
  };

  const router = new CommandRouter({
    apiClient,
    transport,
    barcodeDeps: {
      barcodeDecoder: () => '00042',
      ocrRecognizer: async () => ''
    }
  });

  const registerOperator = (rawFrom: string, binding: OperatorBinding) => {
    identities.set(rawFrom, {
      rawFrom,
      resolvedPhone: binding.phoneE164,
      binding,
      authorized: binding.active
    });
  };

  const sendWebhook = async (
    app: Awaited<ReturnType<typeof buildBotApp>>,
    msg: Partial<InboundEnvelope> & { from: string; id: string; body?: string; hasMedia?: boolean }
  ) => {
    const raw = JSON.stringify({
      event: 'message',
      payload: {
        id: msg.id,
        from: msg.from,
        fromMe: false,
        timestamp: 1796985600,
        body: msg.body ?? '',
        hasMedia: Boolean(msg.hasMedia),
        media: msg.hasMedia
          ? { url: 'http://waha:3000/api/files/test.png', mimetype: 'image/png' }
          : undefined
      }
    });
    const sig = createHmac('sha512', HOOK_SECRET).update(Buffer.from(raw, 'utf8')).digest('hex');
    return app.inject({
      method: 'POST',
      url: '/webhook/waha',
      headers: {
        'content-type': 'application/json',
        'x-webhook-hmac': sig
      },
      payload: raw
    });
  };

  return {
    sessions,
    sentMessages,
    opnameCalls,
    wplCalls,
    setFailWplSubmit: (v: boolean) => {
      failWplSubmit = v;
    },
    setMediaBuffer: (buf: Buffer) => {
      mediaBuffer = buf;
    },
    router,
    registerOperator,
    sendWebhook
  };
}

describe('WAHA Webhook Simulator (Opname, WPL, @lid, U1, B5, B6, D3, D7)', () => {
  it('denies unauthorized senders politely (S5) and replies to rawFrom for @lid', async () => {
    const sim = createSimulatorHarness();
    const app = await buildBotApp({
      router: sim.router,
      hookHmacKey: HOOK_SECRET,
      allowGroups: false,
      logger: false
    });

    try {
      await sim.sendWebhook(app, { id: 'U_1', from: '62899999999@c.us', body: '!opname' });
      expect(sim.sentMessages.at(-1)?.chatId).toBe('62899999999@c.us');
      expect(sim.sentMessages.at(-1)?.text).toContain('Akses Belum Diotorisasi');
      expect(sim.opnameCalls).toHaveLength(0);

      // Register @lid operator and verify reply always targets @lid
      sim.registerOperator('11459258007709@lid', {
        phoneE164: '6281234567890',
        operatorName: 'Budi Gudang',
        role: 'gudang',
        allowOpname: true,
        allowWpl: true,
        active: true
      });

      await sim.sendWebhook(app, { id: 'L_1', from: '11459258007709@lid', body: '!menu' });
      expect(sim.sentMessages.at(-1)?.chatId).toBe('11459258007709@lid');
      expect(sim.sentMessages.at(-1)?.text).toContain('Budi Gudang');
    } finally {
      await app.close();
    }
  });

  it('escapes WPL wizard step 4 immediately on !menu and !batal (U1) and deduplicates messageId', async () => {
    const sim = createSimulatorHarness();
    sim.registerOperator('11459258007709@lid', {
      phoneE164: '6281234567890',
      operatorName: 'Ahmad Fauzi',
      role: 'teknisi',
      allowOpname: true,
      allowWpl: true,
      active: true
    });

    const app = await buildBotApp({
      router: sim.router,
      hookHmacKey: HOOK_SECRET,
      allowGroups: false,
      logger: false
    });

    try {
      const lid = '11459258007709@lid';
      await sim.sendWebhook(app, { id: 'W1', from: lid, body: '!lapor' });
      await sim.sendWebhook(app, { id: 'W2', from: lid, body: '1' }); // G.GSG
      await sim.sendWebhook(app, { id: 'W3', from: lid, body: '1' }); // Elektrikal
      await sim.sendWebhook(app, { id: 'W4', from: lid, body: '1' }); // Panel MDP -> now in step 4 WPL_PEKERJAAN
      expect(sim.sessions.get(lid)?.step).toBe('WPL_PEKERJAAN');

      // Typing !menu in step 4 MUST escape instead of becoming uraian pekerjaan!
      await sim.sendWebhook(app, { id: 'W5', from: lid, body: '!menu' });
      expect(sim.sessions.has(lid)).toBe(false);
      expect(sim.sentMessages.at(-1)?.text).toContain('Menu Utama');

      // Re-enter wizard and escape with !batal
      await sim.sendWebhook(app, { id: 'W6', from: lid, body: '!lapor' });
      expect(sim.sessions.get(lid)?.step).toBe('WPL_GEDUNG');
      await sim.sendWebhook(app, { id: 'W7', from: lid, body: '!batal' });
      expect(sim.sessions.has(lid)).toBe(false);
      expect(sim.sentMessages.at(-1)?.text).toContain('dibatalkan');

      // Duplicate identical messageId must not run Opname apply twice
      await sim.sendWebhook(app, { id: 'DUP_1', from: lid, body: '!opname 00042 +5' });
      await sim.sendWebhook(app, { id: 'DUP_2', from: lid, body: 'YA' });
      await sim.sendWebhook(app, { id: 'DUP_2', from: lid, body: 'YA' }); // duplicate redelivery
      expect(sim.opnameCalls.filter((c) => c.action === 'apply')).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it('completes !opname, !tambah (with negative qty guard U11), !lapor (vol→% + photo + D7 + B6), !lanjut & !rekap', async () => {
    const sim = createSimulatorHarness();
    const imgBuf = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 20, g: 80, b: 140 } }
    })
      .png()
      .toBuffer();
    sim.setMediaBuffer(imgBuf);

    const lid = '6281234567890@c.us';
    sim.registerOperator(lid, {
      phoneE164: '6281234567890',
      operatorName: 'Budi Santoso',
      role: 'gudang',
      allowOpname: true,
      allowWpl: true,
      active: true
    });

    const app = await buildBotApp({
      router: sim.router,
      hookHmacKey: HOOK_SECRET,
      allowGroups: false,
      logger: false
    });

    try {
      // 1. !opname interactive flow
      await sim.sendWebhook(app, { id: 'OP1', from: lid, body: '!opname MCB' });
      await sim.sendWebhook(app, { id: 'OP2', from: lid, body: '1' });
      await sim.sendWebhook(app, { id: 'OP3', from: lid, body: '+5, Restock panel GSG' });
      await sim.sendWebhook(app, { id: 'OP4', from: lid, body: 'YA' });
      expect(sim.sentMessages.at(-1)?.text).toContain('Tersimpan ke OpName Sheet');
      expect(sim.opnameCalls.at(-1)?.payload.note).toBe('Restock panel GSG');

      // 2. !tambah wizard rejecting negative qty
      await sim.sendWebhook(app, { id: 'AD1', from: lid, body: '!tambah' });
      await sim.sendWebhook(app, { id: 'AD2', from: lid, body: 'R-B1' });
      await sim.sendWebhook(app, { id: 'AD3', from: lid, body: 'Kabel NYY 4x10mm' });
      await sim.sendWebhook(app, { id: 'AD4', from: lid, body: '-' });
      await sim.sendWebhook(app, { id: 'AD5', from: lid, body: '-5' });
      expect(sim.sentMessages.at(-1)?.text).toContain('tidak boleh negatif');
      await sim.sendWebhook(app, { id: 'AD6', from: lid, body: '25' });
      await sim.sendWebhook(app, { id: 'AD7', from: lid, body: 'Meter' });
      await sim.sendWebhook(app, { id: 'AD8', from: lid, body: '-' });
      await sim.sendWebhook(app, { id: 'AD9', from: lid, body: 'YA' });
      expect(sim.sentMessages.at(-1)?.text).toContain('00099');

      // 3. !lapor 9-step with vol calc + photo compression + B6 error + retry success
      await sim.sendWebhook(app, { id: 'WL1', from: lid, body: '!lapor' });
      await sim.sendWebhook(app, { id: 'WL2', from: lid, body: '1' });
      await sim.sendWebhook(app, { id: 'WL3', from: lid, body: '1' });
      await sim.sendWebhook(app, { id: 'WL4', from: lid, body: '1' });
      await sim.sendWebhook(app, { id: 'WL5', from: lid, body: 'lanjut' });
      await sim.sendWebhook(app, { id: 'WL6', from: lid, body: 'vol 3' }); // 3/4 = 75%
      expect(sim.sessions.get(lid)?.state.progres).toBe(75);
      await sim.sendWebhook(app, { id: 'WL7', from: lid, body: '2' }); // Closed / InProgress
      await sim.sendWebhook(app, { id: 'WL8', from: lid, body: 'Menunggu kabel feeder' });
      await sim.sendWebhook(app, { id: 'WL9', from: lid, hasMedia: true }); // fotoMulai
      await sim.sendWebhook(app, { id: 'WL10', from: lid, body: 'selesai' });

      // Simulate GAS failure -> bot MUST report error (B6)
      sim.setFailWplSubmit(true);
      await sim.sendWebhook(app, { id: 'WL11', from: lid, body: 'YA' });
      expect(sim.sentMessages.at(-1)?.text).toContain('Gagal menyimpan laporan WPL');

      // Retry after GAS recovers -> succeeds with photo & source: 'whatsapp'
      sim.setFailWplSubmit(false);
      await sim.sendWebhook(app, { id: 'WL12', from: lid, body: 'YA' });
      expect(sim.sentMessages.at(-1)?.text).toContain('Laporan WPL Tersimpan');
      const submittedPayload = sim.wplCalls.at(-1)?.payload;
      expect(submittedPayload?.source).toBe('whatsapp');
      expect(String(submittedPayload?.fotoMulai)).toMatch(/^data:image\/jpeg;base64,/);

      // 4. !lanjut & !rekap & photo barcode scan
      await sim.sendWebhook(app, { id: 'LN1', from: lid, body: '!lanjut' });
      await sim.sendWebhook(app, { id: 'LN2', from: lid, body: '1' });
      expect(sim.sessions.get(lid)?.step).toBe('WPL_PROGRES');

      // Non-destructive !faq mid-wizard MUST return procurement info without cancelling WPL_PROGRES
      await sim.sendWebhook(app, { id: 'FAQ1', from: lid, body: '!faq 4 way' });
      expect(sim.sentMessages.at(-1)?.text).toContain('4 way Dos');
      expect(sim.sentMessages.at(-1)?.text).toContain('BELUM PO');
      expect(sim.sessions.get(lid)?.step).toBe('WPL_PROGRES');

      await sim.sendWebhook(app, { id: 'RK1', from: lid, body: '!rekap GSG' });
      expect(sim.sentMessages.at(-1)?.text).toContain('G.GSG');

      await sim.sendWebhook(app, { id: 'PH1', from: lid, hasMedia: true });
      expect(sim.sentMessages.at(-1)?.text).toContain('Barcode terdecode');
    } finally {
      await app.close();
    }
  });
});
