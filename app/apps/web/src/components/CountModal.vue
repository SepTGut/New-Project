<script setup lang="ts">
import { OpnameItem, parseQuantityInput, previewMovement } from '@app/shared/browser';
import { computed, onBeforeUnmount, ref } from 'vue';
import { compressBrowserPhoto } from '../domain/compressPhoto';
import { useAuthStore } from '../stores/authStore';
import { useOpnameStore } from '../stores/opnameStore';

const props = defineProps<{
  item: OpnameItem;
}>();

const emit = defineEmits<{
  close: [];
  saved: [message: string];
}>();

const auth = useAuthStore();
const opnameStore = useOpnameStore();

const mode = ref<'ADD' | 'REMOVE' | 'SET'>('ADD');
const amount = ref('1');
const note = ref('');
const kioskOperator = ref('');
const photoDataUrl = ref<string | undefined>(undefined);
const previewObjectUrl = ref<string | null>(null);
const photoStatus = ref('');
const submitting = ref(false);
const errorMsg = ref<string | null>(null);

function revokeCurrentPreview(): void {
  if (previewObjectUrl.value) {
    URL.revokeObjectURL(previewObjectUrl.value);
    previewObjectUrl.value = null;
  }
}

onBeforeUnmount(() => {
  revokeCurrentPreview();
});

const rawQtyExpression = computed(() => {
  const val = amount.value.trim();
  if (!val) return '';
  if (mode.value === 'ADD') return `+${val.replace(/^\+/, '')}`;
  if (mode.value === 'REMOVE') return `-${val.replace(/^-/, '')}`;
  return val;
});

const preview = computed(() => {
  const parsed = parseQuantityInput(rawQtyExpression.value);
  if (!parsed.ok) {
    return { valid: false as const, error: parsed.error };
  }
  const outcome = previewMovement(props.item.qty, parsed);
  return { valid: true as const, outcome };
});

async function onFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  revokeCurrentPreview();
  photoDataUrl.value = undefined;
  photoStatus.value = '';
  if (!file) return;

  previewObjectUrl.value = URL.createObjectURL(file);
  try {
    const compressed = await compressBrowserPhoto(file);
    photoDataUrl.value = compressed.dataUrl;
    photoStatus.value = `Terkompresi (${Math.round(compressed.sizeBytes / 1024)} KB, ${compressed.width}×${compressed.height})`;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : 'Gagal memproses foto.';
  }
}

async function handleSubmit(): Promise<void> {
  errorMsg.value = null;
  if (!preview.value.valid) {
    errorMsg.value = preview.value.error;
    return;
  }

  submitting.value = true;
  try {
    const label = `${props.item.id} ${props.item.spesification} (${rawQtyExpression.value})`;
    const res = await opnameStore.submitMovement({
      id: props.item.id,
      qty: rawQtyExpression.value,
      note: note.value.trim() || undefined,
      photo: photoDataUrl.value,
      operatorName: auth.user?.isSharedKiosk ? kioskOperator.value.trim() || undefined : undefined,
      label
    });

    if (res.ok) {
      emit(
        'saved',
        res.queued
          ? `Tersimpan di Antrean Offline (${res.txnId}).`
          : `Stok [${props.item.id}] diperbarui menjadi ${res.result?.afterQty ?? preview.value.outcome.newQty} ${props.item.uom}.`
      );
      return;
    }
    errorMsg.value = res.error ?? 'Gagal menyimpan mutasi.';
  } finally {
    submitting.value = false;
  }
}

