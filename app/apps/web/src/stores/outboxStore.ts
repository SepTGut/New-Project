import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { ApiEnvelope } from '@app/shared/browser';
import { httpClient } from '../api/httpClient';
import {
  enqueueOutboxEntry,
  listOutboxEntries,
  OutboxAction,
  OutboxEntry,
  OutboxReplaySummary,
  removeOutboxEntry,
  replayOutbox
} from '../outbox/idbOutbox';

export const useOutboxStore = defineStore('outbox', () => {
  const isOnline = ref(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const entries = ref<OutboxEntry[]>([]);
  const isSyncing = ref(false);
  const lastSummary = ref<OutboxReplaySummary | null>(null);
  let listenersBound = false;

  const pendingCount = computed(() => entries.value.length);

  async function refresh(): Promise<void> {
    entries.value = await listOutboxEntries();
  }

  async function enqueue(input: {
    txnId?: string | undefined;
    module: 'opname' | 'wpl';
    action: OutboxAction;
    payload: Record<string, unknown>;
    label: string;
  }): Promise<OutboxEntry> {
    const saved = await enqueueOutboxEntry(input);
    await refresh();
    return saved;
  }

  async function removeEntry(txnId: string): Promise<void> {
    await removeOutboxEntry(txnId);
    await refresh();
  }

  async function sendOutboxEntry(entry: OutboxEntry): Promise<ApiEnvelope<unknown>> {
    if (entry.action === 'opname.apply') {
      return httpClient.applyOpnameMovement(
        entry.payload as Parameters<typeof httpClient.applyOpnameMovement>[0]
      );
    }
    if (entry.action === 'opname.add') {
      return httpClient.createOpnameItem(
        entry.payload as Parameters<typeof httpClient.createOpnameItem>[0]
      );
    }
    return httpClient.submitWplReport(
      entry.payload as Parameters<typeof httpClient.submitWplReport>[0]
    );
  }

  async function syncNow(includeFailed = false): Promise<OutboxReplaySummary> {
    if (isSyncing.value) {
      return { synced: 0, reconciled: 0, failed: 0, pausedOffline: false };
    }
    isSyncing.value = true;
    try {
      const summary = await replayOutbox(sendOutboxEntry, { includeFailed });
      lastSummary.value = summary;
      await refresh();
      return summary;
    } finally {
      isSyncing.value = false;
    }
  }

  function bindNetworkListeners(): void {
    if (listenersBound || typeof window === 'undefined') return;
    listenersBound = true;

    window.addEventListener('online', () => {
      isOnline.value = true;
      void syncNow(false);
    });

    window.addEventListener('offline', () => {
      isOnline.value = false;
    });
  }

  return {
    isOnline,
    entries,
    isSyncing,
    lastSummary,
    pendingCount,
    refresh,
    enqueue,
    removeEntry,
    syncNow,
    bindNetworkListeners
  };
});
