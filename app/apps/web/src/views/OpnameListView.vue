<script setup lang="ts">
import { OpnameItem } from '@app/shared/browser';
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import BarcodeScannerModal from '../components/BarcodeScannerModal.vue';
import CountModal from '../components/CountModal.vue';
import { buildOpnameCsv, downloadCsvFile } from '../domain/sanitizeCsv';
import { filterOpnameItems } from '../domain/searchOpname';
import { useAuthStore } from '../stores/authStore';
import { useOpnameStore } from '../stores/opnameStore';

type StatusFilter = 'all' | 'good' | 'low' | 'bad';

const auth = useAuthStore();
const opnameStore = useOpnameStore();

const searchQuery = ref('');
const statusFilter = ref<StatusFilter>('all');
const showScanner = ref(false);
const selectedItem = ref<OpnameItem | null>(null);
const bannerMessage = ref<string | null>(null);

const searchMatchedItems = computed(() =>
  filterOpnameItems(opnameStore.items, searchQuery.value)
);

const statusCounts = computed(() => {
  const counts = { all: searchMatchedItems.value.length, good: 0, low: 0, bad: 0 };
  for (const item of searchMatchedItems.value) {
    if (item.status === 'good') counts.good += 1;
    else if (item.status === 'low') counts.low += 1;
    else counts.bad += 1;
  }
  return counts;
});

const filteredItems = computed(() => {
  if (statusFilter.value === 'all') return searchMatchedItems.value;
  return searchMatchedItems.value.filter((item) => item.status === statusFilter.value);
});

function badgeClass(status: OpnameItem['status']): string {
  if (status === 'good') return 'badge-good';
  if (status === 'low') return 'badge-low';
  return 'badge-bad';
}

async function refreshItems(): Promise<void> {
  bannerMessage.value = null;
  await opnameStore.loadItems('');
}

function handleDecodedBarcode(code: string): void {
  showScanner.value = false;
  searchQuery.value = code;
  statusFilter.value = 'all';
  const matches = filterOpnameItems(opnameStore.items, code);
  if (matches.length === 1 && matches[0] && auth.canWriteOpname) {
    selectedItem.value = matches[0];
  }
}

function handleCountSaved(message: string): void {
  selectedItem.value = null;
  bannerMessage.value = message;
}

function exportCsv(): void {
  const csv = buildOpnameCsv(filteredItems.value);
  downloadCsvFile(`stock-opname-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

onMounted(() => {
  if (opnameStore.items.length === 0) {
    void refreshItems();
  }
});
</script>

<template>
  <div class="stack-md">
    <section class="card stack-md">
      <div class="page-header">
        <div>
          <h1 class="page-title">Stock Opname</h1>
          <p class="page-subtitle">
            Menampilkan {{ filteredItems.length }} dari {{ opnameStore.items.length }} item
            (sumber: {{ opnameStore.dataSource }})
          </p>
        </div>

        <div class="row-wrap">
          <RouterLink v-if="auth.canCreateOpname" to="/opname/new" class="btn btn-primary">
            + Item Baru
          </RouterLink>
          <RouterLink to="/opname/print" class="btn">Cetak Kartu A4</RouterLink>
          <RouterLink to="/opname/log" class="btn">Riwayat Log</RouterLink>
          <button type="button" class="btn" @click="exportCsv">Ekspor CSV</button>
        </div>
      </div>

      <div class="row-wrap">
        <input
          v-model="searchQuery"
          class="input input-find"
          style="flex: 1; min-width: 220px"
          placeholder="FIND: cari nama barang, rak, kode material, atau ID 5-digit..."
          aria-label="Cari Stock Opname"
        />
        <button type="button" class="btn btn-accent" @click="showScanner = true">
          Scan Kamera
        </button>
        <button type="button" class="btn" :disabled="opnameStore.loading" @click="refreshItems">
          {{ opnameStore.loading ? 'Memuat...' : 'Muat Ulang' }}
        </button>
      </div>

      <div v-if="opnameStore.items.length > 0" class="filter-pills" role="group" aria-label="Filter Status Stok">
        <button
          type="button"
          class="pill-btn"
          :class="{ 'is-active': statusFilter === 'all' }"
          @click="statusFilter = 'all'"
        >
          Semua ({{ statusCounts.all }})
        </button>
        <button
          type="button"
          class="pill-btn"
          :class="{ 'is-active': statusFilter === 'good' }"
          @click="statusFilter = 'good'"
        >
          Tersedia ({{ statusCounts.good }})
        </button>
        <button
          type="button"
          class="pill-btn"
          :class="{ 'is-active': statusFilter === 'low' }"
          @click="statusFilter = 'low'"
        >
          Menipis ({{ statusCounts.low }})
        </button>
        <button
          type="button"
          class="pill-btn"
          :class="{ 'is-active': statusFilter === 'bad' }"
          @click="statusFilter = 'bad'"
        >
          Habis / Kritis ({{ statusCounts.bad }})
        </button>
      </div>

      <div v-if="bannerMessage" class="alert alert-good">{{ bannerMessage }}</div>

      <div v-if="opnameStore.error" class="alert alert-error row-wrap" style="justify-content: space-between">
        <span>{{ opnameStore.error }}</span>
        <button type="button" class="btn" @click="refreshItems">Coba Lagi</button>
      </div>
    </section>

    <div v-if="filteredItems.length === 0 && !opnameStore.loading" class="card">
      <p class="muted" style="margin: 0">Tidak ada item yang cocok dengan pencarian Anda.</p>
    </div>

    <div class="grid-cards">
      <article
        v-for="item in filteredItems"
        :key="item.id"
        class="card stack-sm"
      >
        <div class="row-wrap" style="justify-content: space-between">
          <span class="mono muted" style="font-weight: 700">[{{ item.id }}]</span>
          <span class="badge" :class="badgeClass(item.status)">
            {{ item.statusLabel || item.status }}
          </span>
        </div>

        <strong style="font-size: 1.03rem">{{ item.spesification }}</strong>

        <div class="muted" style="font-size: 0.9rem">
          Rak: <strong>{{ item.lokasi }}</strong> · Kode: {{ item.kodeMaterial || '-' }}
        </div>

        <div class="opname-stock-box">
          <span class="muted" style="font-size: 0.86rem">Stok Saat Ini</span>
          <span style="font-size: 1.06rem">
            Stok: <strong>{{ item.qty }} {{ item.uom }}</strong>
          </span>
        </div>

        <div v-if="item.description" class="muted" style="font-size: 0.88rem">
          {{ item.description }}
        </div>

        <div class="muted" style="font-size: 0.82rem">
          Update: {{ item.latestUpdate || '-' }} · {{ item.by || '-' }}
        </div>

        <div v-if="auth.canWriteOpname" style="margin-top: auto; padding-top: 8px">
          <button
            type="button"
            class="btn btn-primary"
            style="width: 100%"
            @click="selectedItem = item"
          >
            Hitung / Mutasi
          </button>
        </div>
      </article>
    </div>

    <BarcodeScannerModal
      v-if="showScanner"
      @close="showScanner = false"
      @decoded="handleDecodedBarcode"
    />

    <CountModal
      v-if="selectedItem"
      :item="selectedItem"
      @close="selectedItem = null"
      @saved="handleCountSaved"
    />
  </div>
</template>
