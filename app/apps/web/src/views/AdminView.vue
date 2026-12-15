<script setup lang="ts">
import { AppRole, FaqSopItem, ProcurementImportRow } from '@app/shared/browser';
import { onMounted, reactive, ref } from 'vue';
import {
  httpClient,
  PendingLidItem,
  PhoneBindingItem,
  PublicUser,
  WahaBotStatusData
} from '../api/httpClient';
import { parseProcurementCsv } from '../domain/parseProcurementCsv';

const botStatus = ref<WahaBotStatusData | null>(null);
const botQrDataUrl = ref<string | null>(null);
const pairingPhone = ref('');
const pairingCodeResult = ref<string | null>(null);
const confirmResetStep = ref(false);
const botMessage = ref<string | null>(null);

const bindings = ref<PhoneBindingItem[]>([]);
const pendingLids = ref<PendingLidItem[]>([]);
const users = ref<PublicUser[]>([]);
const lidPhoneInputs = reactive<Record<string, string>>({});

const newBinding = reactive({
  phoneE164: '',
  operatorName: '',
  role: 'teknisi' as AppRole,
  allowOpname: false,
  allowWpl: true,
  active: true
});

const newUser = reactive({
  username: '',
  displayName: '',
  password: '',
  role: 'teknisi' as AppRole,
  allowOpname: false,
  allowWpl: true
});

const masterSyncForm = reactive({
  urlOrId: '',
  tabName: ''
});

const statusBanner = ref<string | null>(null);
const errorBanner = ref<string | null>(null);

const sopList = ref<FaqSopItem[]>([]);
const newSop = reactive({
  question: '',
  answer: '',
  keywords: ''
});
const procurementFileName = ref('');
const procurementPreview = ref<ProcurementImportRow[]>([]);

async function loadAll(): Promise<void> {
  errorBanner.value = null;
  const [statusRes, bindRes, lidRes, userRes, sopRes] = await Promise.all([
    httpClient.getBotStatus(),
    httpClient.listPhoneBindings(),
    httpClient.listPendingLids(),
    httpClient.listUsers(),
    httpClient.listAdminSopFaqs()
  ]);

  if (statusRes.ok && statusRes.data) botStatus.value = statusRes.data;
  if (bindRes.ok && bindRes.data) bindings.value = bindRes.data;
  if (lidRes.ok && lidRes.data) pendingLids.value = lidRes.data;
  if (userRes.ok && userRes.data) users.value = userRes.data;
  if (sopRes.ok && sopRes.data) sopList.value = sopRes.data;
}

async function fetchQr(): Promise<void> {
  botMessage.value = null;
  const res = await httpClient.getBotQr();
  if (res.ok && res.data) {
    botQrDataUrl.value = res.data.dataUrl;
  } else {
    botMessage.value = res.error?.message ?? 'QR tidak tersedia (pastikan status SCAN_QR_CODE).';
  }
}

async function requestPairing(): Promise<void> {
  botMessage.value = null;
  pairingCodeResult.value = null;
  if (!pairingPhone.value.trim()) return;
  const res = await httpClient.requestBotPairingCode(pairingPhone.value.trim());
  if (res.ok && res.data) {
    pairingCodeResult.value = res.data.code;
  } else {
    botMessage.value = res.error?.message ?? 'Gagal meminta Pairing Code.';
  }
}

async function resetSession(): Promise<void> {
  confirmResetStep.value = false;
  const res = await httpClient.resetBotSession();
  if (res.ok) {
    botMessage.value = 'Sesi WAHA telah di-logout & restart.';
    botQrDataUrl.value = null;
    await loadAll();
  } else {
    botMessage.value = res.error?.message ?? 'Gagal mereset sesi WAHA.';
  }
}

async function saveBinding(): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  const res = await httpClient.upsertPhoneBinding({ ...newBinding });
  if (res.ok) {
    statusBanner.value = `Nomor ${res.data?.phoneE164} disimpan.`;
    newBinding.phoneE164 = '';
    newBinding.operatorName = '';
    await loadAll();
  } else {
    errorBanner.value = res.error?.message ?? 'Gagal menyimpan binding nomor.';
  }
}

async function toggleBindingActive(b: PhoneBindingItem): Promise<void> {
  const res = await httpClient.updatePhoneBinding(b.phoneE164, { active: !b.active });
  if (res.ok) await loadAll();
}

