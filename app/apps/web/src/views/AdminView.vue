<script setup lang="ts">
import { AppRole, FaqSopItem, ProcurementImportRow } from '@app/shared/browser';
import { onMounted, reactive, ref } from 'vue';
import {
  httpClient,
  PendingLidItem,
  PendingTelegramUserItem,
  PhoneBindingItem,
  PublicUser,
  TelegramBindingItem,
  TelegramStatusData,
  WahaBotStatusData
} from '../api/httpClient';
import { parseProcurementCsv } from '../domain/parseProcurementCsv';

interface PendingTelegramDraft {
  operatorName: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
}

const botStatus = ref<WahaBotStatusData | null>(null);
const telegramStatus = ref<TelegramStatusData | null>(null);
const telegramConfigForm = reactive({
  enabled: false,
  botToken: '',
  allowGroups: false,
  miniAppUrl: ''
});
const showTelegramToken = ref(false);
const savingTelegramConfig = ref(false);
const telegramConfigMessage = ref<string | null>(null);
const botQrDataUrl = ref<string | null>(null);
const pairingPhone = ref('');
const pairingCodeResult = ref<string | null>(null);
const confirmResetStep = ref(false);
const botMessage = ref<string | null>(null);

const bindings = ref<PhoneBindingItem[]>([]);
const pendingLids = ref<PendingLidItem[]>([]);
const telegramBindings = ref<TelegramBindingItem[]>([]);
const pendingTelegramUsers = ref<PendingTelegramUserItem[]>([]);
const pendingTelegramDrafts = reactive<Record<string, PendingTelegramDraft>>({});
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

const newTelegramBinding = reactive({
  telegramUserId: '',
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
  const [statusRes, tgStatusRes, bindRes, tgBindRes, lidRes, tgPendingRes, userRes, sopRes] =
    await Promise.all([
      httpClient.getBotStatus(),
      httpClient.getTelegramStatus(),
      httpClient.listPhoneBindings(),
      httpClient.listTelegramBindings(),
      httpClient.listPendingLids(),
      httpClient.listPendingTelegramUsers(),
      httpClient.listUsers(),
      httpClient.listAdminSopFaqs()
    ]);

  if (statusRes.ok && statusRes.data) botStatus.value = statusRes.data;
  if (tgStatusRes.ok && tgStatusRes.data) {
    telegramStatus.value = tgStatusRes.data;
    telegramConfigForm.enabled = tgStatusRes.data.enabled;
    telegramConfigForm.allowGroups = Boolean(tgStatusRes.data.allowGroups);
    telegramConfigForm.miniAppUrl = tgStatusRes.data.miniAppUrl ?? '';
  }
  if (bindRes.ok && bindRes.data) bindings.value = bindRes.data;
  if (tgBindRes.ok && tgBindRes.data) telegramBindings.value = tgBindRes.data;
  if (lidRes.ok && lidRes.data) pendingLids.value = lidRes.data;
  if (tgPendingRes.ok && tgPendingRes.data) {
    pendingTelegramUsers.value = tgPendingRes.data;
    for (const p of tgPendingRes.data) {
      if (!pendingTelegramDrafts[p.telegramUserId]) {
        pendingTelegramDrafts[p.telegramUserId] = {
          operatorName: p.displayName || (p.username ? `@${p.username}` : `Telegram ${p.telegramUserId}`),
          role: 'teknisi',
          allowOpname: false,
          allowWpl: true
        };
      }
    }
  }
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

async function saveTelegramConfig(): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  telegramConfigMessage.value = null;
  savingTelegramConfig.value = true;
  try {
    const trimmedToken = telegramConfigForm.botToken.trim();
    const res = await httpClient.updateTelegramConfig({
      enabled: telegramConfigForm.enabled,
      allowGroups: telegramConfigForm.allowGroups,
      miniAppUrl: telegramConfigForm.miniAppUrl.trim(),
      ...(trimmedToken ? { botToken: trimmedToken } : {})
    });
    if (res.ok && res.data) {
      telegramStatus.value = res.data.status;
      telegramConfigForm.enabled = res.data.status.enabled;
      telegramConfigForm.allowGroups = Boolean(res.data.status.allowGroups);
      telegramConfigForm.miniAppUrl = res.data.status.miniAppUrl ?? '';
      telegramConfigForm.botToken = '';
      const botTag = res.data.status.bot?.username
        ? `@${res.data.status.bot.username}`
        : 'Telegram';
      if (res.data.botReloaded) {
        statusBanner.value = res.data.status.enabled
          ? `Konfigurasi ${botTag} tersimpan & langsung aktif di worker bot.`
          : 'Bot Telegram dinonaktifkan & worker bot diperbarui.';
      } else {
        statusBanner.value = 'Konfigurasi Telegram tersimpan di Admin Web.';
        telegramConfigMessage.value =
          res.data.botReloadError ??
          'Tersimpan di DB, namun worker bot belum merespons reload langsung (akan sinkron saat bot aktif).';
      }
      await loadAll();
    } else {
      telegramConfigMessage.value =
        res.error?.message ?? 'Gagal menyimpan konfigurasi token Telegram.';
    }
  } finally {
    savingTelegramConfig.value = false;
  }
}

async function resetTelegramConfigToEnv(): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  telegramConfigMessage.value = null;
  savingTelegramConfig.value = true;
  try {
    const res = await httpClient.resetTelegramConfig();
    if (res.ok && res.data) {
      telegramStatus.value = res.data.status;
      telegramConfigForm.enabled = res.data.status.enabled;
      telegramConfigForm.allowGroups = Boolean(res.data.status.allowGroups);
      telegramConfigForm.miniAppUrl = res.data.status.miniAppUrl ?? '';
      telegramConfigForm.botToken = '';
      statusBanner.value = res.data.botReloaded
        ? 'Konfigurasi Telegram dikembalikan ke pengaturan .env & worker bot diperbarui.'
        : 'Konfigurasi Telegram direset ke pengaturan .env.';
      await loadAll();
    } else {
      telegramConfigMessage.value = res.error?.message ?? 'Gagal mereset konfigurasi Telegram.';
    }
  } finally {
    savingTelegramConfig.value = false;
  }
}

