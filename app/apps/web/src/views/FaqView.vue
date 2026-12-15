<script setup lang="ts">
import { FaqSearchResult, ProcurementItem } from '@app/shared/browser';
import { computed, onMounted, ref } from 'vue';
import { httpClient } from '../api/httpClient';
import { buildProcurementCsv, downloadCsvFile } from '../domain/sanitizeCsv';

const query = ref('');
const filterBangunan = ref('');
const filterStatusPo = ref('');
const loading = ref(false);
const errorMsg = ref<string | null>(null);
const result = ref<FaqSearchResult>({
  query: '',
  sop: [],
  procurement: [],
  totalProcurement: 0
});

async function runSearch(): Promise<void> {
  loading.value = true;
  errorMsg.value = null;
  try {
    const res = await httpClient.searchFaq(query.value.trim(), 100);
    if (res.ok && res.data) {
      result.value = res.data;
    } else {
      errorMsg.value = res.error?.message ?? 'Gagal memuat data FAQ & Pengadaan.';
    }
  } finally {
    loading.value = false;
  }
}

const buildingOptions = computed(() => {
  const set = new Set<string>();
  for (const row of result.value.procurement) {
    if (row.bangunan) set.add(row.bangunan);
  }
  return Array.from(set).sort();
});

const statusPoOptions = computed(() => {
  const set = new Set<string>();
  for (const row of result.value.procurement) {
    if (row.statusPo) set.add(row.statusPo);
  }
  return Array.from(set).sort();
});

const filteredProcurement = computed<ProcurementItem[]>(() =>
  result.value.procurement.filter((row) => {
    if (filterBangunan.value && row.bangunan !== filterBangunan.value) return false;
    if (filterStatusPo.value && row.statusPo !== filterStatusPo.value) return false;
    return true;
  })
);

function statusBadgeClass(value: string): string {
  const upper = value.trim().toUpperCase();
  if (upper.includes('SUDAH PO') || upper === 'CLOSE' || upper.includes('DATANG SEMUA')) {
    return 'badge-good';
  }
  if (upper.includes('BELUM')) {
    return 'badge-bad';
  }
  return 'badge-neutral';
}

function exportCsv(): void {
  const csv = buildProcurementCsv(filteredProcurement.value);
  downloadCsvFile(`pengadaan-material-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

onMounted(() => {
  void runSearch();
});
</script>

<template>
  <div class="stack-md">
    <section class="card stack-md">
      <div class="row-wrap" style="justify-content: space-between">
        <div>
          <h1 style="margin: 0; font-size: 1.3rem">FAQ SOP &amp; Pelacakan Pengadaan Material</h1>
          <div class="muted" style="font-size: 0.88rem">
            Basis data terpadu (sama dengan perintah WhatsApp <span class="mono">!faq</span>):
            {{ result.sop.length }} panduan SOP · {{ result.totalProcurement }} item BOM/PR/PO tersimpan
          </div>
        </div>

        <button
          v-if="filteredProcurement.length > 0"
          type="button"
          class="btn"
          @click="exportCsv"
        >
          Ekspor CSV Pengadaan
        </button>
      </div>

      <form class="row-wrap" @submit.prevent="runSearch">
        <input
          id="faq-search-input"
          v-model="query"
          class="input input-find"
          style="flex: 2; min-width: 220px"
          placeholder="Cari SOP atau material PR/PO (mis. lapor, 4 way dos, NYY, Asrama)..."
          aria-label="Cari FAQ & Pengadaan"
        />
        <button type="submit" class="btn btn-primary" :disabled="loading">
          {{ loading ? 'Mencari...' : 'Cari' }}
        </button>
      </form>

      <div v-if="result.procurement.length > 0" class="row-wrap">
        <select v-model="filterBangunan" class="select" style="max-width: 220px" aria-label="Filter Bangunan">
          <option value="">Semua Bangunan</option>
          <option v-for="b in buildingOptions" :key="b" :value="b">{{ b }}</option>
        </select>
        <select v-model="filterStatusPo" class="select" style="max-width: 200px" aria-label="Filter Status PO">
          <option value="">Semua Status PO</option>
          <option v-for="s in statusPoOptions" :key="s" :value="s">{{ s }}</option>
        </select>
      </div>

      <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>
    </section>

    <section class="card stack-md">
      <h2 style="margin: 0; font-size: 1.15rem">Panduan SOP Operasional ({{ result.sop.length }})</h2>
      <div v-if="result.sop.length === 0" class="muted">
        Tidak ada panduan SOP yang cocok dengan pencarian Anda.
      </div>
      <div class="stack-sm">
        <article
          v-for="item in result.sop"
          :key="item.id"
          class="card stack-sm"
          style="background: var(--bg-canvas)"
        >
          <strong>{{ item.question }}</strong>
          <div style="white-space: pre-line">{{ item.answer }}</div>
        </article>
      </div>
    </section>

    <section class="card stack-md">
      <h2 style="margin: 0; font-size: 1.15rem">
        Status Pengadaan Material / PR &amp; PO ({{ filteredProcurement.length }})
      </h2>

      <div v-if="filteredProcurement.length === 0" class="muted">
        Belum ada item pengadaan yang cocok atau tabel pengadaan belum diimpor oleh Admin.
      </div>

      <div v-else class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Kode Material</th>
              <th>Bangunan</th>
              <th>Deskripsi &amp; Spesifikasi</th>
              <th>Qty BOM</th>
              <th>PR / PO</th>
              <th>Status PO</th>
              <th>Kedatangan</th>
              <th>Target ETA</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in filteredProcurement" :key="row.id">
              <td class="mono">{{ row.kodeMaterial || '-' }}</td>
              <td>{{ row.bangunan || '-' }}</td>
              <td>
                <strong>{{ row.description || '-' }}</strong>
                <div v-if="row.specTech && row.specTech !== row.description" class="muted" style="font-size: 0.84rem">
                  {{ row.specTech }}
                </div>
              </td>
              <td>{{ row.qtyBom !== null ? `${row.qtyBom} ${row.unit}` : '-' }}</td>
              <td class="mono" style="font-size: 0.82rem">
                PR: {{ row.nomorPr || '-' }}<br />
                PO: {{ row.nomorPo || '-' }}
              </td>
              <td>
                <span class="badge" :class="statusBadgeClass(row.statusPo)">
                  {{ row.statusPo || '-' }}
                </span>
              </td>
              <td>
                <span class="badge" :class="statusBadgeClass(row.statusKedatangan)">
                  {{ row.statusKedatangan || '-' }}
                </span>
              </td>
              <td>{{ row.targetEta || row.etaPo || '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
