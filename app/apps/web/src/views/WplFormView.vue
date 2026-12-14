<script setup lang="ts">
import {
  WplJobStatus,
  WplStatusPerday,
  computeVolumePercent,
  normalizeProgress
} from '@app/shared/browser';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { compressBrowserPhoto } from '../domain/compressPhoto';
import { useAuthStore } from '../stores/authStore';
import { useWplStore } from '../stores/wplStore';

const route = useRoute();
const auth = useAuthStore();
const wplStore = useWplStore();

function formatLocalDateTimeInput(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const mode = ref<'new' | 'continue'>('new');
const selectedJobId = ref('');
const selectedGedung = ref('');
const selectedSub = ref('');
const pointFilter = ref('');
const selectedLokasi = ref('');
const pekerjaan = ref('');
const tanggalMulai = ref(formatLocalDateTimeInput());
const tanggalSelesai = ref(formatLocalDateTimeInput());
const volumeDone = ref<string | number>('');
const progres = ref<number>(0);
const statusPerday = ref<WplStatusPerday>('Open');
const jobStatus = ref<WplJobStatus>('InProgress');
const keterangan = ref('');
const kioskOperator = ref('');

const fotoMulaiDataUrl = ref<string | undefined>(undefined);
const fotoMulaiPreview = ref<string | null>(null);
const fotoMulaiInfo = ref('');

const fotoSelesaiDataUrl = ref<string | undefined>(undefined);
const fotoSelesaiPreview = ref<string | null>(null);
const fotoSelesaiInfo = ref('');

const submitting = ref(false);
const errorMsg = ref<string | null>(null);
const successMsg = ref<string | null>(null);
const driveLinks = ref<{ mulai?: string; selesai?: string; mulaiSha?: string; selesaiSha?: string } | null>(null);

function revokeMulai(): void {
  if (fotoMulaiPreview.value) {
    URL.revokeObjectURL(fotoMulaiPreview.value);
    fotoMulaiPreview.value = null;
  }
}

function revokeSelesai(): void {
  if (fotoSelesaiPreview.value) {
    URL.revokeObjectURL(fotoSelesaiPreview.value);
    fotoSelesaiPreview.value = null;
  }
}

onBeforeUnmount(() => {
  revokeMulai();
  revokeSelesai();
});

const gedungList = computed(() => {
  const set = new Set<string>(wplStore.bootstrap?.gedung ?? []);
  for (const pt of wplStore.masterPoints) {
    if (pt.gedung) set.add(pt.gedung);
  }
  return Array.from(set).sort();
});

const subList = computed(() => {
  const pts = selectedGedung.value
    ? wplStore.masterPoints.filter((p) => p.gedung === selectedGedung.value)
    : wplStore.masterPoints;
  const set = new Set<string>(pts.map((p) => p.sub).filter(Boolean));
  if (set.size > 0) return Array.from(set).sort();
  return wplStore.bootstrap?.subPekerjaan ?? ['Mekanikal', 'Elektrikal'];
});

const filteredPoints = computed(() => {
  const q = pointFilter.value.trim().toLowerCase();
  return wplStore.masterPoints.filter((pt) => {
    if (selectedGedung.value && pt.gedung !== selectedGedung.value) return false;
    if (selectedSub.value && pt.sub !== selectedSub.value) return false;
    if (!q) return true;
    return (
      pt.titik.toLowerCase().includes(q) ||
      pt.id.toLowerCase().includes(q) ||
      pt.label.toLowerCase().includes(q)
    );
  });
});

const selectedPoint = computed(() =>
  wplStore.masterPoints.find((p) => p.id === selectedLokasi.value) ?? null
);

const volumeCalcPreview = computed(() => {
  const pt = selectedPoint.value;
  const raw = String(volumeDone.value ?? '').trim();
  if (!pt?.target || pt.target <= 0 || raw === '') return null;
  return computeVolumePercent(raw, pt.target);
});

watch(volumeDone, (val) => {
  const pt = selectedPoint.value;
  const raw = String(val ?? '').trim();
  if (!pt?.target || pt.target <= 0 || raw === '') return;
  const res = computeVolumePercent(raw, pt.target);
  if (res.ok) {
    progres.value = res.data.percent;
  }
});

watch(selectedLokasi, (id) => {
  const pt = wplStore.masterPoints.find((p) => p.id === id);
  if (pt && mode.value === 'new' && !pekerjaan.value.trim()) {
    pekerjaan.value = pt.titik;
  }
});

function applySelectedJob(jobId: string): void {
  const job = wplStore.openJobs.find((j) => j.idPekerjaan === jobId);
  if (!job) return;
  mode.value = 'continue';
  selectedJobId.value = job.idPekerjaan;
  selectedGedung.value = job.bangunan;
  selectedSub.value = job.job;
  selectedLokasi.value = job.lokasi;
  pekerjaan.value = job.pekerjaan;
  if (job.progres !== null) {
    progres.value = job.progres;
  }
}

watch(selectedJobId, (jobId) => {
  if (mode.value === 'continue' && jobId) {
    applySelectedJob(jobId);
  }
});

async function onPhotoPicked(slot: 'mulai' | 'selesai', event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];

  if (slot === 'mulai') {
    revokeMulai();
    fotoMulaiDataUrl.value = undefined;
    fotoMulaiInfo.value = '';
    if (!file) return;
    fotoMulaiPreview.value = URL.createObjectURL(file);
  } else {
    revokeSelesai();
    fotoSelesaiDataUrl.value = undefined;
    fotoSelesaiInfo.value = '';
    if (!file) return;
    fotoSelesaiPreview.value = URL.createObjectURL(file);
  }

  try {
    const compressed = await compressBrowserPhoto(file);
    const label = `Terkompresi (${Math.round(compressed.sizeBytes / 1024)} KB)`;
    if (slot === 'mulai') {
      fotoMulaiDataUrl.value = compressed.dataUrl;
      fotoMulaiInfo.value = label;
    } else {
      fotoSelesaiDataUrl.value = compressed.dataUrl;
      fotoSelesaiInfo.value = label;
    }
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : 'Gagal memproses foto.';
  }
}

