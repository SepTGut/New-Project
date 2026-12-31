<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { compressBrowserPhoto } from '../domain/compressPhoto';
import { useAuthStore } from '../stores/authStore';
import { useOpnameStore } from '../stores/opnameStore';

const auth = useAuthStore();
const opnameStore = useOpnameStore();
const router = useRouter();

const lokasi = ref('');
const spesification = ref('');
const kodeMaterial = ref('-');
const qty = ref('0');
const uom = ref('Pcs');
const description = ref('');
const kioskOperator = ref('');
const photoDataUrl = ref<string | undefined>(undefined);
const previewUrl = ref<string | null>(null);
const photoInfo = ref('');
const submitting = ref(false);
const errorMsg = ref<string | null>(null);
const successMsg = ref<string | null>(null);

function revokePreview(): void {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = null;
  }
}

onBeforeUnmount(() => {
  revokePreview();
});

async function onFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  revokePreview();
  photoDataUrl.value = undefined;
  photoInfo.value = '';
  if (!file) return;

  previewUrl.value = URL.createObjectURL(file);
  try {
    const compressed = await compressBrowserPhoto(file);
    photoDataUrl.value = compressed.dataUrl;
    photoInfo.value = `Terkompresi (${Math.round(compressed.sizeBytes / 1024)} KB)`;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : 'Gagal memproses foto.';
  }
}

async function handleSubmit(): Promise<void> {
  errorMsg.value = null;
  successMsg.value = null;

  const qtyNum = Number(qty.value);
  if (!lokasi.value.trim() || !spesification.value.trim()) {
    errorMsg.value = 'Lokasi dan Spesifikasi barang wajib diisi.';
    return;
  }
  if (!Number.isFinite(qtyNum) || qtyNum < 0) {
    errorMsg.value = 'Qty awal wajib angka >= 0.';
    return;
  }

  submitting.value = true;
  try {
    const res = await opnameStore.createItem({
      lokasi: lokasi.value.trim(),
      spesification: spesification.value.trim(),
      kodeMaterial: kodeMaterial.value.trim() || '-',
      qty: qtyNum,
      uom: uom.value.trim() || 'Pcs',
      description: description.value.trim() || undefined,
      photo: photoDataUrl.value,
      operatorName: auth.user?.isSharedKiosk ? kioskOperator.value.trim() || undefined : undefined
    });

    if (res.ok) {
      successMsg.value = res.queued
        ? `Item baru masuk ke Antrean Offline (${res.txnId}).`
        : `Item [${res.result?.item.id}] berhasil ditambahkan ke OpName Sheet!`;
      setTimeout(() => {
        void router.push({ name: 'opname' });
      }, 900);
      return;
    }
    errorMsg.value = res.error ?? 'Gagal menambah item baru.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="card stack-md" style="max-width: 640px; margin: 0 auto">
    <div class="row-wrap" style="justify-content: space-between">
      <h1 style="margin: 0; font-size: 1.3rem">Registrasi Item Stock Opname Baru</h1>
      <RouterLink to="/opname" class="btn">Kembali</RouterLink>
    </div>

    <form class="stack-md" @submit.prevent="handleSubmit">
      <div v-if="auth.user?.isSharedKiosk" class="field">
        <label class="field-label" for="new-kiosk-op">Nama Operator (Kiosk)</label>
        <input id="new-kiosk-op" v-model="kioskOperator" class="input" />
      </div>

      <div class="field">
        <label class="field-label" for="new-lokasi">Lokasi / Rak *</label>
        <input id="new-lokasi" v-model="lokasi" class="input" placeholder="Mis. R-A2" required />
      </div>

      <div class="field">
        <label class="field-label" for="new-spec">Spesifikasi / Nama Barang *</label>
        <input
          id="new-spec"
          v-model="spesification"
          class="input"
          placeholder="Mis. MCB ABB S201 MT C16"
          required
        />
      </div>

      <div class="row-wrap">
        <div class="field" style="flex: 1; min-width: 180px">
          <label class="field-label" for="new-kode">Kode Material</label>
          <input id="new-kode" v-model="kodeMaterial" class="input" placeholder="-" />
        </div>

        <div class="field" style="flex: 1; min-width: 120px">
          <label class="field-label" for="new-qty">Qty Awal *</label>
          <input id="new-qty" v-model="qty" type="number" min="0" step="any" class="input" required />
        </div>

        <div class="field" style="flex: 1; min-width: 120px">
          <label class="field-label" for="new-uom">Satuan / UoM</label>
          <input id="new-uom" v-model="uom" class="input" placeholder="Pcs" />
        </div>
      </div>

      <div class="field">
        <label class="field-label" for="new-desc">Keterangan (opsional)</label>
        <textarea id="new-desc" v-model="description" class="textarea" />
      </div>

      <div class="field">
        <label class="field-label" for="new-photo">Foto Barang (opsional)</label>
        <input id="new-photo" type="file" accept="image/*" capture="environment" @change="onFileSelected" />
        <div v-if="photoInfo" class="muted" style="font-size: 0.85rem">{{ photoInfo }}</div>
        <img v-if="previewUrl" :src="previewUrl" alt="Pratinjau item baru" class="preview-img" />
      </div>

      <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>
      <div v-if="successMsg" class="alert alert-good">{{ successMsg }}</div>

      <button type="submit" class="btn btn-primary" :disabled="submitting">
        {{ submitting ? 'Menyimpan...' : 'Daftarkan Item' }}
      </button>
    </form>
  </div>
</template>
