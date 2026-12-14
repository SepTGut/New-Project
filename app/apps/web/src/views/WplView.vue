<script setup lang="ts">
import { onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { useAuthStore } from '../stores/authStore';
import { useWplStore } from '../stores/wplStore';

const auth = useAuthStore();
const wplStore = useWplStore();

async function refresh(): Promise<void> {
  await Promise.all([wplStore.loadOpenJobs(true), wplStore.loadRecentReports('', 30)]);
}

onMounted(() => {
  void refresh();
});
</script>

<template>
  <div class="stack-md">
    <div class="card stack-md">
      <div class="row-wrap" style="justify-content: space-between">
        <div>
          <h1 style="margin: 0; font-size: 1.3rem">Pekerjaan WPL Terbuka</h1>
          <div class="muted" style="font-size: 0.88rem">
            Daftar pekerjaan aktif dari tab <span class="mono">_Pekerjaan</span>.
          </div>
        </div>

        <div class="row-wrap">
          <RouterLink v-if="auth.canWriteWpl" to="/wpl/lapor" class="btn btn-primary">
            + Lapor Pekerjaan Baru
          </RouterLink>
          <RouterLink to="/wpl/rekap" class="btn">Rekap Gedung</RouterLink>
          <button type="button" class="btn" :disabled="wplStore.loading" @click="refresh">
            Muat Ulang
          </button>
        </div>
      </div>

      <div v-if="wplStore.error" class="alert alert-error">{{ wplStore.error }}</div>

      <div v-if="wplStore.openJobs.length === 0 && !wplStore.loading" class="muted">
        Belum ada pekerjaan terbuka saat ini.
      </div>

      <div class="grid-cards">
        <article
          v-for="job in wplStore.openJobs"
          :key="job.idPekerjaan"
          class="card stack-sm"
        >
          <div class="row-wrap" style="justify-content: space-between">
            <span class="mono" style="font-weight: 700">{{ job.idPekerjaan }}</span>
            <span class="badge badge-low">{{ job.status }} · {{ job.progres ?? 0 }}%</span>
          </div>
          <strong>{{ job.pekerjaan }}</strong>
          <div class="muted" style="font-size: 0.9rem">
            {{ job.bangunan }} · {{ job.job }} · [{{ job.lokasi }}]
          </div>
          <div class="muted" style="font-size: 0.85rem">
            {{ job.totalLaporan }} laporan · Oleh {{ job.dibuatOleh }}
          </div>
          <div v-if="auth.canWriteWpl" style="margin-top: auto; padding-top: 6px">
            <RouterLink
              :to="{ name: 'wpl-lapor', query: { job: job.idPekerjaan } }"
              class="btn btn-primary"
              style="width: 100%"
            >
              Lanjutkan
            </RouterLink>
          </div>
        </article>
      </div>
    </div>

    <div class="card stack-md">
      <h2 style="margin: 0; font-size: 1.15rem">Laporan Terbaru</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>ID Kerja</th>
              <th>Lokasi</th>
              <th>Pekerjaan</th>
              <th>Progres</th>
              <th>Teknisi</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="rep in wplStore.recentReports"
              :key="`${rep.idLaporan}-${rep.lokasi}`"
            >
              <td class="mono">#{{ rep.idLaporan }}</td>
              <td class="mono">{{ rep.idPekerjaan || '-' }}</td>
              <td>
                <strong>{{ rep.bangunan }}</strong>
                <div class="muted" style="font-size: 0.85rem">{{ rep.job }} · {{ rep.lokasi }}</div>
              </td>
              <td>{{ rep.pekerjaan }}</td>
              <td>
                <span class="badge" :class="rep.jobStatus === 'Selesai' ? 'badge-good' : 'badge-low'">
                  {{ rep.progres ?? 0 }}% ({{ rep.jobStatus }})
                </span>
              </td>
              <td>{{ rep.user }} {{ rep.astatus }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