async function handleSubmit(): Promise<void> {
  errorMsg.value = null;
  successMsg.value = null;
  driveLinks.value = null;

  if (!selectedLokasi.value) {
    errorMsg.value = 'Pilih Titik Lokasi Master terlebih dahulu.';
    return;
  }

  const norm = normalizeProgress(progres.value);
  if (!norm.ok) {
    errorMsg.value = norm.message;
    return;
  }

  if (!tanggalMulai.value) {
    errorMsg.value = 'Tanggal & Jam Mulai wajib diisi.';
    return;
  }
  if (tanggalSelesai.value && Date.parse(tanggalSelesai.value) < Date.parse(tanggalMulai.value)) {
    errorMsg.value = 'Tanggal Selesai tidak boleh lebih awal dari Tanggal Mulai.';
    return;
  }

  submitting.value = true;
  try {
    const pt = selectedPoint.value;
    const label = `${mode.value === 'continue' ? selectedJobId.value : 'Baru'} · ${pt?.titik ?? selectedLokasi.value} (${norm.value}%)`;
    const res = await wplStore.submitReport({
      idPekerjaan: mode.value === 'continue' ? selectedJobId.value || undefined : undefined,
      lokasi: selectedLokasi.value,
      pekerjaan: pekerjaan.value.trim() || pt?.titik || undefined,
      tanggalMulai: tanggalMulai.value,
      tanggalSelesai: tanggalSelesai.value || undefined,
      progres: norm.value,
      statusPerday: statusPerday.value,
      keterangan: keterangan.value.trim() || undefined,
      jobStatus: jobStatus.value,
      fotoMulai: fotoMulaiDataUrl.value,
      fotoSelesai: fotoSelesaiDataUrl.value,
      user: auth.user?.isSharedKiosk ? kioskOperator.value.trim() || undefined : undefined,
      label
    });

    if (res.ok) {
      if (res.queued) {
        successMsg.value = `Laporan disimpan ke Antrean Offline (${res.txnId}).`;
      } else if (res.result) {
        successMsg.value = `Laporan #${res.result.idLaporan} (${res.result.idPekerjaan}) tersimpan ke WaBot Sheet!`;
        driveLinks.value = {
          mulai: res.result.fotoMulaiUrl,
          selesai: res.result.fotoSelesaiUrl,
          mulaiSha: res.result.fotoMulaiSha,
          selesaiSha: res.result.fotoSelesaiSha
        };
      }
      return;
    }

    errorMsg.value = res.error ?? 'Gagal menyimpan laporan WPL.';
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  await Promise.all([
    wplStore.loadBootstrap(),
    wplStore.loadMaster(),
    wplStore.loadOpenJobs(true)
  ]);

  const queryJob = typeof route.query.job === 'string' ? route.query.job.trim() : '';
  if (queryJob) {
    applySelectedJob(queryJob);
  }
});
</script>