async function saveTelegramBinding(): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  const res = await httpClient.upsertTelegramBinding({ ...newTelegramBinding });
  if (res.ok) {
    statusBanner.value = `Telegram ID ${res.data?.telegramUserId} disimpan.`;
    newTelegramBinding.telegramUserId = '';
    newTelegramBinding.operatorName = '';
    await loadAll();
  } else {
    errorBanner.value = res.error?.message ?? 'Gagal menyimpan binding Telegram.';
  }
}

async function toggleTelegramBindingActive(tb: TelegramBindingItem): Promise<void> {
  const res = await httpClient.updateTelegramBinding(tb.telegramUserId, { active: !tb.active });
  if (res.ok) await loadAll();
}

async function removeTelegramBinding(telegramUserId: string): Promise<void> {
  const res = await httpClient.deleteTelegramBinding(telegramUserId);
  if (res.ok) await loadAll();
}

async function approvePendingTelegram(telegramUserId: string): Promise<void> {
  errorBanner.value = null;
  statusBanner.value = null;
  const draft = pendingTelegramDrafts[telegramUserId] ?? {
    operatorName: '',
    role: 'teknisi' as AppRole,
    allowOpname: false,
    allowWpl: true
  };
  const res = await httpClient.approvePendingTelegramUser(telegramUserId, {
    ...(draft.operatorName.trim() ? { operatorName: draft.operatorName.trim() } : {}),
    role: draft.role,
    allowOpname: draft.allowOpname,
    allowWpl: draft.allowWpl
  });
  if (res.ok) {
    statusBanner.value = `Akun Telegram ${telegramUserId} disetujui untuk ${res.data?.operatorName}.`;
    delete pendingTelegramDrafts[telegramUserId];
    await loadAll();
  } else {
    errorBanner.value = res.error?.message ?? 'Gagal menyetujui akun Telegram.';
  }
}

