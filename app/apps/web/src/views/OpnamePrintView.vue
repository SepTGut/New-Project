<script setup lang="ts">
import {
  Code128SvgData,
  OpnameItem,
  encodeCode128,
  normalizeTCardPages,
  parsePrintRange
} from '@app/shared/browser';
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useOpnameStore } from '../stores/opnameStore';

interface RenderTCard {
  slotKey: string;
  isBlank: boolean;
  item: OpnameItem | null;
  barcodeText: string;
  barcode: Code128SvgData;
}

const route = useRoute();
const opnameStore = useOpnameStore();

const rangeInput = ref('');
const barcodeMode = ref<'id' | 'kode'>('id');
const appendBlankSheet = ref(false);
const ledgerRows = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

onMounted(() => {
  const qIds = typeof route.query.ids === 'string' ? route.query.ids.trim() : '';
  if (qIds) {
    rangeInput.value = qIds;
  }
  if (opnameStore.items.length === 0) {
    void opnameStore.loadItems('');
  }
});

const selectedItems = computed<OpnameItem[]>(() => {
  const all = opnameStore.items;
  if (all.length === 0) return [];

  const rawRange = rangeInput.value.trim();
  if (!rawRange) {
    return all;
  }

  // Support selecting either by numeric ordinal (`1-4`) or comma-separated IDs (`00001,00004`)
  const rawTokens = rawRange.split(/[,;\s]+/).filter(Boolean);
  const byIdMatches = all.filter((item) => rawTokens.includes(item.id));
  if (byIdMatches.length > 0 && rawTokens.every((t) => /^\d{5}$/.test(t))) {
    return byIdMatches;
  }

  const ordinals = parsePrintRange(rawRange, all.length);
  const picked: OpnameItem[] = [];
  for (const ord of ordinals) {
    const byNo = all.find((item) => Number(item.no) === ord);
    const hit = byNo ?? all[ord - 1];
    if (hit && !picked.some((p) => p.id === hit.id)) {
      picked.push(hit);
    }
  }
  return picked;
});

function buildCardData(item: OpnameItem | null, slotKey: string): RenderTCard {
  if (!item) {
    return {
      slotKey,
      isBlank: true,
      item: null,
      barcodeText: '',
      barcode: encodeCode128('-', { quietZoneModules: 8, moduleWidth: 1, height: 34 })
    };
  }

  const preferKode =
    barcodeMode.value === 'kode' && item.kodeMaterial.trim() !== '' && item.kodeMaterial.trim() !== '-';
  const barcodeText = preferKode ? item.kodeMaterial.trim() : item.id;
  return {
    slotKey,
    isBlank: false,
    item,
    barcodeText,
    barcode: encodeCode128(barcodeText, { quietZoneModules: 8, moduleWidth: 1, height: 34 })
  };
}

const a4Pages = computed(() => {
  const chunked = normalizeTCardPages(selectedItems.value, 4);
  if (appendBlankSheet.value || (chunked.length === 0 && !opnameStore.loading)) {
    chunked.push([null, null, null, null]);
  }
  return chunked.map((rawSlots, pageIdx) => ({
    pageKey: `a4-${pageIdx + 1}`,
    slots: rawSlots.map((item, slotIdx) =>
      buildCardData(item, `a4-${pageIdx + 1}-slot-${slotIdx + 1}-${item ? item.id : 'blank'}`)
    )
  }));
});

function triggerPrint(): void {
  window.print();
}
</script>