<template>
  <div class="card stack-md" style="max-width: 720px; margin: 0 auto">
    <div class="row-wrap" style="justify-content: space-between">
      <h1 style="margin: 0; font-size: 1.3rem">Lapor Progres WPL</h1>
      <RouterLink to="/wpl" class="btn">Kembali</RouterLink>
    </div>

    <div class="row-wrap">
      <button
        type="button"
        class="btn"
        :class="{ 'btn-primary': mode === 'new' }"
        @click="mode = 'new'; selectedJobId = ''"
      >
        Pekerjaan Baru
      </button>
      <button
        type="button"
        class="btn"
        :class="{ 'btn-primary': mode === 'continue' }"
        @click="mode = 'continue'"
      >
        Lanjutkan Pekerjaan ({{ wplStore.openJobs.length }})
      </button>
    </div>

    <form class="stack-md" @submit.prevent="handleSubmit">
      <div v-if="mode === 'continue'" class="field">
        <label class="field-label" for="wpl-job-select">Pilih Pekerjaan Terbuka (WI-xxxx)</label>
        <select id="wpl-job-select" v-model="selectedJobId" class="select">
          <option value="">-- Pilih pekerjaan --</option>
          <option
            v-for="job in wplStore.openJobs"
            :key="job.idPekerjaan"
            :value="job.idPekerjaan"
          >
            {{ job.idPekerjaan }} — {{ job.pekerjaan }} ({{ job.bangunan }} · {{ job.progres ?? 0 }}%)
          </option>
        </select>
      </div>

      <div v-if="auth.user?.isSharedKiosk" class="field">
        <label class="field-label" for="wpl-kiosk-op">Nama Teknisi (Kiosk)</label>
        <input id="wpl-kiosk-op" v-model="kioskOperator" class="input" />
      </div>

      <div class="row-wrap">
        <div class="field" style="flex: 1; min-width: 200px">
          <label class="field-label" for="wpl-gedung">Gedung / Workshop</label>
          <select id="wpl-gedung" v-model="selectedGedung" class="select">
            <option value="">Semua Gedung</option>
            <option v-for="g in gedungList" :key="g" :value="g">{{ g }}</option>
          </select>
        </div>

        <div class="field" style="flex: 1; min-width: 180px">
          <label class="field-label" for="wpl-sub">Sub Pekerjaan</label>
          <select id="wpl-sub" v-model="selectedSub" class="select">
            <option value="">Semua Sub</option>
            <option v-for="s in subList" :key="s" :value="s">{{ s }}</option>
          </select>
        </div>
      </div>

      <div class="field">
        <label class="field-label" for="wpl-point-filter">Cari Cepat Titik Lokasi ({{ filteredPoints.length }} tersedia)</label>
        <input
          id="wpl-point-filter"
          v-model="pointFilter"
          class="input input-find"
          placeholder="Ketik nama titik atau ID titik (mis. GSG-ELE-001)..."
        />
      </div>

      <div class="field">
        <label class="field-label" for="wpl-lokasi">Titik Lokasi Master *</label>
        <select id="wpl-lokasi" v-model="selectedLokasi" class="select" required>
          <option value="">-- Pilih titik lokasi --</option>
          <option
            v-for="pt in filteredPoints.slice(0, 200)"
            :key="pt.id"
            :value="pt.id"
          >
            [{{ pt.id }}] {{ pt.titik }}{{ pt.target ? ` (Target: ${pt.target} ${pt.satuan})` : '' }}
          </option>
        </select>
      </div>

      <div class="field">
        <label class="field-label" for="wpl-pekerjaan">Uraian Pekerjaan</label>
        <input
          id="wpl-pekerjaan"
          v-model="pekerjaan"
          class="input"
          placeholder="Otomatis mengikuti nama titik jika dikosongkan"
        />
      </div>

      <div
        v-if="selectedPoint && selectedPoint.target !== null && selectedPoint.target > 0"
        class="card stack-sm"
        style="background: var(--bg-canvas)"
      >
        <strong>Kalkulator Volume → Persen</strong>
        <div class="muted" style="font-size: 0.9rem">
          Target Master: <strong>{{ selectedPoint.target }} {{ selectedPoint.satuan || 'unit' }}</strong>
        </div>
        <div class="row-wrap">
          <div class="field" style="flex: 1">
            <label class="field-label" for="wpl-vol-done">Jumlah Selesai ({{ selectedPoint.satuan || 'unit' }})</label>
            <input
              id="wpl-vol-done"
              v-model="volumeDone"
              type="number"
              min="0"
              step="any"
              class="input"
              placeholder="Mis. 3"
            />
          </div>
          <div v-if="volumeCalcPreview" style="padding-top: 22px">
            <span v-if="volumeCalcPreview.ok" class="badge badge-good">
              {{ volumeCalcPreview.data.percent }}% ({{ volumeCalcPreview.data.rawRatio }})
            </span>
            <span v-else class="badge badge-bad">{{ volumeCalcPreview.message }}</span>
          </div>
        </div>
      </div>

      <div class="row-wrap">
        <div class="field" style="flex: 1; min-width: 140px">
          <label class="field-label" for="wpl-progres">Progres (%) 0–100 *</label>
          <input
            id="wpl-progres"
            v-model.number="progres"
            type="number"
            min="0"
            max="100"
            step="0.01"
            class="input"
            required
          />
        </div>

        <div class="field" style="flex: 1; min-width: 160px">
          <label class="field-label" for="wpl-status-day">Status Harian</label>
          <select id="wpl-status-day" v-model="statusPerday" class="select">
            <option value="Open">Open</option>
            <option value="Closed">Closed</option>
          </select>
        </div>

        <div class="field" style="flex: 1; min-width: 160px">
          <label class="field-label" for="wpl-job-status">Status Pekerjaan</label>
          <select id="wpl-job-status" v-model="jobStatus" class="select">
            <option value="InProgress">InProgress</option>
            <option value="Selesai">Selesai</option>
            <option value="Ditunda">Ditunda</option>
          </select>
        </div>
      </div>

      <div class="row-wrap">
        <div class="field" style="flex: 1; min-width: 210px">
          <label class="field-label" for="wpl-mulai">Tanggal &amp; Jam Mulai *</label>
          <input id="wpl-mulai" v-model="tanggalMulai" type="datetime-local" class="input" required />
        </div>

        <div class="field" style="flex: 1; min-width: 210px">
          <label class="field-label" for="wpl-selesai">Tanggal &amp; Jam Selesai</label>
          <input id="wpl-selesai" v-model="tanggalSelesai" type="datetime-local" class="input" />
        </div>
      </div>

      <div class="field">
        <label class="field-label" for="wpl-ket">Kendala / Keterangan</label>
        <textarea id="wpl-ket" v-model="keterangan" class="textarea" placeholder="Catatan lapangan..." />
      </div>

      <div class="row-wrap">
        <div class="field" style="flex: 1; min-width: 220px">
          <label class="field-label" for="wpl-foto-mulai">Foto Mulai (Before)</label>
          <input
            id="wpl-foto-mulai"
            type="file"
            accept="image/*"
            capture="environment"
            @change="(e) => onPhotoPicked('mulai', e)"
          />
          <div v-if="fotoMulaiInfo" class="muted" style="font-size: 0.85rem">{{ fotoMulaiInfo }}</div>
          <img v-if="fotoMulaiPreview" :src="fotoMulaiPreview" alt="Preview Foto Mulai" class="preview-img" />
        </div>

        <div class="field" style="flex: 1; min-width: 220px">
          <label class="field-label" for="wpl-foto-selesai">Foto Selesai (After)</label>
          <input
            id="wpl-foto-selesai"
            type="file"
            accept="image/*"
            capture="environment"
            @change="(e) => onPhotoPicked('selesai', e)"
          />
          <div v-if="fotoSelesaiInfo" class="muted" style="font-size: 0.85rem">{{ fotoSelesaiInfo }}</div>
          <img
            v-if="fotoSelesaiPreview"
            :src="fotoSelesaiPreview"
            alt="Preview Foto Selesai"
            class="preview-img"
          />
        </div>
      </div>

      <div v-if="errorMsg" class="alert alert-error">{{ errorMsg }}</div>
      <div v-if="successMsg" class="alert alert-good stack-sm">
        <div>{{ successMsg }}</div>
        <div v-if="driveLinks?.mulai" class="mono" style="font-size: 0.82rem">
          Foto Mulai SHA-256: {{ driveLinks.mulaiSha }}
        </div>
        <div v-if="driveLinks?.selesai" class="mono" style="font-size: 0.82rem">
          Foto Selesai SHA-256: {{ driveLinks.selesaiSha }}
        </div>
      </div>

      <button type="submit" class="btn btn-primary" :disabled="submitting">
        {{ submitting ? 'Mengirim Laporan...' : 'Simpan Laporan WPL' }}
      </button>
    </form>
  </div>
</template>