async function toggleBadFlag(): Promise<void> {
  errorMsg.value = null;
  submitting.value = true;
  try {
    const wantBad = props.item.status !== 'bad';
    const res = await opnameStore.setBadFlag({
      id: props.item.id,
      bad: wantBad,
      operatorName: auth.user?.isSharedKiosk ? kioskOperator.value.trim() || undefined : undefined
    });
    if (res.ok) {
      emit('saved', res.message ?? 'Status item diperbarui.');
      return;
    }
    errorMsg.value = res.error ?? 'Gagal mengubah status rusak.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Hitung Stock Opname">
    <div class="modal-panel stack-md">
      <div class="row-wrap" style="justify-content: space-between">
        <div>
          <span class="mono muted">[{{ item.id }}]</span>
          <h2 style="margin: 2px 0 0; font-size: 1.1rem">{{ item.spesification }}</h2>
          <div class="muted" style="font-size: 0.9rem">
            Rak: {{ item.lokasi }} · Stok saat ini: <strong>{{ item.qty }} {{ item.uom }}</strong>
          </div>
        </div>
        <button type="button" class="btn" @click="emit('close')">Tutup</button>
      </div>

      <div class="row-wrap">
        <button
          type="button"
          class="btn"
          :class="{ 'btn-primary': mode === 'ADD' }"
          @click="mode = 'ADD'"
        >
          + Masuk
        </button>
        <button
          type="button"
          class="btn"
          :class="{ 'btn-primary': mode === 'REMOVE' }"
          @click="mode = 'REMOVE'"
        >
          - Keluar
        </button>
        <button
          type="button"
          class="btn"
          :class="{ 'btn-primary': mode === 'SET' }"
          @click="mode = 'SET'"
        >
          = Hitung Fisik
        </button>
      </div>

      <div v-if="auth.user?.isSharedKiosk" class="field">
        <label class="field-label" for="kiosk-op">Nama Operator (Kiosk)</label>
        <input
          id="kiosk-op"
          v-model="kioskOperator"
          class="input"
          placeholder="Nama petugas yang sedang menghitung"
        />
      </div>

      <div class="field">
        <label class="field-label" for="qty-amount">
          {{ mode === 'ADD' ? 'Jumlah Masuk (+)' : mode === 'REMOVE' ? 'Jumlah Keluar (-)' : 'Total Stok Fisik (=)' }}
        </label>
        <input
          id="qty-amount"
          v-model="amount"
          class="input"
          inputmode="decimal"
          placeholder="Contoh: 5"
        />
      </div>

      <div v-if="preview.valid" class="alert" :class="preview.outcome.clamped ? 'alert-warn' : 'alert-good'">
        Pratinjau: Stok {{ item.qty }} → <strong>{{ preview.outcome.newQty }} {{ item.uom }}</strong>
        <span v-if="preview.outcome.clamped"> (dibatasi ke 0 karena melebihi stok tersedia)</span>
      </div>
      <div v-else class="alert alert-error">{{ preview.error }}</div>

      <div class="field">
        <label class="field-label" for="move-note">Catatan (opsional)</label>
        <input
          id="move-note"
          v-model="note"
          class="input"
          placeholder="Mis. Restock vendor / Panel GSG"
        />
      </div>

      <div class="field">
        <label class="field-label" for="move-photo">Foto Bukti (opsional, otomatis &lt;= 500 KB)</label>
        <input id="move-photo" type="file" accept="image/*" capture="environment" @change="onFileSelected" />
        <div v-if="photoStatus" class="muted" style="font-size: 0.85rem">{{ photoStatus }}</div>
        <img v-if="previewObjectUrl" :src="previewObjectUrl" alt="Pratinjau foto" class="preview-img" />
      </div>

      <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>

      <div class="row-wrap" style="justify-content: space-between">
        <button
          type="button"
          class="btn"
          :disabled="submitting"
          @click="toggleBadFlag"
        >
          {{ item.status === 'bad' ? 'Kembalikan Normal' : 'Tandai Rusak (Bad)' }}
        </button>

        <div class="row-wrap">
          <button type="button" class="btn" :disabled="submitting" @click="emit('close')">
            Batal
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="submitting || !preview.valid"
            @click="handleSubmit"
          >
            {{ submitting ? 'Menyimpan...' : 'Simpan Mutasi' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
