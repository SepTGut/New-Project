<script setup lang="ts">
import { onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { useOpnameStore } from '../stores/opnameStore';

const opnameStore = useOpnameStore();

onMounted(() => {
  void opnameStore.loadLogs(150);
});
</script>

<template>
  <section class="card stack-md">
    <div class="page-header">
      <div>
        <h1 class="page-title">Riwayat Log Mutasi Opname</h1>
        <p class="page-subtitle">Menampilkan hingga 150 riwayat perubahan stok terbaru.</p>
      </div>
      <div class="row-wrap">
        <button
          type="button"
          class="btn"
          :disabled="opnameStore.loading"
          @click="opnameStore.loadLogs(150)"
        >
          Muat Ulang
        </button>
        <RouterLink to="/opname" class="btn btn-primary">Kembali ke Stok</RouterLink>
      </div>
    </div>

    <div v-if="opnameStore.error" class="alert alert-error">{{ opnameStore.error }}</div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Waktu</th>
            <th>ID</th>
            <th>Barang</th>
            <th>Perubahan</th>
            <th>Qty Akhir</th>
            <th>Petugas</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="entry in opnameStore.logs"
            :key="`${entry.rowIndex}-${entry.id}-${entry.changeUpdate}`"
          >
            <td class="mono">{{ entry.changeUpdate }}</td>
            <td class="mono">[{{ entry.id }}]</td>
            <td>
              <strong>{{ entry.spesification }}</strong>
              <div class="muted" style="font-size: 0.85rem">{{ entry.lokasi }}</div>
            </td>
            <td>{{ entry.change }}</td>
            <td>{{ entry.qty ?? '-' }} {{ entry.uom }}</td>
            <td>{{ entry.by }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
