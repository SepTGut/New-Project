import { ref } from 'vue';
import { defineStore } from 'pinia';
import {
  WplBootstrapData,
  WplBuildingRekap,
  WplJobStatus,
  WplMasterPoint,
  WplReportRow,
  WplReportSubmitResult,
  WplStatusPerday,
  WplWorkItem
} from '@app/shared/browser';
import { httpClient } from '../api/httpClient';
import { generateWebTxnId } from '../outbox/idbOutbox';
import { useOutboxStore } from './outboxStore';

export const useWplStore = defineStore('wpl', () => {
  const bootstrap = ref<WplBootstrapData | null>(null);
  const masterPoints = ref<WplMasterPoint[]>([]);
  const openJobs = ref<WplWorkItem[]>([]);
  const rekap = ref<WplBuildingRekap[]>([]);
  const recentReports = ref<WplReportRow[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const dataSource = ref<string>('gas-live');

  async function loadBootstrap(): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const res = await httpClient.getWplBootstrap();
      if (res.ok && res.data) {
        bootstrap.value = res.data;
        dataSource.value = res.meta.source;
        return true;
      }
      error.value = res.error?.message ?? 'Gagal memuat bootstrap WPL.';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function loadMaster(): Promise<boolean> {
    const res = await httpClient.listWplMaster({});
    if (res.ok && res.data) {
      masterPoints.value = res.data;
      return true;
    }
    error.value = res.error?.message ?? 'Gagal memuat Master titik WPL.';
    return false;
  }

  async function loadOpenJobs(onlyOpen = true): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const res = await httpClient.listWplJobs(onlyOpen);
      if (res.ok && res.data) {
        openJobs.value = res.data;
        return true;
      }
      error.value = res.error?.message ?? 'Gagal memuat daftar pekerjaan terbuka.';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function loadRecentReports(query = '', limit = 40): Promise<boolean> {
    const res = await httpClient.listWplReports(query, limit);
    if (res.ok && res.data) {
      recentReports.value = res.data;
      return true;
    }
    return false;
  }

  async function loadRekap(): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const res = await httpClient.getWplRekap();
      if (res.ok && res.data) {
        rekap.value = res.data;
        return true;
      }
      error.value = res.error?.message ?? 'Gagal memuat rekap gedung.';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function submitReport(input: {
    idPekerjaan?: string | undefined;
    lokasi: string;
    pekerjaan?: string | undefined;
    tanggalMulai: string;
    tanggalSelesai?: string | undefined;
    progres: number;
    statusPerday: WplStatusPerday;
    keterangan?: string | undefined;
    jobStatus: WplJobStatus;
    fotoMulai?: string | undefined;
    fotoSelesai?: string | undefined;
    user?: string | undefined;
    label: string;
  }): Promise<{
    ok: boolean;
    queued: boolean;
    txnId: string;
    result?: WplReportSubmitResult;
    error?: string;
  }> {
    const outbox = useOutboxStore();
    const txnId = generateWebTxnId();

    const payload: {
      txnId: string;
      lokasi: string;
      tanggalMulai: string;
      progres: number;
      statusPerday: WplStatusPerday;
      jobStatus: WplJobStatus;
      idPekerjaan?: string | undefined;
      pekerjaan?: string | undefined;
      tanggalSelesai?: string | undefined;
      keterangan?: string | undefined;
      fotoMulai?: string | undefined;
      fotoSelesai?: string | undefined;
      user?: string | undefined;
    } = {
      txnId,
      lokasi: input.lokasi,
      tanggalMulai: input.tanggalMulai,
      progres: input.progres,
      statusPerday: input.statusPerday,
      jobStatus: input.jobStatus
    };
    if (input.idPekerjaan) payload.idPekerjaan = input.idPekerjaan;
    if (input.pekerjaan) payload.pekerjaan = input.pekerjaan;
    if (input.tanggalSelesai) payload.tanggalSelesai = input.tanggalSelesai;
    if (input.keterangan) payload.keterangan = input.keterangan;
    if (input.fotoMulai) payload.fotoMulai = input.fotoMulai;
    if (input.fotoSelesai) payload.fotoSelesai = input.fotoSelesai;
    if (input.user) payload.user = input.user;

    if (!outbox.isOnline) {
      await outbox.enqueue({
        txnId,
        module: 'wpl',
        action: 'wpl.report.submit',
        payload,
        label: input.label
      });
      return { ok: true, queued: true, txnId };
    }

    const res = await httpClient.submitWplReport(payload);
    if (res.ok && res.data) {
      return { ok: true, queued: false, txnId, result: res.data };
    }

    const code = res.error?.code;
    if (code === 'OFFLINE' || code === 'TIMEOUT') {
      await outbox.enqueue({
        txnId,
        module: 'wpl',
        action: 'wpl.report.submit',
        payload,
        label: input.label
      });
      return { ok: true, queued: true, txnId };
    }

    return {
      ok: false,
      queued: false,
      txnId,
      error: res.error?.message ?? 'Gagal menyimpan laporan WPL.'
    };
  }

  return {
    bootstrap,
    masterPoints,
    openJobs,
    rekap,
    recentReports,
    loading,
    error,
    dataSource,
    loadBootstrap,
    loadMaster,
    loadOpenJobs,
    loadRecentReports,
    loadRekap,
    submitReport
  };
});