async function dismissPendingTelegram(telegramUserId: string): Promise<void> {
  const res = await httpClient.dismissPendingTelegramUser(telegramUserId);
  if (res.ok) {
    delete pendingTelegramDrafts[telegramUserId];
    await loadAll();
  }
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
    <div class="page-header">
      <div>
        <h1 class="page-title">Panel Admin &amp; Kontrol Bot</h1>
        <p class="page-subtitle">
          Kelola status WhatsApp &amp; Telegram, daftar operator resmi, master WPL, akun web, serta FAQ SOP.
        </p>
      </div>
      <button type="button" class="btn btn-primary" @click="loadAll">Refresh Semua Data</button>
    </div>

    <section class="kpi-grid" aria-label="Ringkasan Panel Admin">
      <div class="kpi-card">
        <span class="kpi-label">Bot WhatsApp</span>
        <span class="kpi-value">
          {{
            botStatus?.enabled === false
              ? 'Nonaktif'
              : botStatus?.status === 'WORKING'
                ? 'Terhubung'
                : 'Perlu Pairing'
          }}
        </span>
        <span class="kpi-meta">Gateway WAHA sesi default</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Bot Telegram</span>
        <span class="kpi-value">
          {{
            telegramStatus?.enabled === false
              ? 'Nonaktif'
              : telegramStatus?.ok
                ? 'Aktif'
                : 'Gangguan'
          }}
        </span>
        <span class="kpi-meta">
          {{ telegramStatus?.bot?.username ? `@${telegramStatus.bot.username}` : 'Mode polling / webhook' }}
        </span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Operator Resmi</span>
        <span class="kpi-value">{{ bindings.length + telegramBindings.length }} terikat</span>
        <span class="kpi-meta">
          {{ bindings.length }} WhatsApp · {{ telegramBindings.length }} Telegram
        </span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Akun Web &amp; SOP</span>
        <span class="kpi-value">{{ users.length }} akun · {{ sopList.length }} SOP</span>
        <span class="kpi-meta">Tersimpan di database SQLite</span>
      </div>
    </section>

    <nav class="section-pills" aria-label="Lompat ke Bagian Admin">
      <a href="#sec-bots" class="pill-link">Bot WA &amp; Telegram</a>
      <a href="#sec-wa-bind" class="pill-link">Binding WA ({{ bindings.length }})</a>
      <a href="#sec-tg-bind" class="pill-link">Binding Telegram ({{ telegramBindings.length }})</a>
      <a href="#sec-master-users" class="pill-link">Master &amp; Akun Web</a>
      <a href="#sec-faq-csv" class="pill-link">FAQ SOP &amp; CSV ({{ sopList.length }})</a>
    </nav>

    <div v-if="statusBanner" class="alert alert-good">{{ statusBanner }}</div>
    <div v-if="errorBanner" class="alert alert-error">{{ errorBanner }}</div>

    <!-- 1. WAHA & Telegram Bot Controls Side-by-Side -->
    <div id="sec-bots" class="admin-two-col">
      <!-- 1A. WAHA Bot Status & Pairing -->
      <section class="card stack-md">
        <div class="row-wrap" style="justify-content: space-between">
          <h2 style="margin: 0; font-size: 1.2rem">Panel Admin — WhatsApp Bot (WAHA)</h2>
        </div>

        <div class="row-wrap">
          <span
            class="badge"
            :class="
              botStatus?.enabled === false
                ? 'badge-bad'
                : botStatus?.status === 'WORKING'
                  ? 'badge-good'
                  : 'badge-low'
            "
          >
            {{
              botStatus?.enabled === false
                ? 'Channel: Nonaktif (WA_ENABLED=false)'
                : `Status: ${botStatus?.status ?? 'Memeriksa...'}`
            }}
          </span>
          <span v-if="botStatus?.me?.id" class="mono muted">{{ botStatus.me.id }}</span>
        </div>

        <div v-if="botStatus?.enabled === false" class="alert alert-warn">
          Channel WhatsApp (WAHA) sedang dinonaktifkan pada konfigurasi `.env` (mode Telegram saja atau belum diaktifkan).
        </div>

        <template v-else>
          <div class="row-wrap">
            <button type="button" class="btn btn-primary" @click="fetchQr">Tampilkan QR Pairing</button>
            <input
              v-model="pairingPhone"
              class="input"
              style="flex: 1; min-width: 180px"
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
        </template>
      </section>

      <!-- 1B. Telegram Bot Status & Live Token Config -->
      <section id="telegram-bot-card" class="card stack-md">
        <div class="row-wrap" style="justify-content: space-between">
          <h2 style="margin: 0; font-size: 1.2rem">Panel Admin — Telegram Bot</h2>
        </div>

        <div class="row-wrap">
          <span
            class="badge"
            :class="
              telegramStatus?.enabled === false
                ? 'badge-bad'
                : telegramStatus?.ok
                  ? 'badge-good'
                  : 'badge-low'
            "
          >
            {{
              telegramStatus?.enabled === false
                ? 'Channel: Nonaktif'
                : telegramStatus?.ok
                  ? `Aktif (${telegramStatus.mode})`
                  : 'Gangguan Koneksi Telegram'
            }}
          </span>
          <span v-if="telegramStatus?.source" class="badge">
            Sumber: {{ telegramStatus.source === 'admin_db' ? 'Admin Web' : '.env' }}
          </span>
          <span v-if="telegramStatus?.maskedToken" class="mono muted" style="font-size: 0.85rem">
            Token: {{ telegramStatus.maskedToken }}
          </span>
          <span v-if="telegramStatus?.bot?.username" class="mono">
            @{{ telegramStatus.bot.username }} (ID: {{ telegramStatus.bot.id }})
          </span>
        </div>

        <div v-if="telegramStatus?.updatedBy" class="muted" style="font-size: 0.82rem">
          Terakhir diubah via Admin Web oleh <strong>{{ telegramStatus.updatedBy }}</strong>
          <span v-if="telegramStatus.updatedAt"> ({{ telegramStatus.updatedAt }})</span>
        </div>

        <div v-if="telegramStatus?.enabled === false" class="alert alert-warn">
          Channel Telegram saat ini nonaktif. Centang <strong>Aktifkan Bot Telegram</strong> dan tempel token dari <strong>@BotFather</strong> di bawah untuk langsung mengaktifkannya tanpa edit `.env`.
        </div>
        <div v-else-if="telegramStatus?.error" class="alert alert-error">
          {{ telegramStatus.error }}
        </div>
        <div v-else-if="telegramStatus?.webhookUrl" class="muted mono" style="font-size: 0.85rem">
          Webhook URL: {{ telegramStatus.webhookUrl }}
        </div>

        <div v-if="telegramStatus?.miniAppUrl" class="muted mono" style="font-size: 0.85rem">
          Mini App URL: {{ telegramStatus.miniAppUrl }}
        </div>

        <form class="stack-sm" @submit.prevent="saveTelegramConfig">
          <div class="row-wrap">
            <label class="row-wrap">
              <input v-model="telegramConfigForm.enabled" type="checkbox" />
              Aktifkan Bot Telegram
            </label>
            <label class="row-wrap">
              <input v-model="telegramConfigForm.allowGroups" type="checkbox" />
              Izinkan Pesan Grup
            </label>
          </div>

          <div class="field">
            <label class="field-label" for="tg-mini-app-url">
              Mini App URL HTTPS (opsional — mis. link Cloudflare QuickTunnel atau domain HTTPS)
            </label>
            <input
              id="tg-mini-app-url"
              v-model="telegramConfigForm.miniAppUrl"
              type="url"
              class="input mono"
              autocomplete="off"
              placeholder="https://xxxx.trycloudflare.com"
            />
          </div>

          <div class="row-wrap">
            <input
              v-model="telegramConfigForm.botToken"
              :type="showTelegramToken ? 'text' : 'password'"
              class="input mono"
              style="flex: 1; min-width: 220px"
              autocomplete="off"
              :placeholder="
                telegramStatus?.hasToken
                  ? 'Kosongkan untuk tetap memakai token saat ini, atau tempel token baru (@BotFather)'
                  : 'Tempel token bot dari @BotFather (contoh: 123456789:AA...)'
              "
            />
            <button
              type="button"
              class="btn"
              @click="showTelegramToken = !showTelegramToken"
            >
              {{ showTelegramToken ? 'Sembunyikan' : 'Lihat Token' }}
            </button>
            <button
              type="submit"
              class="btn btn-primary"
              :disabled="savingTelegramConfig"
            >
              {{ savingTelegramConfig ? 'Menyimpan...' : 'Simpan & Terapkan Token' }}
            </button>
            <button
              v-if="telegramStatus?.source === 'admin_db'"
              type="button"
              class="btn btn-danger"
              :disabled="savingTelegramConfig"
              @click="resetTelegramConfigToEnv"
            >
              Reset ke .env
            </button>
          </div>
        </form>

        <div v-if="telegramConfigMessage" class="alert alert-warn">
          {{ telegramConfigMessage }}
        </div>
      </section>
    </div>

    <!-- 2. Binding Nomor Operator WhatsApp -->
    <section id="sec-wa-bind" class="card stack-md">
      <div class="page-header">
        <div>
          <h2 style="margin: 0; font-size: 1.15rem">Binding Nomor Operator WhatsApp</h2>
          <p class="page-subtitle">Daftarkan nomor HP operator agar bot WhatsApp mengizinkan perintah mutasi dan lapor.</p>
        </div>
      </div>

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

    <!-- 2B. Binding Operator Telegram & Antrean Persetujuan -->
    <section id="sec-tg-bind" class="card stack-md">
      <div class="page-header">
        <div>
          <h2 style="margin: 0; font-size: 1.15rem">Binding Operator Telegram</h2>
          <p class="page-subtitle">Setujui operator baru yang mengirim <span class="mono">/start</span> atau daftarkan User ID secara manual.</p>
        </div>
      </div>

      <div v-if="pendingTelegramUsers.length > 0" class="stack-sm">
        <h3 style="margin: 0; font-size: 1rem">Pengguna Telegram Menunggu Persetujuan</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>ID Telegram</th>
                <th>Akun / Username</th>
                <th>Nama Operator</th>
                <th>Role</th>
                <th>Izin</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in pendingTelegramUsers" :key="p.telegramUserId">
                <td class="mono">{{ p.telegramUserId }}</td>
                <td>
                  {{ p.displayName || '-' }}
                  <span v-if="p.username" class="muted">(@{{ p.username }})</span>
                </td>
                <td>
                  <input
                    v-model="pendingTelegramDrafts[p.telegramUserId]!.operatorName"
                    class="input"
                    style="min-width: 140px"
                    placeholder="Nama Operator"
                  />
                </td>
                <td>
                  <select
                    v-model="pendingTelegramDrafts[p.telegramUserId]!.role"
                    class="select"
                  >
                    <option value="teknisi">teknisi</option>
                    <option value="gudang">gudang</option>
                    <option value="admin">admin</option>
                    <option value="viewer">viewer</option>
                  </select>
                </td>
                <td>
                  <div class="row-wrap">
                    <label class="row-wrap">
                      <input
                        v-model="pendingTelegramDrafts[p.telegramUserId]!.allowOpname"
                        type="checkbox"
                      />
                      Opname
                    </label>
                    <label class="row-wrap">
                      <input
                        v-model="pendingTelegramDrafts[p.telegramUserId]!.allowWpl"
                        type="checkbox"
                      />
                      WPL
                    </label>
                  </div>
                </td>
                <td class="row-wrap">
                  <button
                    type="button"
                    class="btn btn-primary"
                    @click="approvePendingTelegram(p.telegramUserId)"
                  >
                    Setujui
                  </button>
                  <button
                    type="button"
                    class="btn"
                    @click="dismissPendingTelegram(p.telegramUserId)"
                  >
                    Abaikan
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div v-else class="muted" style="font-size: 0.9rem">
        Kirim <code>/start</code> ke bot Telegram Anda — pengguna baru akan muncul otomatis di sini untuk persetujuan 1-klik.
      </div>

      <form class="row-wrap" @submit.prevent="saveTelegramBinding">
        <input
          v-model="newTelegramBinding.telegramUserId"
          class="input"
          style="flex: 1; min-width: 170px"
          placeholder="Telegram User ID (angka)"
          required
        />
        <input
          v-model="newTelegramBinding.operatorName"
          class="input"
          style="flex: 1; min-width: 180px"
          placeholder="Nama Operator Telegram"
          required
        />
        <select v-model="newTelegramBinding.role" class="select" style="max-width: 140px">
          <option value="teknisi">teknisi</option>
          <option value="gudang">gudang</option>
          <option value="admin">admin</option>
          <option value="viewer">viewer</option>
        </select>
        <label class="row-wrap"><input v-model="newTelegramBinding.allowOpname" type="checkbox" /> Opname</label>
        <label class="row-wrap"><input v-model="newTelegramBinding.allowWpl" type="checkbox" /> WPL</label>
        <button type="submit" class="btn btn-primary">Simpan Telegram</button>
      </form>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>ID Telegram</th>
              <th>Username</th>
              <th>Nama Operator</th>
              <th>Role</th>
              <th>Izin</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="tb in telegramBindings" :key="tb.telegramUserId">
              <td class="mono">{{ tb.telegramUserId }}</td>
              <td>{{ tb.username ? `@${tb.username}` : '-' }}</td>
              <td>{{ tb.operatorName }}</td>
              <td>{{ tb.role }}</td>
              <td>
                {{ tb.allowOpname ? 'Opname ' : '' }}{{ tb.allowWpl ? 'WPL' : '' }}
              </td>
              <td>
                <span class="badge" :class="tb.active ? 'badge-good' : 'badge-bad'">
                  {{ tb.active ? 'Aktif' : 'Nonaktif' }}
                </span>
              </td>
              <td class="row-wrap">
                <button type="button" class="btn" @click="toggleTelegramBindingActive(tb)">
                  {{ tb.active ? 'Nonaktifkan' : 'Aktifkan' }}
                </button>
                <button
                  type="button"
                  class="btn btn-danger"
                  @click="removeTelegramBinding(tb.telegramUserId)"
                >
                  Hapus
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 3 & 4. Sync Master WPL + Akun Pengguna Web Side-by-Side -->
    <div id="sec-master-users" class="admin-two-col">
      <section class="card stack-md">
        <div>
          <h2 style="margin: 0; font-size: 1.15rem">Sinkronisasi Master Data WPL</h2>
          <p class="page-subtitle">Tarik daftar titik lokasi &amp; target terbaru dari Google Sheets Master eksternal.</p>
        </div>
        <form class="stack-sm" @submit.prevent="runMasterSync">
          <input
            v-model="masterSyncForm.urlOrId"
            class="input"
            placeholder="URL atau Spreadsheet ID Master Eksternal"
            required
          />
          <div class="row-wrap">
            <input
              v-model="masterSyncForm.tabName"
              class="input"
              style="flex: 1; min-width: 150px"
              placeholder="Nama Tab (opsional)"
            />
            <button type="submit" class="btn btn-primary">Jalankan Sync Master Sekarang</button>
          </div>
        </form>
      </section>

      <section class="card stack-md">
        <div>
          <h2 style="margin: 0; font-size: 1.15rem">Akun Pengguna Web ({{ users.length }})</h2>
          <p class="page-subtitle">Buat akun login baru untuk teknisi, petugas gudang, atau admin.</p>
        </div>
        <form class="stack-sm" @submit.prevent="createWebUser">
          <div class="row-wrap">
            <input
              v-model="newUser.username"
              class="input"
              style="flex: 1; min-width: 130px"
              placeholder="username"
              required
            />
            <input
              v-model="newUser.displayName"
              class="input"
              style="flex: 1; min-width: 150px"
              placeholder="Nama Tampil"
              required
            />
          </div>
          <div class="row-wrap">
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
          </div>
          <div class="row-wrap" style="justify-content: space-between">
            <div class="row-wrap">
              <label class="row-wrap"><input v-model="newUser.allowOpname" type="checkbox" /> Opname</label>
              <label class="row-wrap"><input v-model="newUser.allowWpl" type="checkbox" /> WPL</label>
            </div>
            <button type="submit" class="btn btn-primary">Tambah User</button>
          </div>
        </form>
      </section>
    </div>

    <!-- 5. Kelola FAQ SOP & Impor Data Pengadaan -->
    <section id="sec-faq-csv" class="card stack-md">
      <div class="page-header">
        <div>
          <h2 style="margin: 0; font-size: 1.15rem">
            Kelola FAQ SOP &amp; Impor Pengadaan Material ({{ sopList.length }} SOP)
          </h2>
          <p class="page-subtitle">
            Panduan yang ditambahkan di sini otomatis tersedia di halaman Web FAQ maupun perintah Bot <span class="mono">!faq</span>.
          </p>
        </div>
      </div>

      <div class="admin-two-col">
        <div class="stack-md">
          <form class="stack-sm" @submit.prevent="createSopItem">
            <div class="row-wrap">
              <input
                id="admin-sop-question"
                v-model="newSop.question"
                class="input"
                style="flex: 2; min-width: 200px"
                placeholder="Pertanyaan SOP baru..."
                required
              />
              <input
                id="admin-sop-keywords"
                v-model="newSop.keywords"
                class="input"
                style="flex: 1; min-width: 140px"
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

          <div
            class="stack-sm"
            style="border-top: 1px solid var(--border-hairline); padding-top: 14px"
          >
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
        </div>

        <div class="stack-sm">
          <strong style="font-size: 0.95rem">Daftar Panduan SOP Aktif ({{ sopList.length }})</strong>
          <div v-if="sopList.length === 0" class="muted" style="font-size: 0.9rem">
            Belum ada panduan SOP tersimpan.
          </div>
          <div v-else class="admin-scroll-list stack-sm">
            <div
              v-for="s in sopList"
              :key="s.id"
              class="card row-wrap"
              style="justify-content: space-between; background: var(--bg-canvas); padding: 12px 14px"
            >
              <div style="flex: 1; min-width: 180px">
                <strong>{{ s.question }}</strong>
                <div class="muted" style="font-size: 0.85rem">{{ s.answer }}</div>
              </div>
              <button type="button" class="btn btn-danger" @click="deleteSopItem(s.id)">Hapus</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