<template>
  <div class="stack-md">
    <section class="card stack-md no-print">
      <div class="row-wrap" style="justify-content: space-between">
        <div>
          <h1 style="margin: 0; font-size: 1.3rem">Cetak Kartu Stok Material A4 (4 / Lembar)</h1>
          <div class="muted" style="font-size: 0.9rem">
            Barcode Code128 dibuat langsung secara offline tanpa CDN eksternal (siap dipindai scanner PWA &amp; Bot WA).
          </div>
        </div>

        <div class="row-wrap">
          <RouterLink to="/opname" class="btn">Kembali ke Stock Opname</RouterLink>
          <button type="button" class="btn btn-primary" @click="triggerPrint">
            Cetak / Simpan PDF A4
          </button>
        </div>
      </div>

      <div class="row-wrap">
        <div class="field" style="flex: 2; min-width: 240px">
          <label class="field-label" for="print-range-input">
            Rentang Nomor Urut atau ID 5-Digit (kosongkan = semua item)
          </label>
          <input
            id="print-range-input"
            v-model="rangeInput"
            class="input"
            placeholder="Mis. 1-4 atau 1, 3, 7 (kosong = seluruh item)"
          />
        </div>

        <div class="field" style="flex: 1; min-width: 200px">
          <label class="field-label" for="print-barcode-mode">Isi Barcode Code128</label>
          <select id="print-barcode-mode" v-model="barcodeMode" class="select">
            <option value="id">ID 5-Digit Kanonik (Disarankan)</option>
            <option value="kode">Kode Material (fallback ke ID jika '-')</option>
          </select>
        </div>
      </div>

      <div class="row-wrap" style="justify-content: space-between">
        <label class="row-wrap" style="cursor: pointer">
          <input v-model="appendBlankSheet" type="checkbox" />
          <span>Tambahkan 1 lembar kartu kosong tambahan (4 slot T-Card)</span>
        </label>

        <div class="row-wrap">
          <span class="badge badge-neutral">{{ selectedItems.length }} item terpilih</span>
          <span class="badge badge-good">{{ a4Pages.length }} halaman A4</span>
        </div>
      </div>
    </section>

    <div v-if="opnameStore.loading" class="card no-print">Memuat daftar item...</div>

    <div class="tcard-pages">
      <section
        v-for="page in a4Pages"
        :key="page.pageKey"
        class="tcard-a4-sheet"
      >
        <article
          v-for="card in page.slots"
          :key="card.slotKey"
          class="tcard-card"
          :class="{ 'tcard-blank': card.isBlank }"
        >
          <header class="tcard-header">
            <svg
              class="tcard-logo"
              viewBox="0 0 120 44"
              width="96"
              height="35"
              role="img"
              aria-label="Opname T-Card"
            >
              <rect width="120" height="44" rx="4" fill="#1B3A4B" />
              <text
                x="60"
                y="21"
                text-anchor="middle"
                fill="#FFFFFF"
                font-size="11"
                font-weight="800"
                font-family="sans-serif"
              >
                OPNAME
              </text>
              <text
                x="60"
                y="34"
                text-anchor="middle"
                fill="#E8DFCA"
                font-size="7"
                font-weight="700"
                font-family="sans-serif"
              >
                T-CARD GUDANG
              </text>
            </svg>

            <div class="tcard-hole" aria-hidden="true">
              <div class="tcard-hole-circle" />
              <span>HOLE</span>
            </div>

            <div class="tcard-barcode-box">
              <template v-if="!card.isBlank">
                <svg
                  class="tcard-barcode-svg"
                  :viewBox="`0 0 ${card.barcode.totalWidth} ${card.barcode.height}`"
                  preserveAspectRatio="none"
                  role="img"
                  :aria-label="`Barcode ${card.barcodeText}`"
                >
                  <rect width="100%" height="100%" fill="#FFFFFF" />
                  <rect
                    v-for="bar in card.barcode.bars"
                    :key="bar.x"
                    :x="bar.x"
                    y="0"
                    :width="bar.w"
                    :height="card.barcode.height"
                    fill="#000000"
                  />
                </svg>
                <div class="tcard-barcode-caption">{{ card.barcodeText }}</div>
              </template>
            </div>
          </header>

          <div class="tcard-title">KARTU STOK MATERIAL</div>

          <table class="tcard-meta">
            <tbody>
              <tr>
                <td class="tcard-lbl">ID / Kode</td>
                <td class="tcard-val">
                  {{ card.item ? `[${card.item.id}] ${card.item.kodeMaterial}` : '-' }}
                </td>
              </tr>
              <tr>
                <td class="tcard-lbl">Material</td>
                <td class="tcard-val">{{ card.item ? card.item.spesification : '' }}</td>
              </tr>
              <tr>
                <td class="tcard-lbl">Lokasi / Stok</td>
                <td class="tcard-val">
                  {{ card.item ? `${card.item.lokasi || '-'} · ${card.item.qty} ${card.item.uom}` : '' }}
                </td>
              </tr>
            </tbody>
          </table>

          <table class="tcard-ledger">
            <thead>
              <tr>
                <th class="col-no">No</th>
                <th class="col-date">Tanggal</th>
                <th class="col-move">Masuk/Keluar</th>
                <th class="col-sign">Paraf</th>
                <th class="col-qty">Sisa</th>
                <th class="col-note">Catatan</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="rowNo in ledgerRows" :key="rowNo">
                <td>{{ rowNo }}</td>
                <td />
                <td />
                <td />
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </article>
      </section>
    </div>
  </div>
