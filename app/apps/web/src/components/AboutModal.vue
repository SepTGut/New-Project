<script setup lang="ts">
const emit = defineEmits<{
  close: [];
}>();
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Tentang Aplikasi">
    <div class="modal-panel stack-md">
      <div class="row-wrap" style="justify-content: space-between">
        <h2 style="margin: 0; font-size: 1.2rem">Tentang Opname &amp; WPL Companion</h2>
        <button type="button" class="btn" @click="emit('close')">Tutup</button>
      </div>

      <p style="margin: 0">
        Aplikasi pendamping lapangan berbasis PWA offline-first yang terhubung secara aman ke
        Google Sheets <strong>OpName</strong> dan <strong>WaBot (WPL)</strong> sebagai
        <em>single source of truth</em>.
      </p>

      <div class="card" style="background: var(--bg-canvas)">
        <div class="stack-sm">
          <div><strong>Pengembang / PKL:</strong> Setyo Guntur Samudro</div>
          <div><strong>Institusi:</strong> SMK Negeri 1 Madiun</div>
          <div><strong>Program Keahlian:</strong> T.I.T.L (Teknik Instalasi Tenaga Listrik)</div>
          <div><strong>Tahun:</strong> 2026</div>
        </div>
      </div>

      <div class="row-wrap" style="justify-content: flex-end">
        <button type="button" class="btn btn-primary" @click="emit('close')">Mengerti</button>
      </div>
    </div>
  </div>
</template>
