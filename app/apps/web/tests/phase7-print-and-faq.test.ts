import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { httpClient } from '../src/api/httpClient';
import { parseProcurementCsv } from '../src/domain/parseProcurementCsv';
import { createAppRouter } from '../src/router';
import { useOpnameStore } from '../src/stores/opnameStore';
import FaqView from '../src/views/FaqView.vue';
import OpnamePrintView from '../src/views/OpnamePrintView.vue';

describe('Phase 7 PWA: OpnamePrintView (A4 T-Card) & Dual-Engine FaqView + CSV Importer', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.restoreAllMocks();
  });

  it('renders 4-per-A4 T-cards with pure SVG Code128 bars, blank padding, and strict anti-XSS escaping', async () => {
    const store = useOpnameStore();
    store.items = [
      {
        rowIndex: 6,
        no: 1,
        id: '00042',
        key: '00042',
        lokasi: 'R-A2',
        kodeMaterial: 'MAT-042',
        spesification: 'MCB 16A <img src=x onerror=window.__xssPrint=1>',
        status: 'good',
        statusLabel: 'Tersedia',
        qty: 12,
        uom: 'Pcs',
        description: '',
        latestUpdate: '2026-12-15',
        by: 'Admin',
        foto: ''
      },
      {
        rowIndex: 7,
        no: 2,
        id: '00043',
        key: '00043',
        lokasi: 'R-B1',
        kodeMaterial: '-',
        spesification: 'Kabel NYY 4x10',
        status: 'low',
        statusLabel: 'Menipis',
        qty: 3,
        uom: 'Meter',
        description: '',
        latestUpdate: '2026-12-15',
        by: 'Admin',
        foto: ''
      }
    ];

    const router = createAppRouter(true);
    await router.push('/opname/print');
    await router.isReady();

    const wrapper = mount(OpnamePrintView, {
      global: { plugins: [router] }
    });

    // 1 A4 page with 4 card slots (2 populated + 2 blank T-card fillers)
    expect(wrapper.findAll('section.tcard-a4-sheet')).toHaveLength(1);
    expect(wrapper.findAll('article.tcard-card')).toHaveLength(4);
    expect(wrapper.findAll('article.tcard-blank')).toHaveLength(2);

    // Code128 SVG <rect> bars rendered inline with no external CDN script/img tags
    expect(wrapper.findAll('svg.tcard-barcode-svg')).toHaveLength(2);
    expect(wrapper.findAll('svg.tcard-barcode-svg rect').length).toBeGreaterThan(20);
    expect(wrapper.findAll('img')).toHaveLength(0);
    expect(wrapper.text()).toContain('MCB 16A <img src=x onerror=window.__xssPrint=1>');
    expect((window as unknown as { __xssPrint?: unknown }).__xssPrint).toBeUndefined();

    // Selecting range "1" limits cards to ordinal 1 + 3 blank slots
    await wrapper.find('#print-range-input').setValue('1');
    expect(wrapper.findAll('article.tcard-card')).toHaveLength(4);
    expect(wrapper.findAll('article.tcard-blank')).toHaveLength(3);
  });

  it('parses quoted multiline CSV headers from faq.xlsx export and sanitizes #VALUE!', () => {
    const csv =
      ',,JUDUL\n' +
      'Kode Material,Bangunan,Description,SpecTech/ Material,"QTY/ SET\nBOM",Unit,Rev,Qty ter-PR,Nomor PR,Tanggal PR,Target ETA REKA,Nomor PO,Status PO,ETA REKA PO,Status Kedatangan,Tanggal Kedatangan,Qty Kedatangan,Deviasi\n' +
      '"22A02GJ04016AYX00\n22A02GJ04016XXX00",Gedung SMP,Kabel Feeder,Extrana NYY 4x16,6,m,B,6,1710004543,22/04/2026,2026-11-05,#VALUE!,SUDAH PO,22/05/2026,CLOSE,2026-04-06,6,0';

    const parsed = parseProcurementCsv(csv);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.kodeMaterial).toBe('22A02GJ04016AYX00 22A02GJ04016XXX00');
    expect(parsed[0]?.bangunan).toBe('Gedung SMP');
    expect(parsed[0]?.qtyBom).toBe(6);
    expect(parsed[0]?.nomorPo).toBe('');
    expect(parsed[0]?.statusPo).toBe('SUDAH PO');
  });

  it('loads and displays dual-engine FAQ results safely in FaqView without v-html', async () => {
    vi.spyOn(httpClient, 'searchFaq').mockResolvedValue({
      ok: true,
      data: {
        query: '',
        sop: [
          {
            id: 1,
            question: 'Bagaimana lapor?',
            answer: 'Ketik !lapor',
            keywords: 'lapor',
            sortOrder: 10,
            active: true,
            updatedBy: 'system',
            updatedAt: '2026-12-15T00:00:00Z'
          }
        ],
        procurement: [
          {
            id: 5,
            kodeMaterial: '22B50EN20004XXX20',
            bangunan: 'Asrama PA/PI',
            description: '4 way Dos <script>alert(1)</script>',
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
        ],
        totalProcurement: 1
      },
      error: null,
      meta: { source: 'api-cache', requestId: 'req-1', timestamp: '2026-12-15T00:00:00Z' }
    });

    const wrapper = mount(FaqView);
    await new Promise((r) => setTimeout(r, 10));

    expect(wrapper.text()).toContain('Bagaimana lapor?');
    expect(wrapper.text()).toContain('4 way Dos <script>alert(1)</script>');
    expect(wrapper.text()).toContain('BELUM PO');
    expect(wrapper.find('script').exists()).toBe(false);
  });
});