async function removeBinding(phoneE164: string): Promise<void> {
  const res = await httpClient.deletePhoneBinding(phoneE164);
  if (res.ok) await loadAll();
}

async function linkPendingLid(lid: string): Promise<void> {
  const phone = lidPhoneInputs[lid]?.trim() ?? '';
  if (!phone) return;
  const res = await httpClient.linkLid(lid, phone);
  if (res.ok) {
    statusBanner.value = `LID ${lid} dikaitkan ke ${phone}.`;
    await loadAll();
  } else {
    errorBanner.value = res.error?.message ?? 'Gagal mengaitkan LID.';
  }
}

async function runMasterSync(): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  if (!masterSyncForm.urlOrId.trim()) return;
  const res = await httpClient.syncWplMaster(masterSyncForm.urlOrId.trim(), masterSyncForm.tabName);
  if (res.ok && res.data) {
    statusBanner.value = `Master WPL disinkronkan: ${res.data.total} titik (${res.data.active} aktif).`;
  } else {
    errorBanner.value = res.error?.message ?? 'Sinkronisasi Master WPL gagal.';
  }
}

async function createWebUser(): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  const res = await httpClient.createUser({ ...newUser });
  if (res.ok) {
    statusBanner.value = `Pengguna web "${newUser.username}" dibuat.`;
    newUser.username = '';
    newUser.displayName = '';
    newUser.password = '';
    await loadAll();
  } else {
    errorBanner.value = res.error?.message ?? 'Gagal membuat pengguna.';
  }
}

async function createSopItem(): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  if (!newSop.question.trim() || !newSop.answer.trim()) return;
  const res = await httpClient.createAdminSopFaq({
    question: newSop.question.trim(),
    answer: newSop.answer.trim(),
    keywords: newSop.keywords.trim(),
    sortOrder: 100,
    active: true
  });
  if (res.ok) {
    statusBanner.value = 'Panduan SOP FAQ berhasil ditambahkan.';
    newSop.question = '';
    newSop.answer = '';
    newSop.keywords = '';
    await loadAll();
  } else {
    errorBanner.value = res.error?.message ?? 'Gagal menyimpan SOP FAQ.';
  }
}

async function deleteSopItem(id: number): Promise<void> {
  errorBanner.value = null;
  const res = await httpClient.deleteAdminSopFaq(id);
  if (res.ok) {
    statusBanner.value = `SOP #${id} dihapus.`;
    await loadAll();
  } else {
    errorBanner.value = res.error?.message ?? 'Gagal menghapus SOP FAQ.';
  }
}

async function onProcurementCsvSelected(event: Event): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  procurementPreview.value = [];
  procurementFileName.value = file?.name ?? '';
  if (!file) return;

  try {
    const text = await file.text();
    const rows = parseProcurementCsv(text);
    if (rows.length === 0) {
      errorBanner.value = 'Tidak ada baris material valid ditemukan di CSV.';
      return;
    }
    procurementPreview.value = rows;
    statusBanner.value = `CSV siap diimpor: ${rows.length} baris material dari ${file.name}.`;
  } catch (err) {
    errorBanner.value = err instanceof Error ? err.message : 'Gagal membaca file CSV.';
  }
}

