<script setup lang="ts">
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { onBeforeUnmount, onMounted, ref } from 'vue';

const emit = defineEmits<{
  decoded: [code: string];
  close: [];
}>();

const videoEl = ref<HTMLVideoElement | null>(null);
const errorMsg = ref<string | null>(null);
const scanning = ref(false);
let controls: IScannerControls | null = null;

function stopScanner(): void {
  try {
    controls?.stop();
  } catch {
    // Ignore stop errors when camera was not active
  }
  controls = null;

  const stream = videoEl.value?.srcObject as MediaStream | null;
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
    if (videoEl.value) {
      videoEl.value.srcObject = null;
    }
  }
  scanning.value = false;
}

async function startScanner(): Promise<void> {
  errorMsg.value = null;
  if (!videoEl.value) return;

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    errorMsg.value = 'Kamera tidak didukung atau halaman tidak dibuka lewat HTTPS.';
    return;
  }

  scanning.value = true;
  try {
    const reader = new BrowserMultiFormatReader();
    controls = await reader.decodeFromVideoDevice(undefined, videoEl.value, (result) => {
      if (result) {
        const text = result.getText().trim();
        if (text) {
          stopScanner();
          emit('decoded', text);
        }
      }
    });
  } catch (err) {
    scanning.value = false;
    errorMsg.value =
      err instanceof Error
        ? `Gagal membuka kamera: ${err.message}`
        : 'Gagal mengakses kamera perangkat.';
  }
}

onMounted(() => {
  void startScanner();
});

onBeforeUnmount(() => {
  stopScanner();
});
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Scan Barcode">
    <div class="modal-panel stack-md">
      <div class="row-wrap" style="justify-content: space-between">
        <h2 style="margin: 0; font-size: 1.15rem">Scan Barcode / QR Material</h2>
        <button type="button" class="btn" @click="emit('close')">Tutup</button>
      </div>

      <p class="muted" style="margin: 0">
        Arahkan kamera belakang ke stiker barcode atau QR code rak/material.
      </p>

      <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>

      <video
        ref="videoEl"
        playsinline
        muted
        style="width: 100%; max-height: 320px; background: #111; border-radius: 8px"
      />

      <div class="row-wrap" style="justify-content: flex-end">
        <button v-if="errorMsg" type="button" class="btn btn-primary" @click="startScanner">
          Coba Lagi
        </button>
        <button type="button" class="btn" @click="emit('close')">Batal</button>
      </div>
    </div>
  </div>
</template>
