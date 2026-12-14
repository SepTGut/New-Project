<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { DeepHealthData, httpClient } from '../api/httpClient';
import { useAuthStore } from '../stores/authStore';
import { useOutboxStore } from '../stores/outboxStore';

const auth = useAuthStore();
const outbox = useOutboxStore();
const deepHealth = ref<DeepHealthData | null>(null);

onMounted(async () => {
  await outbox.refresh();
  if (auth.isAdmin && outbox.isOnline) {
    const res = await httpClient.getDeepHealth();
    if (res.ok && res.data) {
      deepHealth.value = res.data;
    }
  }
});
</script>

<template>
  <div class="stack-md">
    <div v-if="outbox.pendingCount > 0" class="card alert-warn">
      <div class="row-wrap" style="justify-content: space-between">
        <div>
          <strong>{{ outbox.pendingCount }} transaksi di Antrean Offline (IndexedDB)</strong>
          <div style="font-size: 0.9rem">
            Transaksi tetap aman dan otomatis dikirim ulang saat koneksi online.
          </div>
        </div>
        <div class="row-wrap">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!outbox.isOnline || outbox.isSyncing"
            @click="outbox.syncNow(true)"
          >
            {{ outbox.isSyncing ? 'Mengirim...' : 'Kirim Sekarang' }}
          </button>
          <RouterLink to="/outbox" class="btn">Lihat Antrean</RouterLink>
        </div>
      </div>
    </div>

    <div class="card stack-md">
      <div>
        <h1 style="margin: 0 0 4px; font-size: 1.35rem">
          Halo, {{ auth.user?.displayName }}
        </h1>
        <p class="muted" style="margin: 0">
          Role: <strong>{{ auth.user?.role }}</strong> · Mode jaringan:
          <strong>{{ outbox.isOnline ? 'Terhubung (Online)' : 'Mode Offline PWA' }}</strong>
        </p>
      </div>

      <div class="grid-cards">
        <RouterLink v-if="auth.canReadOpname" to="/opname" class="card stack-sm">
          <strong style="font-size: 1.05rem">Stock Opname</strong>
          <span class="muted">Cari material, scan barcode kamera, dan hitung fisik stok.</span>
        </RouterLink>

        <RouterLink to="/wpl/lapor" class="card stack-sm">
          <strong style="font-size: 1.05rem">Lapor Progres WPL</strong>
          <span class="muted">Catat progres pekerjaan baru atau lanjutkan WI-xxxx + foto bukti.</span>
        </RouterLink>

        <RouterLink to="/wpl" class="card stack-sm">
          <strong style="font-size: 1.05rem">Pekerjaan Terbuka</strong>
          <span class="muted">Lihat daftar pekerjaan InProgress &amp; laporan terakhir.</span>
        </RouterLink>

        <RouterLink to="/wpl/rekap" class="card stack-sm">
          <strong style="font-size: 1.05rem">Rekap per Gedung</strong>
          <span class="muted">Ringkasan titik terlapor, rata-rata progres, dan ekspor CSV.</span>
        </RouterLink>
      </div>
    </div>

    <div v-if="auth.isAdmin && deepHealth" class="card stack-sm">
      <h2 style="margin: 0; font-size: 1.05rem">Status Infrastruktur Sistem</h2>
      <div class="row-wrap">
        <span class="badge" :class="deepHealth.sqlite.ok ? 'badge-good' : 'badge-bad'">
          SQLite: {{ deepHealth.sqlite.ok ? 'OK' : 'Error' }}
        </span>
        <span class="badge" :class="deepHealth.opname.ok ? 'badge-good' : 'badge-bad'">
          Opname GAS: {{ deepHealth.opname.ok ? 'Terhubung' : 'Gangguan' }}
        </span>
        <span class="badge" :class="deepHealth.wpl.ok ? 'badge-good' : 'badge-bad'">
          WPL GAS: {{ deepHealth.wpl.ok ? 'Terhubung' : 'Gangguan' }}
        </span>
        <span class="badge" :class="deepHealth.waha.ok ? 'badge-good' : 'badge-low'">
          WAHA Bot: {{ deepHealth.waha.status }}
        </span>
      </div>
    </div>
  </div>
</template>
