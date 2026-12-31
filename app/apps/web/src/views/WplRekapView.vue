<script setup lang="ts">
import { formatProgress } from '@app/shared/browser';
import { onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { buildWplRekapCsv, downloadCsvFile } from '../domain/sanitizeCsv';
import { useWplStore } from '../stores/wplStore';

const wplStore = useWplStore();

function exportCsv(): void {
  const csv = buildWplRekapCsv(wplStore.rekap);
  downloadCsvFile(`rekap-wpl-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

onMounted(() => {
  void wplStore.loadRekap();
});
</script>

<template>
  <section class="card stack-md">
    <div class="page-header">
      <div>
        <h1 class="page-title">Rekap Progres WPL per Gedung</h1>
        <p class="page-subtitle">Ringkasan jumlah titik master, total laporan, dan rata-rata capaian progres.</p>
      </div>
      <div class="row-wrap">
        <button type="button" class="btn" @click="exportCsv">Ekspor CSV</button>
        <button
          type="button"
          class="btn"
          :disabled="wplStore.loading"
          @click="wplStore.loadRekap()"
        >
          Muat Ulang
        </button>
        <RouterLink to="/wpl" class="btn btn-primary">Kembali</RouterLink>
      </div>
    </div>

    <div v-if="wplStore.error" class="alert alert-error">{{ wplStore.error }}</div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Gedung / Workshop</th>
            <th>Total Titik</th>
            <th>Titik Dilaporkan</th>
            <th>Total Laporan</th>
            <th>Rata-Rata Laporan</th>
            <th>Latest Progres Avg</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in wplStore.rekap" :key="row.gedung">
            <td><strong>{{ row.gedung }}</strong></td>
            <td>{{ row.totalTitik }}</td>
            <td>{{ row.titikDilaporkan }}</td>
            <td>{{ row.laporan }}</td>
            <td>{{ formatProgress(row.rataRataProgres) }}</td>
            <td>
              <span class="badge badge-good">{{ formatProgress(row.latestProgresAvg) }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