async function submitProcurementImport(): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  if (procurementPreview.value.length === 0) return;

  const res = await httpClient.importAdminProcurement(procurementPreview.value);
  if (res.ok && res.data) {
    statusBanner.value = `Berhasil mengimpor ${res.data.imported} item pengadaan material ke SQLite FAQ.`;
    procurementPreview.value = [];
    procurementFileName.value = '';
  } else {
    errorBanner.value = res.error?.message ?? 'Gagal mengimpor data pengadaan.';
  }
}

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <div class="stack-md">
    <div v-if="statusBanner" class="alert alert-good">{{ statusBanner }}</div>
    <div v-if="errorBanner" class="alert alert-error">{{ errorBanner }}</div>

    <!-- 1. WAHA Bot Status & Pairing -->
    <section class="card stack-md">
      <div class="row-wrap" style="justify-content: space-between">
        <h1 style="margin: 0; font-size: 1.25rem">Panel Admin — WhatsApp Bot (WAHA)</h1>
        <button type="button" class="btn" @click="loadAll">Refresh</button>
      </div>

      <div class="row-wrap">
        <span class="badge" :class="botStatus?.status === 'WORKING' ? 'badge-good' : 'badge-low'">
          Status: {{ botStatus?.status ?? 'Memeriksa...' }}
        </span>
        <span v-if="botStatus?.me?.id" class="mono muted">{{ botStatus.me.id }}</span>
      </div>

      <div class="row-wrap">
        <button type="button" class="btn btn-primary" @click="fetchQr">Tampilkan QR Pairing</button>
        <input
          v-model="pairingPhone"
          class="input"
          style="max-width: 240px"
          placeholder="No. WA Bot (628...)"
        />
        <button type="button" class="btn" @click="requestPairing">Minta Pairing Code</button>
      </div>

      <div v-if="pairingCodeResult" class="alert alert-good mono" style="font-size: 1.2rem">
        Pairing Code 8-Digit: <strong>{{ pairingCodeResult }}</strong>
      </div>

      <div v-if="botQrDataUrl">
        <img :src="botQrDataUrl" alt="QR Pairing WhatsApp" class="preview-img" />
      </div>

      <div v-if="botMessage" class="alert alert-warn">{{ botMessage }}</div>

      <div class="row-wrap">
        <button
          v-if="!confirmResetStep"
          type="button"
          class="btn btn-danger"
          @click="confirmResetStep = true"
        >
          Restart / Logout Sesi WA
        </button>
        <div v-else class="row-wrap">
          <span class="alert alert-warn" style="padding: 8px 12px">
            Yakin logout &amp; reset sesi WAHA?
          </span>
          <button type="button" class="btn btn-danger" @click="resetSession">
            Ya, Reset Sekarang
          </button>
          <button type="button" class="btn" @click="confirmResetStep = false">Batal</button>
        </div>
      </div>
    </section>

    <!-- 2. Binding Nomor Operator -->
    <section class="card stack-md">
      <h2 style="margin: 0; font-size: 1.15rem">Binding Nomor Operator WhatsApp</h2>

      <form class="row-wrap" @submit.prevent="saveBinding">
        <input
          v-model="newBinding.phoneE164"
          class="input"
          style="flex: 1; min-width: 170px"
          placeholder="6281234567890"
          required
        />
        <input
          v-model="newBinding.operatorName"
          class="input"
          style="flex: 1; min-width: 180px"
          placeholder="Nama Operator Resmi"
          required
        />
        <select v-model="newBinding.role" class="select" style="max-width: 140px">
          <option value="teknisi">teknisi</option>
          <option value="gudang">gudang</option>
          <option value="admin">admin</option>
          <option value="viewer">viewer</option>
        </select>
        <label class="row-wrap"><input v-model="newBinding.allowOpname" type="checkbox" /> Opname</label>
        <label class="row-wrap"><input v-model="newBinding.allowWpl" type="checkbox" /> WPL</label>
        <button type="submit" class="btn btn-primary">Simpan Binding</button>
      </form>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Nomor WA</th>
              <th>Nama Operator</th>
              <th>Role</th>
              <th>Izin</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in bindings" :key="b.phoneE164">
              <td class="mono">{{ b.phoneE164 }}</td>
              <td>{{ b.operatorName }}</td>
              <td>{{ b.role }}</td>
              <td>
                {{ b.allowOpname ? 'Opname ' : '' }}{{ b.allowWpl ? 'WPL' : '' }}
              </td>
              <td>
                <span class="badge" :class="b.active ? 'badge-good' : 'badge-bad'">
                  {{ b.active ? 'Aktif' : 'Nonaktif' }}
                </span>
              </td>
              <td class="row-wrap">
                <button type="button" class="btn" @click="toggleBindingActive(b)">
                  {{ b.active ? 'Nonaktifkan' : 'Aktifkan' }}
                </button>
                <button type="button" class="btn btn-danger" @click="removeBinding(b.phoneE164)">
                  Hapus
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="pendingLids.length > 0" class="stack-sm">
        <h3 style="margin: 8px 0 0; font-size: 1rem">LID Menunggu Dikaitkan</h3>
        <div
          v-for="lid in pendingLids"
          :key="lid.lid"
          class="row-wrap"
          style="justify-content: space-between"
        >
          <span class="mono">{{ lid.lid }} ({{ lid.pushName || 'tanpa nama' }})</span>
          <div class="row-wrap">
            <input
              v-model="lidPhoneInputs[lid.lid]"
              class="input"
              style="max-width: 200px"
              placeholder="628..."
            />
            <button type="button" class="btn btn-primary" @click="linkPendingLid(lid.lid)">
              Kaitkan
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- 3. Sync Master WPL -->
    <section class="card stack-md">
      <h2 style="margin: 0; font-size: 1.15rem">Sinkronisasi Master Data WPL</h2>
      <form class="row-wrap" @submit.prevent="runMasterSync">
        <input
          v-model="masterSyncForm.urlOrId"
          class="input"
          style="flex: 2; min-width: 240px"
          placeholder="URL atau Spreadsheet ID Master Eksternal"
          required
        />
        <input
          v-model="masterSyncForm.tabName"
          class="input"
          style="flex: 1; min-width: 150px"
          placeholder="Nama Tab (opsional)"
        />
        <button type="submit" class="btn btn-primary">Jalankan Sync Master Sekarang</button>
      </form>
    </section>

    <!-- 4. Akun Pengguna Web -->
    <section class="card stack-md">
      <h2 style="margin: 0; font-size: 1.15rem">Akun Pengguna Web ({{ users.length }})</h2>
      <form class="row-wrap" @submit.prevent="createWebUser">
        <input
          v-model="newUser.username"
          class="input"
          style="flex: 1; min-width: 140px"
          placeholder="username"
          required
        />
        <input
          v-model="newUser.displayName"
          class="input"
          style="flex: 1; min-width: 160px"
          placeholder="Nama Tampil"
          required
        />
        <input
          v-model="newUser.password"
          type="password"
          class="input"
          style="flex: 1; min-width: 160px"
          placeholder="Password (min 8)"
          required
        />
        <select v-model="newUser.role" class="select" style="max-width: 140px">
          <option value="teknisi">teknisi</option>
          <option value="gudang">gudang</option>
          <option value="viewer">viewer</option>
          <option value="admin">admin</option>
        </select>
        <label class="row-wrap"><input v-model="newUser.allowOpname" type="checkbox" /> Opname</label>
        <label class="row-wrap"><input v-model="newUser.allowWpl" type="checkbox" /> WPL</label>
        <button type="submit" class="btn btn-primary">Tambah User</button>
      </form>
    </section>

    <!-- 5. Kelola FAQ SOP & Impor Data Pengadaan -->
    <section class="card stack-md">
      <h2 style="margin: 0; font-size: 1.15rem">
        Kelola FAQ SOP &amp; Impor Pengadaan Material ({{ sopList.length }} SOP)
      </h2>

      <form class="stack-sm" @submit.prevent="createSopItem">
        <div class="row-wrap">
          <input
            id="admin-sop-question"
            v-model="newSop.question"
            class="input"
            style="flex: 2; min-width: 220px"
            placeholder="Pertanyaan SOP baru..."
            required
          />
          <input
            id="admin-sop-keywords"
            v-model="newSop.keywords"
            class="input"
            style="flex: 1; min-width: 160px"
            placeholder="Kata kunci (opsional)"
          />
        </div>
        <textarea
          id="admin-sop-answer"
          v-model="newSop.answer"
          class="textarea"
          placeholder="Jawaban / panduan resmi..."
          required
        />
        <div class="row-wrap">
          <button type="submit" class="btn btn-primary">Simpan SOP FAQ</button>
        </div>
      </form>

      <div v-if="sopList.length > 0" class="stack-sm">
        <div
          v-for="s in sopList"
          :key="s.id"
          class="card row-wrap"
          style="justify-content: space-between; background: var(--bg-canvas)"
        >
          <div style="flex: 1; min-width: 220px">
            <strong>{{ s.question }}</strong>
            <div class="muted" style="font-size: 0.85rem">{{ s.answer }}</div>
          </div>
          <button type="button" class="btn btn-danger" @click="deleteSopItem(s.id)">Hapus</button>
        </div>
      </div>

      <div class="stack-sm" style="border-top: 1px solid var(--border-hairline); padding-top: 12px">
        <strong>Impor Tabel Pengadaan BOM / PR / PO (CSV hasil ekspor faq.xlsx)</strong>
        <div class="row-wrap">
          <input
            id="admin-faq-csv"
            type="file"
            accept=".csv,text/csv"
            @change="onProcurementCsvSelected"
          />
          <button
            type="button"
            class="btn btn-primary"
            :disabled="procurementPreview.length === 0"
            @click="submitProcurementImport"
          >
            Impor Data Pengadaan ({{ procurementPreview.length }})
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
