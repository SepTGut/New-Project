<script setup lang="ts">
import { onMounted } from 'vue';
import { useOutboxStore } from '../stores/outboxStore';

const outbox = useOutboxStore();

onMounted(() => {
  void outbox.refresh();
});
</script>

<template>
  <div class="card stack-md">
    <div class="row-wrap" style="justify-content: space-between">
      <div>
        <h1 style="margin: 0; font-size: 1.3rem">Antrean Offline (IndexedDB Outbox)</h1>
        <div class="muted" style="font-size: 0.9rem">
          Status jaringan: <strong>{{ outbox.isOnline ? 'Online' : 'Offline' }}</strong> ·
          {{ outbox.pendingCount }} item dalam antrean.
        </div>
      </div>

      <button
        type="button"
        class="btn btn-primary"
        :disabled="!outbox.isOnline || outbox.isSyncing || outbox.pendingCount === 0"
        @click="outbox.syncNow(true)"
      >
        {{ outbox.isSyncing ? 'Mengirim...' : 'Kirim Sekarang' }}
      </button>
    </div>

    <div v-if="outbox.lastSummary" class="alert alert-good">
      Hasil sinkronisasi terakhir: {{ outbox.lastSummary.synced }} terkirim,
      {{ outbox.lastSummary.reconciled }} duplikat terekonsiliasi aman,
      {{ outbox.lastSummary.failed }} gagal validasi.
    </div>

    <div v-if="outbox.entries.length === 0" class="muted">
      Tidak ada transaksi tertunda di perangkat ini.
    </div>

    <div class="stack-sm">
      <div
        v-for="entry in outbox.entries"
        :key="entry.txnId"
        class="card row-wrap"
        style="justify-content: space-between"
      >
        <div class="stack-sm">
          <div class="row-wrap">
            <span class="mono" style="font-weight: 700">{{ entry.action }}</span>
            <span
              class="badge"
              :class="entry.status === 'failed' ? 'badge-bad' : 'badge-low'"
            >
              {{ entry.status }} (percobaan {{ entry.attempts }})
            </span>
          </div>
          <strong>{{ entry.label }}</strong>
          <div class="mono muted" style="font-size: 0.82rem">
            Txn ID: {{ entry.txnId }} · Dibuat: {{ entry.createdAt }}
          </div>
          <div v-if="entry.lastError" class="alert alert-error" style="padding: 6px 10px">
            {{ entry.lastError }}
          </div>
        </div>

        <button
          type="button"
          class="btn btn-danger"
          @click="outbox.removeEntry(entry.txnId)"
        >
          Hapus
        </button>
      </div>
    </div>
  </div>
</template>
