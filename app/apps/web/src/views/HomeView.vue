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

    <section class="dashboard-hero">
      <div>
        <h1 class="dashboard-hero-title">Halo, {{ auth.user?.displayName }}</h1>
        <p class="dashboard-hero-sub">
          Role: <strong>{{ auth.user?.role }}</strong> · Mode jaringan:
          <strong>{{ outbox.isOnline ? 'Terhubung (Online)' : 'Mode Offline PWA' }}</strong>
        </p>
      </div>

      <div class="row-wrap">
        <RouterLink v-if="auth.canWriteWpl" to="/wpl/lapor" class="hero-btn-primary">
          + Lapor Progres WPL
        </RouterLink>
        <RouterLink v-if="auth.canReadOpname" to="/opname" class="hero-btn-secondary">
          Buka Stock Opname
        </RouterLink>
      </div>
    </section>

    <section class="kpi-grid" aria-label="Ringkasan Status">
      <div class="kpi-card">
        <span class="kpi-label">Koneksi Sistem</span>
        <span class="kpi-value">{{ outbox.isOnline ? 'Terhubung' : 'Mode Offline' }}</span>
        <span class="kpi-meta">
          {{ outbox.isOnline ? 'API & Google Sheets siap sinkron' : 'Transaksi masuk antrean lokal' }}
        </span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Antrean Outbox</span>
        <span class="kpi-value">{{ outbox.pendingCount }} transaksi</span>
        <span class="kpi-meta">Penyimpanan aman IndexedDB perangkat</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Peran Aktif</span>
        <span class="kpi-value" style="text-transform: capitalize">{{ auth.user?.role || '-' }}</span>
        <span class="kpi-meta">
          {{ auth.canReadOpname ? 'Akses Opname & WPL aktif' : 'Akses WPL Progress aktif' }}
        </span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Dokumentasi</span>
        <span class="kpi-value">5 Video HD</span>
        <span class="kpi-meta">
          <RouterLink to="/panduan" style="font-weight: 600">Buka Panduan Lengkap →</RouterLink>
        </span>
      </div>
    </section>

    <div class="dashboard-main-grid">
      <section class="card stack-md">
        <div class="page-header">
          <div>
            <h2 style="margin: 0; font-size: 1.15rem">Modul Operasional</h2>
            <p class="page-subtitle">Pilih alur kerja harian gudang atau progres pekerjaan.</p>
          </div>
        </div>

        <div class="module-grid">
          <RouterLink v-if="auth.canReadOpname" to="/opname" class="module-card">
            <div class="module-card-head">
              <span class="module-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                  <path d="m3.3 7 8.7 5 8.7-5" />
                  <path d="M12 22V12" />
                </svg>
              </span>
              <span class="muted" aria-hidden="true">→</span>
            </div>
            <strong style="font-size: 1.05rem">Stock Opname</strong>
            <span class="muted" style="font-size: 0.9rem">
              Cari material, scan barcode kamera, dan hitung fisik stok.
            </span>
          </RouterLink>

          <RouterLink to="/wpl/lapor" class="module-card">
            <div class="module-card-head">
              <span class="module-icon module-icon--accent" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </span>
              <span class="muted" aria-hidden="true">→</span>
            </div>
            <strong style="font-size: 1.05rem">Lapor Progres WPL</strong>
            <span class="muted" style="font-size: 0.9rem">
              Catat progres pekerjaan baru atau lanjutkan WI-xxxx + foto bukti.
            </span>
          </RouterLink>

          <RouterLink to="/wpl" class="module-card">
            <div class="module-card-head">
              <span class="module-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M9 11l3 3L22 4" />
                  <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
              </span>
              <span class="muted" aria-hidden="true">→</span>
            </div>
            <strong style="font-size: 1.05rem">Pekerjaan Terbuka</strong>
            <span class="muted" style="font-size: 0.9rem">
              Lihat daftar pekerjaan InProgress &amp; laporan terakhir.
            </span>
          </RouterLink>

          <RouterLink to="/wpl/rekap" class="module-card">
            <div class="module-card-head">
              <span class="module-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="18" y1="20" x2="18" y2="10" />
                  <line x1="12" y1="20" x2="12" y2="4" />
                  <line x1="6" y1="20" x2="6" y2="14" />
                </svg>
              </span>
              <span class="muted" aria-hidden="true">→</span>
            </div>
            <strong style="font-size: 1.05rem">Rekap per Gedung</strong>
            <span class="muted" style="font-size: 0.9rem">
              Ringkasan titik terlapor, rata-rata progres, dan ekspor CSV.
            </span>
          </RouterLink>

          <RouterLink
            to="/panduan"
            class="module-card"
            :class="{ 'module-card--wide': auth.canReadOpname }"
          >
            <div class="module-card-head">
              <span class="module-icon module-icon--accent" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polygon points="5 3 19 12 5 21 5 3" />
                </svg>
              </span>
              <span class="muted" aria-hidden="true">→</span>
            </div>
            <strong style="font-size: 1.05rem">Panduan &amp; Video</strong>
            <span class="muted" style="font-size: 0.9rem">
              Buka buku panduan sistem, 5 video tutorial HD, dan solusi kendala.
            </span>
          </RouterLink>
        </div>
      </section>

      <aside class="stack-md">
        <div v-if="auth.isAdmin && deepHealth" class="card stack-sm">
          <div class="row-wrap" style="justify-content: space-between">
            <h2 style="margin: 0; font-size: 1.05rem">Status Infrastruktur Sistem</h2>
          </div>

          <div class="status-list-row">
            <span>Database SQLite</span>
            <span class="badge" :class="deepHealth.sqlite.ok ? 'badge-good' : 'badge-bad'">
              {{ deepHealth.sqlite.ok ? 'OK' : 'Error' }}
            </span>
          </div>

          <div class="status-list-row">
            <span>Opname GAS</span>
            <span class="badge" :class="deepHealth.opname.ok ? 'badge-good' : 'badge-bad'">
              {{ deepHealth.opname.ok ? 'Terhubung' : 'Gangguan' }}
            </span>
          </div>

          <div class="status-list-row">
            <span>WPL GAS</span>
            <span class="badge" :class="deepHealth.wpl.ok ? 'badge-good' : 'badge-bad'">
              {{ deepHealth.wpl.ok ? 'Terhubung' : 'Gangguan' }}
            </span>
          </div>

          <div class="status-list-row">
            <span>WAHA Bot</span>
            <span class="badge" :class="deepHealth.waha.ok ? 'badge-good' : 'badge-low'">
              {{ deepHealth.waha.status }}
            </span>
          </div>

          <RouterLink to="/admin" class="btn" style="margin-top: 4px">
            Kelola di Panel Admin
          </RouterLink>
        </div>

        <div class="card stack-sm">
          <h2 style="margin: 0; font-size: 1.05rem">Pintasan Cepat</h2>
          <RouterLink v-if="auth.canReadOpname" to="/opname/print" class="shortcut-link">
            <span>Cetak Kartu Material A4</span>
            <span class="muted">→</span>
          </RouterLink>
          <RouterLink v-if="auth.canReadOpname" to="/opname/log" class="shortcut-link">
            <span>Riwayat Log Mutasi</span>
            <span class="muted">→</span>
          </RouterLink>
          <RouterLink to="/faq" class="shortcut-link">
            <span>Cari FAQ SOP &amp; Pengadaan</span>
            <span class="muted">→</span>
          </RouterLink>
          <RouterLink to="/outbox" class="shortcut-link">
            <span>Kelola Antrean Sinkronisasi</span>
            <span class="muted">→</span>
          </RouterLink>
        </div>
      </aside>
    </div>
  </div>
</template>
