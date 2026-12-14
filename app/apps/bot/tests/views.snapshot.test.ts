import { describe, expect, it } from 'vitest';
import {
  renderHelpView,
  renderMainMenuView,
  renderStatusView,
  renderUnauthorizedView
} from '../src/views/menuView.js';
import {
  renderOpnameConfirmView,
  renderOpnameResultView,
  renderOpnameSearchView
} from '../src/views/opnameView.js';
import {
  renderWplOpenJobsView,
  renderWplRekapView,
  renderWplSubmitSuccessView
} from '../src/views/wplView.js';

describe('Pure WhatsApp View Snapshots', () => {
  const fullBinding = {
    phoneE164: '6281234567890',
    operatorName: 'Budi Santoso',
    role: 'admin' as const,
    allowOpname: true,
    allowWpl: true,
    active: true
  };

  it('matches menuView snapshots', () => {
    expect(renderMainMenuView({ binding: fullBinding })).toMatchSnapshot('main-menu');
    expect(renderHelpView({ binding: fullBinding })).toMatchSnapshot('help');
    expect(
      renderStatusView({
        binding: fullBinding,
        opnameHealthy: true,
        wplHealthy: true,
        activeSession: { module: 'wpl', step: 'WPL_PROGRES' }
      })
    ).toMatchSnapshot('status');
    expect(
      renderUnauthorizedView({
        rawFrom: '11459258007709@lid',
        resolvedPhone: null,
        fromLid: '11459258007709@lid'
      })
    ).toMatchSnapshot('unauthorized-lid');
  });

  it('matches opnameView snapshots', () => {
    const sampleItem = {
      rowIndex: 6,
      no: 1,
      id: '00042',
      key: '00042',
      lokasi: 'R-A2',
      kodeMaterial: 'MAT-042',
      spesification: 'MCB ABB S201 MT C6',
      status: 'good' as const,
      statusLabel: 'Tersedia',
      qty: 12,
      uom: 'Pcs',
      description: '',
      latestUpdate: '2026-12-14 10:00:00',
      by: 'Budi Santoso',
      foto: ''
    };

    expect(renderOpnameSearchView({ query: 'MCB ABB', items: [sampleItem] })).toMatchSnapshot(
      'opname-search'
    );
    expect(
      renderOpnameConfirmView({
        item: sampleItem,
        actionLabel: 'Tambah (+5)',
        beforeQty: 12,
        afterQty: 17,
        note: 'Restock panel GSG',
        operatorName: 'Budi Santoso'
      })
    ).toMatchSnapshot('opname-confirm');
    expect(
      renderOpnameResultView({
        result: {
          item: { ...sampleItem, qty: 17 },
          beforeQty: 12,
          afterQty: 17,
          delta: 5,
          clamped: false,
          changeLabel: 'Add +5',
          photoWarning: null,
          txnId: 'WA_3EB09A2F'
        }
      })
    ).toMatchSnapshot('opname-result');
  });

  it('matches wplView snapshots', () => {
    expect(
      renderWplOpenJobsView({
        jobs: [
          {
            idPekerjaan: 'WI-0001',
            lokasi: 'GSG-ELE-001',
            bangunan: 'G.GSG',
            job: 'Elektrikal',
            pekerjaan: 'Panel MDP',
            tanggalAssign: '2026-12-14',
            status: 'InProgress',
            progres: 50,
            totalLaporan: 1,
            dibuatAt: '2026-12-14T08:00:00+07:00',
            dibuatOleh: 'Ahmad Fauzi'
          }
        ]
      })
    ).toMatchSnapshot('wpl-open-jobs');

    expect(
      renderWplSubmitSuccessView({
        result: {
          idLaporan: 45,
          idPekerjaan: 'WI-0001',
          row: 12,
          no: 6,
          tanggal: '2026-12-14',
          user: 'Ahmad Fauzi',
          astatus: '✅',
          progres: 75,
          fotoMulaiTersimpan: true,
          fotoSelesaiTersimpan: false,
          fotoMulaiUrl: 'https://drive.google.com/file/1',
          fotoSelesaiUrl: '',
          fotoMulaiSha: 'abc',
          fotoSelesaiSha: '',
          totalLaporan: 2,
          warnings: []
        }
      })
    ).toMatchSnapshot('wpl-submit-success');

    expect(
      renderWplRekapView({
        rows: [
          {
            gedung: 'G.GSG',
            totalTitik: 10,
            titikDilaporkan: 4,
            laporan: 8,
            rataRataProgres: 65,
            latestProgresAvg: 75
          }
        ]
      })
    ).toMatchSnapshot('wpl-rekap');
  });
});