</template>

<style scoped>
.tcard-pages {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}

.tcard-a4-sheet {
  width: 210mm;
  height: 297mm;
  background: #ffffff;
  color: #000000;
  padding: 6mm;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(2, 1fr);
  gap: 4mm;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.14);
  box-sizing: border-box;
  break-after: page;
}

.tcard-a4-sheet:last-child {
  break-after: auto;
}

.tcard-card {
  border: 1.5px solid #000000;
  padding: 3mm;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  color: #000000;
  overflow: hidden;
  box-sizing: border-box;
}

.tcard-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 2mm;
  height: 15mm;
}

.tcard-logo {
  width: 26mm;
  height: 10mm;
  flex-shrink: 0;
}

.tcard-hole {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: 5.5pt;
  font-weight: 700;
  color: #444444;
}

.tcard-hole-circle {
  width: 6mm;
  height: 6mm;
  border: 1.2px dashed #444444;
  border-radius: 50%;
  margin-bottom: 0.5mm;
}

.tcard-barcode-box {
  width: 34mm;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.tcard-barcode-svg {
  width: 100%;
  height: 10mm;
  display: block;
}

.tcard-barcode-caption {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 6.5pt;
  font-weight: 700;
  line-height: 1.1;
  margin-top: 0.5mm;
}

.tcard-title {
  text-align: center;
  font-size: 10.5pt;
  font-weight: 900;
  letter-spacing: 0.4px;
  border-top: 1px solid #000000;
  border-bottom: 1px solid #000000;
  padding: 1mm 0;
  margin: 1mm 0 1.5mm;
}

.tcard-meta {
  width: 100%;
  border-collapse: collapse;
  font-size: 7.5pt;
  margin-bottom: 1.5mm;
}

.tcard-meta td {
  padding: 0.5mm 1mm;
  vertical-align: top;
}

.tcard-lbl {
  width: 21mm;
  font-weight: 700;
  white-space: nowrap;
}

.tcard-val {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 700;
  word-break: break-word;
}

.tcard-ledger {
  width: 100%;
  border-collapse: collapse;
  border: 1.4px solid #000000;
  flex: 1;
}

.tcard-ledger th,
.tcard-ledger td {
  border: 1px solid #000000;
  font-size: 6pt;
  text-align: center;
  padding: 0 0.6mm;
  height: 4.5mm;
}

.tcard-ledger th {
  background: #e5e7eb;
  font-weight: 700;
}

.col-no { width: 6mm; }
.col-date { width: 14mm; }
.col-move { width: 17mm; }
.col-sign { width: 12mm; }
.col-qty { width: 13mm; }
.col-note { width: auto; }

@media (max-width: 820px) {
  .tcard-a4-sheet {
    width: 100%;
    height: auto;
    grid-template-columns: 1fr;
    grid-template-rows: auto;
  }
}

@page {
  size: A4 portrait;
  margin: 0;
}

@media print {
  .tcard-pages {
    gap: 0;
  }

  .tcard-a4-sheet {
    width: 210mm;
    height: 297mm;
    box-shadow: none;
    grid-template-columns: repeat(2, 1fr);
    grid-template-rows: repeat(2, 1fr);
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
}
</style>
