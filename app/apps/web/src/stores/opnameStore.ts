import { ref } from 'vue';
import { defineStore } from 'pinia';
import {
  OpnameAddResult,
  OpnameApplyResult,
  OpnameItem,
  OpnameLogEntry
} from '@app/shared/browser';
import { httpClient } from '../api/httpClient';
import { generateWebTxnId } from '../outbox/idbOutbox';
import { useOutboxStore } from './outboxStore';

export const useOpnameStore = defineStore('opname', () => {
  const items = ref<OpnameItem[]>([]);
  const logs = ref<OpnameLogEntry[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const dataSource = ref<string>('gas-live');

  async function loadItems(query = ''): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const res = await httpClient.listOpnameItems(query);
      if (res.ok && res.data) {
        items.value = res.data.items;
        dataSource.value = res.meta.source;
        return true;
      }
      error.value = res.error?.message ?? 'Gagal memuat daftar Stock Opname.';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function loadLogs(limit = 100): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const res = await httpClient.listOpnameLogs(limit);
      if (res.ok && res.data) {
        logs.value = res.data.entries;
        return true;
      }
      error.value = res.error?.message ?? 'Gagal memuat riwayat log Opname.';
      return false;
    } finally {
      loading.value = false;
    }
  }

  function upsertLocalItem(updated: OpnameItem): void {
    const idx = items.value.findIndex((i) => i.id === updated.id);
    if (idx >= 0) {
      items.value[idx] = updated;
    } else {
      items.value.unshift(updated);
    }
  }

  async function submitMovement(input: {
    id: string;
    qty: string;
    note?: string | undefined;
    photo?: string | undefined;
    photoMime?: string | undefined;
    operatorName?: string | undefined;
    label: string;
  }): Promise<{
    ok: boolean;
    queued: boolean;
    txnId: string;
    result?: OpnameApplyResult;
    error?: string;
  }> {
    const outbox = useOutboxStore();
    const txnId = generateWebTxnId();

    const payload: {
      id: string;
      qty: string;
      txnId: string;
      by?: string | undefined;
      note?: string | undefined;
      photo?: string | undefined;
      photoMime?: string | undefined;
    } = {
      id: input.id,
      qty: input.qty,
      txnId
    };
    if (input.operatorName) payload.by = input.operatorName;
    if (input.note) payload.note = input.note;
    if (input.photo) {
      payload.photo = input.photo;
      payload.photoMime = input.photoMime ?? 'image/jpeg';
    }

    if (!outbox.isOnline) {
      await outbox.enqueue({
        txnId,
        module: 'opname',
        action: 'opname.apply',
        payload,
        label: input.label
      });
      return { ok: true, queued: true, txnId };
    }

    const res = await httpClient.applyOpnameMovement(payload);
    if (res.ok && res.data) {
      upsertLocalItem(res.data.item);
      return { ok: true, queued: false, txnId, result: res.data };
    }

    const code = res.error?.code;
    if (code === 'OFFLINE' || code === 'TIMEOUT') {
      await outbox.enqueue({
        txnId,
        module: 'opname',
        action: 'opname.apply',
        payload,
        label: input.label
      });
      return { ok: true, queued: true, txnId };
    }

    return {
      ok: false,
      queued: false,
      txnId,
      error: res.error?.message ?? 'Gagal menyimpan mutasi stok.'
    };
  }

  async function createItem(input: {
    lokasi: string;
    spesification: string;
    kodeMaterial?: string | undefined;
    qty: number;
    uom?: string | undefined;
    description?: string | undefined;
    photo?: string | undefined;
    photoMime?: string | undefined;
    operatorName?: string | undefined;
  }): Promise<{
    ok: boolean;
    queued: boolean;
    txnId: string;
    result?: OpnameAddResult;
    error?: string;
  }> {
    const outbox = useOutboxStore();
    const txnId = generateWebTxnId();
    const payload: {
      lokasi: string;
      spesification: string;
      qty: number;
      txnId: string;
      kodeMaterial?: string | undefined;
      uom?: string | undefined;
      description?: string | undefined;
      photo?: string | undefined;
      photoMime?: string | undefined;
      by?: string | undefined;
    } = {
      lokasi: input.lokasi,
      spesification: input.spesification,
      qty: input.qty,
      txnId
    };
    if (input.kodeMaterial) payload.kodeMaterial = input.kodeMaterial;
    if (input.uom) payload.uom = input.uom;
    if (input.description) payload.description = input.description;
    if (input.operatorName) payload.by = input.operatorName;
    if (input.photo) {
      payload.photo = input.photo;
      payload.photoMime = input.photoMime ?? 'image/jpeg';
    }

    const label = `Item Baru: ${input.spesification} (${input.qty})`;
    if (!outbox.isOnline) {
      await outbox.enqueue({
        txnId,
        module: 'opname',
        action: 'opname.add',
        payload,
        label
      });
      return { ok: true, queued: true, txnId };
    }

    const res = await httpClient.createOpnameItem(payload);
    if (res.ok && res.data) {
      upsertLocalItem(res.data.item);
      return { ok: true, queued: false, txnId, result: res.data };
    }

    const code = res.error?.code;
    if (code === 'OFFLINE' || code === 'TIMEOUT') {
      await outbox.enqueue({
        txnId,
        module: 'opname',
        action: 'opname.add',
        payload,
        label
      });
      return { ok: true, queued: true, txnId };
    }

    return {
      ok: false,
      queued: false,
      txnId,
      error: res.error?.message ?? 'Gagal mendaftarkan item baru.'
    };
  }

  async function setBadFlag(input: {
    id: string;
    bad: boolean;
    operatorName?: string | undefined;
  }): Promise<{ ok: boolean; error?: string; message?: string }> {
    const res = await httpClient.setOpnameBadFlag({
      id: input.id,
      bad: input.bad,
      ...(input.operatorName ? { by: input.operatorName } : {})
    });
    if (res.ok && res.data) {
      upsertLocalItem(res.data.item);
      return { ok: true, message: res.data.message };
    }
    return { ok: false, error: res.error?.message ?? 'Gagal mengubah status rusak.' };
  }

  return {
    items,
    logs,
    loading,
    error,
    dataSource,
    loadItems,
    loadLogs,
    submitMovement,
    createItem,
    setBadFlag
  };
});
