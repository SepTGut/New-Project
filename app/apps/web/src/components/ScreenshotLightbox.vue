<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';

export interface LightboxItem {
  src: string;
  caption: string;
  device: 'desktop' | 'mobile';
  stepIdx?: number;
}

const props = defineProps<{
  item: LightboxItem | null;
  hasPrev: boolean;
  hasNext: boolean;
}>();

const emit = defineEmits<{
  close: [];
  prev: [];
  next: [];
}>();

function onKeyDown(e: KeyboardEvent): void {
  if (!props.item) return;
  if (e.key === 'Escape') emit('close');
  else if (e.key === 'ArrowLeft' && props.hasPrev) emit('prev');
  else if (e.key === 'ArrowRight' && props.hasNext) emit('next');
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onUnmounted(() => window.removeEventListener('keydown', onKeyDown));
</script>

<template>
  <div
    v-if="item"
    class="modal-backdrop"
    @click.self="emit('close')"
  >
    <div
      class="modal-panel docs-lightbox-panel"
      role="dialog"
      aria-modal="true"
      aria-label="Pratinjau Tangkapan Layar"
    >
      <div class="docs-lightbox-head">
        <div class="row-wrap" style="min-width: 0; flex: 1">
          <span
            class="badge"
            :class="item.device === 'mobile' ? 'badge-good' : 'badge-neutral'"
          >
            {{ item.device === 'mobile' ? 'Tampilan HP' : 'Tampilan Layar / PC' }}
          </span>
          <strong class="docs-lightbox-caption">{{ item.caption }}</strong>
        </div>

        <div class="row-wrap">
          <button
            v-if="hasPrev"
            type="button"
            class="btn docs-btn-sm"
            @click="emit('prev')"
          >
            ← Sebelumnya
          </button>
          <button
            v-if="hasNext"
            type="button"
            class="btn docs-btn-sm"
            @click="emit('next')"
          >
            Berikutnya →
          </button>
          <button
            type="button"
            class="btn btn-primary docs-btn-sm"
            @click="emit('close')"
          >
            Tutup (Esc)
          </button>
        </div>
      </div>

      <div class="docs-lightbox-stage">
        <img
          :src="item.src"
          :alt="item.caption"
          class="docs-lightbox-img"
        />
      </div>
    </div>
  </div>
</template>
