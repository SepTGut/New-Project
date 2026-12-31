<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import ScreenshotLightbox, { LightboxItem } from '../components/ScreenshotLightbox.vue';
import { ATOMIC_QA_PAIRS, AtomicQaPair, GLOSSARY_TERMS } from '../data/docs/glossaryAndQa';
import {
  ROLE_QUICK_START,
  RoleQuickStart,
  SYSTEM_OVERVIEWS,
  WORKFLOW_GUIDES,
  WorkflowGuide
} from '../data/docs/systems';
import { TROUBLESHOOTING_ITEMS, TroubleshootingItem } from '../data/docs/troubleshooting';
import { VIDEO_GUIDES } from '../data/docs/videos';
import { useAuthStore } from '../stores/authStore';

type DocsTabId = 'home' | 'guides' | 'videos' | 'troubleshoot' | 'qa' | 'ai-pack';

interface AiPackFileMeta {
  id: 'llms-txt' | 'llms-full' | 'ai-kb' | 'bot-faq';
  filename: string;
  path: string;
  badge: string;
  title: string;
  desc: string;
  bestFor: string;
}

interface SearchResultEntry {
  key: string;
  type: string;
  badgeClass: string;
  title: string;
  snippet: string;
  action: () => void;
}

const VALID_TABS: readonly DocsTabId[] = ['home', 'guides', 'videos', 'troubleshoot', 'qa', 'ai-pack'];
const CHECKLIST_STORAGE_KEY = 'pkl_docs_checklist_v1';

const AI_PACK_FILES: AiPackFileMeta[] = [
  {
    id: 'llms-txt',
    filename: 'llms.txt',
    path: '/docs/llms.txt',
    badge: 'INDEX TXT',
    title: 'llms.txt — Daftar Isi AI Ringkas',
    desc: 'Peta singkat yang dikenali otomatis oleh alat AI modern untuk menunjuk ke basis pengetahuan lengkap.',
    bestFor: 'Indeks standar untuk crawler AI / dokumentasi web'
  },
  {
    id: 'llms-full',
    filename: 'llms-full.txt',
    path: '/docs/llms-full.txt',
    badge: 'TEKS LENGKAP',
    title: 'llms-full.txt — Buku Pengetahuan Lengkap AI',
    desc: 'Semua ringkasan 4 sistem, 8 panduan peran, 18 solusi kendala, 26 kamus istilah, dan 60 tanya-jawab dalam satu berkas teks polos.',
    bestFor: 'Upload ke Google NotebookLM, ChatGPT, Gemini, atau Claude'
  },
  {
    id: 'ai-kb',
    filename: 'ai-kb.json',
    path: '/docs/ai-kb.json',
    badge: 'DATA JSON',
    title: 'ai-kb.json — Basis Pengetahuan Terstruktur',
    desc: 'Data terstruktur lengkap dalam format JSON dengan alias kata kunci & salah ketik agar AI kecil (Ollama / RAG) akurat menjawab.',
    bestFor: 'RAG lokal, Ollama, Dify, Flowise, atau integrasi sistem'
  },
  {
    id: 'bot-faq',
    filename: 'opname-bot-sop-faq.json',
    path: '/docs/opname-bot-sop-faq.json',
    badge: 'DATASET BOT',
    title: 'opname-bot-sop-faq.json — Data FAQ Bot WA & Telegram',
    desc: 'Daftar tanya-jawab & solusi kendala berformat tabel faq_sop_items siap pakai di fitur !faq / /faq Bot Opname & WPL.',
    bestFor: 'Diimpor Admin ke database Bot WhatsApp & Telegram'
  }
];

const SYSTEM_LABELS: Record<string, string> = {
  kpm: 'KPM / Line Feeding',
  sttpp: 'STTPP',
  opname: 'Stock Opname',
  wpl: 'WPL & Bot'
};

const SYSTEM_BADGE_CLASS: Record<string, string> = {
  kpm: 'badge-neutral',
  sttpp: 'badge-good',
  opname: 'badge-low',
  wpl: 'badge-neutral'
};

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

function isValidTab(val: string): val is DocsTabId {
  return (VALID_TABS as readonly string[]).includes(val);
}

function readInitialTab(): DocsTabId {
  const qTab = typeof route.query.tab === 'string' ? route.query.tab.trim() : '';
  if (isValidTab(qTab)) return qTab;
  const hTab = route.hash.replace(/^#/, '').trim();
  if (isValidTab(hTab)) return hTab;
  return 'home';
}

function loadChecklistState(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, boolean>;
    }
    return {};
  } catch {
    return {};
  }
}

function saveChecklistState(next: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

const activeTab = ref<DocsTabId>(readInitialTab());
const globalQuery = ref('');
const searchInputEl = ref<HTMLInputElement | null>(null);
const searchFocused = ref(false);

// Guide Tab State
const guideSystemFilter = ref<string>('all');
const selectedGuideId = ref<string>(WORKFLOW_GUIDES[0]?.id ?? '');
const checkedSteps = ref<Record<string, boolean>>(loadChecklistState());

// Lightbox State
const modalItems = ref<LightboxItem[]>([]);
const modalIndex = ref(-1);

// Troubleshoot Tab State
const tsSystemFilter = ref<string>('all');
const tsQuery = ref('');
const selectedTsId = ref<string>(TROUBLESHOOTING_ITEMS[0]?.id ?? '');
const copiedTsId = ref('');

// Q&A & Glossary Tab State
const qaTopicFilter = ref<string>('all');
const qaQuery = ref('');
const openQaIds = ref<string[]>(ATOMIC_QA_PAIRS[0] ? [ATOMIC_QA_PAIRS[0].id] : []);
const copiedQaId = ref('');

// AI Pack Tab State
const activeAiFileId = ref<AiPackFileMeta['id']>('llms-full');
const aiFileCache = ref<Record<string, string>>({});
const aiFileLoading = ref(false);
const aiFileError = ref('');
const aiShowFullPreview = ref(false);
const copiedAiFileId = ref('');

// Video Panduan Tab State
const selectedVideoId = ref<string>(VIDEO_GUIDES[0]?.id ?? '');
const videoPlayerEl = ref<HTMLVideoElement | null>(null);

const activeVideo = computed(
  () => VIDEO_GUIDES.find((v) => v.id === selectedVideoId.value) ?? VIDEO_GUIDES[0] ?? null
);

function setActiveTab(tabId: DocsTabId): void {
  activeTab.value = tabId;
  const nextQuery = { ...route.query, tab: tabId };
  void router.replace({ query: nextQuery });
  if (typeof window !== 'undefined') {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function selectVideo(videoId: string): void {
  selectedVideoId.value = videoId;
  setActiveTab('videos');
}

function seekVideoTo(startSec: number): void {
  const el = videoPlayerEl.value;
  if (!el) return;
  el.currentTime = Number(startSec || 0);
  void el.play().catch(() => {});
}

function onGlobalKeyDown(e: KeyboardEvent): void {
  const activeEl = document.activeElement as HTMLElement | null;
  const tag = activeEl?.tagName?.toLowerCase();
  const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    searchInputEl.value?.focus();
    searchInputEl.value?.select();
  } else if (e.key === '/' && !isTyping && modalIndex.value < 0) {
    e.preventDefault();
    searchInputEl.value?.focus();
  } else if (e.key === 'Escape' && modalIndex.value < 0) {
    if (document.activeElement === searchInputEl.value || searchFocused.value) {
      globalQuery.value = '';
      searchFocused.value = false;
      searchInputEl.value?.blur();
    }
  }
}

watch(
  () => route.query.tab,
  (qVal) => {
    if (typeof qVal === 'string' && isValidTab(qVal) && qVal !== activeTab.value) {
      activeTab.value = qVal;
    }
  }
);

watch(activeTab, (tab) => {
  if (tab === 'ai-pack') {
    void ensureAiFileLoaded(activeAiFileId.value);
  }
});

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeyDown);
  if (activeTab.value === 'ai-pack') {
    void ensureAiFileLoaded(activeAiFileId.value);
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKeyDown);
});

// -----------------------------------------------------------------------------
// Global FIND Search
// -----------------------------------------------------------------------------
function normalizeText(value: unknown): string {
  return String(value ?? '').toLowerCase().trim();
}

const globalSearchResults = computed<SearchResultEntry[]>(() => {
  const q = normalizeText(globalQuery.value);
  if (q.length < 2) return [];

  const terms = q.split(/\s+/).filter(Boolean);
  const matchesAllTerms = (haystack: string) => terms.every((t) => haystack.includes(t));
  const results: SearchResultEntry[] = [];

  for (const guide of WORKFLOW_GUIDES) {
    for (let i = 0; i < guide.steps.length; i += 1) {
      const step = guide.steps[i];
      if (!step) continue;
      const hay = normalizeText(
        `${guide.title} ${guide.role} ${guide.systemId} ${step.title} ${step.description} ${(step.exactButtons ?? []).join(' ')}`
      );
      if (matchesAllTerms(hay)) {
        results.push({
          key: `guide-${guide.id}-${i}`,
          type: 'Panduan',
          badgeClass: 'badge-neutral',
          title: `${guide.role}: ${step.title}`,
          snippet: step.description,
          action: () => {
            guideSystemFilter.value = 'all';
            selectedGuideId.value = guide.id;
            setActiveTab('guides');
            searchFocused.value = false;
          }
        });
        break;
      }
    }
  }

  for (const ts of TROUBLESHOOTING_ITEMS) {
    const hay = normalizeText(
      `${ts.systemName} ${ts.systemId} ${ts.symptom} ${ts.causes.join(' ')} ${ts.steps.join(' ')} ${ts.escalateWhen}`
    );
    if (matchesAllTerms(hay)) {
      results.push({
        key: `ts-${ts.id}`,
        type: 'Kendala',
        badgeClass: 'badge-bad',
        title: `[${ts.systemName}] ${ts.symptom}`,
        snippet: ts.steps[0] ?? '',
        action: () => {
          tsSystemFilter.value = 'all';
          tsQuery.value = '';
          selectedTsId.value = ts.id;
          setActiveTab('troubleshoot');
          searchFocused.value = false;
        }
      });
    }
  }

  for (const g of GLOSSARY_TERMS) {
    const hay = normalizeText(`${g.term} ${g.system} ${g.aliases.join(' ')} ${g.meaning}`);
    if (matchesAllTerms(hay)) {
      results.push({
        key: `gloss-${g.term}`,
        type: 'Kamus',
        badgeClass: 'badge-low',
        title: g.term,
        snippet: g.meaning,
        action: () => {
          qaTopicFilter.value = 'all';
          qaQuery.value = (g.term.split('(')[0] ?? g.term).trim();
          setActiveTab('qa');
          searchFocused.value = false;
        }
      });
    }
  }

  for (const qa of ATOMIC_QA_PAIRS) {
    const hay = normalizeText(
      `${qa.system} ${qa.category} ${qa.question} ${qa.aliases.join(' ')} ${qa.short_answer} ${(qa.ui_labels ?? []).join(' ')}`
    );
    if (matchesAllTerms(hay)) {
      results.push({
        key: `qa-${qa.id}`,
        type: 'Tanya Jawab',
        badgeClass: 'badge-good',
        title: qa.question,
        snippet: qa.short_answer,
        action: () => {
          qaTopicFilter.value = 'all';
          qaQuery.value = '';
          if (!openQaIds.value.includes(qa.id)) {
            openQaIds.value = [qa.id, ...openQaIds.value];
          }
          setActiveTab('qa');
          searchFocused.value = false;
          setTimeout(() => {
            document.getElementById(`qa-card-${qa.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 80);
        }
      });
    }
  }

  for (const vid of VIDEO_GUIDES) {
    const hay = normalizeText(
      `${vid.title} ${vid.subtitle} ${vid.badge} ${vid.audience} ${vid.chapters.map((c) => c.title).join(' ')}`
    );
    if (matchesAllTerms(hay)) {
      results.push({
        key: `vid-${vid.id}`,
        type: 'Video',
        badgeClass: 'badge-low',
        title: `${vid.title} (${vid.durationLabel})`,
        snippet: vid.subtitle,
        action: () => {
          selectVideo(vid.id);
          searchFocused.value = false;
        }
      });
    }
  }

  return results;
});

function handleFindButtonClick(): void {
  if (globalQuery.value.trim()) {
    globalQuery.value = '';
    searchFocused.value = false;
  } else {
    searchInputEl.value?.focus();
    searchFocused.value = true;
  }
}

// -----------------------------------------------------------------------------
// Tab 1 Actions
// -----------------------------------------------------------------------------
function openSystemGuides(systemId: string): void {
  guideSystemFilter.value = systemId;
  const firstGuide = WORKFLOW_GUIDES.find((g) => g.systemId === systemId);
  if (firstGuide) selectedGuideId.value = firstGuide.id;
  setActiveTab('guides');
}

function openSystemTroubleshooting(systemId: string): void {
  tsSystemFilter.value = systemId;
  tsQuery.value = '';
  const firstTs = TROUBLESHOOTING_ITEMS.find((t) => t.systemId === systemId);
  if (firstTs) selectedTsId.value = firstTs.id;
  setActiveTab('troubleshoot');
}

function openRoleGuide(roleItem: Pick<RoleQuickStart, 'guideId'>): void {
  guideSystemFilter.value = 'all';
  selectedGuideId.value = roleItem.guideId;
  setActiveTab('guides');
}

// -----------------------------------------------------------------------------
// Tab 2: Guides & Interactive Step Checklist
// -----------------------------------------------------------------------------
const guideFilterOptions = computed(() => [
  { id: 'all', label: `Semua (${WORKFLOW_GUIDES.length})` },
  ...SYSTEM_OVERVIEWS.map((s) => ({
    id: s.id,
    label: `${s.shortName} (${WORKFLOW_GUIDES.filter((g) => g.systemId === s.id).length})`
  }))
]);

const filteredGuides = computed(() => {
  if (guideSystemFilter.value === 'all') return WORKFLOW_GUIDES;
  return WORKFLOW_GUIDES.filter((g) => g.systemId === guideSystemFilter.value);
});

watch(filteredGuides, (list) => {
  const first = list[0];
  if (first && !list.some((g) => g.id === selectedGuideId.value)) {
    selectedGuideId.value = first.id;
  }
});

const activeGuide = computed(
  () => filteredGuides.value.find((g) => g.id === selectedGuideId.value) ?? filteredGuides.value[0] ?? null
);

function stepCheckKey(guideId: string, stepIdx: number): string {
  return `${guideId}::${stepIdx}`;
}

function isStepChecked(guideId: string, stepIdx: number): boolean {
  return Boolean(checkedSteps.value[stepCheckKey(guideId, stepIdx)]);
}

function toggleStepChecked(guideId: string, stepIdx: number): void {
  const key = stepCheckKey(guideId, stepIdx);
  const next = { ...checkedSteps.value };
  if (next[key]) delete next[key];
  else next[key] = true;
  checkedSteps.value = next;
  saveChecklistState(next);
}

function countGuideCompleted(guide: WorkflowGuide | null): number {
  if (!guide) return 0;
  return guide.steps.reduce((acc, _, idx) => acc + (isStepChecked(guide.id, idx) ? 1 : 0), 0);
}

function resetGuideChecklist(guide: WorkflowGuide | null): void {
  if (!guide) return;
  const next = { ...checkedSteps.value };
  guide.steps.forEach((_, idx) => {
    delete next[stepCheckKey(guide.id, idx)];
  });
  checkedSteps.value = next;
  saveChecklistState(next);
}

const activeGuideScreenshots = computed<LightboxItem[]>(() => {
  if (!activeGuide.value) return [];
  const list: LightboxItem[] = [];
  activeGuide.value.steps.forEach((st, idx) => {
    if (st.screenshot) {
      list.push({
        src: st.screenshot.src,
        device: st.screenshot.device,
        stepIdx: idx,
        caption: `Langkah ${idx + 1}: ${st.screenshot.caption}`
      });
    }
  });
  return list;
});

function openScreenshotPreview(stepIdx: number): void {
  const items = activeGuideScreenshots.value;
  const foundIdx = items.findIndex((it) => it.stepIdx === stepIdx);
  if (foundIdx >= 0) {
    modalItems.value = items;
    modalIndex.value = foundIdx;
  }
}

const activeModalItem = computed<LightboxItem | null>(() => {
  const idx = modalIndex.value;
  if (idx < 0 || idx >= modalItems.value.length) return null;
  return modalItems.value[idx] ?? null;
});

// -----------------------------------------------------------------------------
// Tab 3: Troubleshooting Wizard
// -----------------------------------------------------------------------------
const filteredTroubleshooting = computed(() => {
  const q = normalizeText(tsQuery.value);
  return TROUBLESHOOTING_ITEMS.filter((item) => {
    if (tsSystemFilter.value !== 'all' && item.systemId !== tsSystemFilter.value) {
      return false;
    }
    if (!q) return true;
    const hay = normalizeText(
      `${item.systemName} ${item.symptom} ${item.causes.join(' ')} ${item.steps.join(' ')} ${item.escalateWhen}`
    );
    return q.split(/\s+/).every((term) => hay.includes(term));
  });
});

watch(filteredTroubleshooting, (list) => {
  const first = list[0];
  if (first && !list.some((item) => item.id === selectedTsId.value)) {
    selectedTsId.value = first.id;
  }
});

const selectedTsItem = computed(
  () =>
    filteredTroubleshooting.value.find((item) => item.id === selectedTsId.value) ??
    filteredTroubleshooting.value[0] ??
    null
);

async function copyTroubleshootSolution(item: TroubleshootingItem | null): Promise<void> {
  if (!item) return;
  const text = [
    `[${item.systemName}] ${item.symptom}`,
    '',
    'Penyebab:',
    ...item.causes.map((c) => `- ${c}`),
    '',
    'Langkah Perbaikan:',
    ...item.steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    `Hubungi Admin/IT: ${item.escalateWhen}`
  ].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    copiedTsId.value = item.id;
    setTimeout(() => {
      if (copiedTsId.value === item.id) copiedTsId.value = '';
    }, 2000);
  } catch {
    // Ignore clipboard errors cleanly
  }
}

// -----------------------------------------------------------------------------
// Tab 4: Glossary & Atomic Q&A
// -----------------------------------------------------------------------------
const qaTopicOptions = [
  { id: 'all', label: 'Semua Topik' },
  { id: 'kpm', label: 'KPM' },
  { id: 'sttpp', label: 'STTPP' },
  { id: 'opname', label: 'Stock Opname' },
  { id: 'wpl', label: 'WPL & Bot' },
  { id: 'general', label: 'Umum & Sheets' }
];

function matchesTopicBucket(systemText: string, bucket: string): boolean {
  if (bucket === 'all') return true;
  const s = normalizeText(systemText);
  if (bucket === 'kpm') return s.includes('kpm');
  if (bucket === 'sttpp') return s.includes('sttpp');
  if (bucket === 'opname') return s.includes('opname');
  if (bucket === 'wpl') return s.includes('wpl') || s.includes('bot') || s.includes('faq');
  if (bucket === 'general') {
    return s.includes('umum') || s.includes('semua') || s.includes('sheets') || s.includes('ai');
  }
  return true;
}

const filteredGlossary = computed(() => {
  const q = normalizeText(qaQuery.value);
  return GLOSSARY_TERMS.filter((g) => {
    if (!matchesTopicBucket(g.system, qaTopicFilter.value)) return false;
    if (!q) return true;
    const hay = normalizeText(`${g.term} ${g.system} ${g.aliases.join(' ')} ${g.meaning}`);
    return q.split(/\s+/).every((term) => hay.includes(term));
  });
});

const filteredQaPairs = computed(() => {
  const q = normalizeText(qaQuery.value);
  return ATOMIC_QA_PAIRS.filter((qa) => {
    if (!matchesTopicBucket(qa.system, qaTopicFilter.value)) return false;
    if (!q) return true;
    const hay = normalizeText(
      `${qa.id} ${qa.system} ${qa.category} ${qa.question} ${qa.aliases.join(' ')} ${qa.short_answer} ${(qa.steps ?? []).join(' ')} ${(qa.ui_labels ?? []).join(' ')}`
    );
    return q.split(/\s+/).every((term) => hay.includes(term));
  });
});

function toggleQaItem(id: string): void {
  if (openQaIds.value.includes(id)) {
    openQaIds.value = openQaIds.value.filter((x) => x !== id);
  } else {
    openQaIds.value = [...openQaIds.value, id];
  }
}

function expandAllQa(): void {
  openQaIds.value = filteredQaPairs.value.map((q) => q.id);
}

function collapseAllQa(): void {
  openQaIds.value = [];
}

async function copyQaAnswer(qa: AtomicQaPair): Promise<void> {
  const parts = [
    `[${qa.system}] ${qa.question}`,
    qa.short_answer,
    ...(qa.steps ?? []).map((s, idx) => `${idx + 1}. ${s}`)
  ];
  if (qa.ui_labels?.length) {
    parts.push(`Tombol / perintah terkait: ${qa.ui_labels.join(', ')}`);
  }
  try {
    await navigator.clipboard.writeText(parts.join('\n'));
    copiedQaId.value = qa.id;
    setTimeout(() => {
      if (copiedQaId.value === qa.id) copiedQaId.value = '';
    }, 2000);
  } catch {
    // Ignore clipboard error
  }
}

// -----------------------------------------------------------------------------
// Tab 5: AI Knowledge Pack & Bot FAQ Dataset
// -----------------------------------------------------------------------------
const activeAiFile = computed<AiPackFileMeta>(
  () => AI_PACK_FILES.find((f) => f.id === activeAiFileId.value) ?? AI_PACK_FILES[0]!
);

async function ensureAiFileLoaded(fileId: AiPackFileMeta['id']): Promise<string> {
  const meta = AI_PACK_FILES.find((f) => f.id === fileId);
  if (!meta) return '';
  const cached = aiFileCache.value[fileId];
  if (cached) return cached;

  aiFileLoading.value = true;
  aiFileError.value = '';
  try {
    const res = await fetch(meta.path, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`Gagal memuat ${meta.filename} (HTTP ${res.status})`);
    }
    const text = await res.text();
    aiFileCache.value = { ...aiFileCache.value, [fileId]: text };
    return text;
  } catch (err) {
    aiFileError.value = err instanceof Error ? err.message : 'Gagal memuat berkas AI Pack.';
    return '';
  } finally {
    aiFileLoading.value = false;
  }
}

function selectAiFile(fileId: AiPackFileMeta['id']): void {
  activeAiFileId.value = fileId;
  aiShowFullPreview.value = false;
  void ensureAiFileLoaded(fileId);
}

async function copyAiFileContent(fileId: AiPackFileMeta['id']): Promise<void> {
  const text = await ensureAiFileLoaded(fileId);
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copiedAiFileId.value = fileId;
    setTimeout(() => {
      if (copiedAiFileId.value === fileId) copiedAiFileId.value = '';
    }, 2200);
  } catch {
    // Ignore clipboard error
  }
}

const activeAiPreviewMeta = computed(() => {
  const raw = aiFileCache.value[activeAiFileId.value] ?? '';
  const limit = 24000;
  const isTruncated = !aiShowFullPreview.value && raw.length > limit;
  return {
    text: isTruncated ? raw.slice(0, limit) : raw,
    isTruncated,
    totalChars: raw.length,
    totalLines: raw ? raw.split('\n').length : 0,
    sizeKb: Math.max(1, Math.round(raw.length / 1024))
  };
});
</script>

<template>
  <div class="stack-md">
    <!-- Hero / Header Card -->
    <section class="card stack-md">
      <div class="page-header">
        <div>
          <h1 class="page-title">Pusat Panduan &amp; Video Operasional</h1>
          <p class="page-subtitle">
            Dokumentasi interaktif 4 sistem (KPM, STTPP, Stock Opname, WPL &amp; Bot) — by Internship Project.
          </p>
        </div>

        <div class="row-wrap">
          <RouterLink v-if="!auth.isAuthenticated" to="/login" class="btn btn-primary">
            Masuk ke Sistem
          </RouterLink>
          <button
            type="button"
            class="btn btn-accent"
            @click="setActiveTab('videos')"
          >
            Tonton Video Panduan
          </button>
          <button
            type="button"
            class="btn btn-danger"
            @click="setActiveTab('troubleshoot')"
          >
            Saya Punya Kendala
          </button>
        </div>
      </div>

      <!-- Tab Switcher -->
      <nav class="docs-tabs" aria-label="Bagian Dokumentasi">
        <button
          type="button"
          class="pill-btn docs-tab"
          :class="{ 'is-active': activeTab === 'home' }"
          @click="setActiveTab('home')"
        >
          Ringkasan
        </button>
        <button
          type="button"
          class="pill-btn docs-tab"
          :class="{ 'is-active': activeTab === 'guides' }"
          @click="setActiveTab('guides')"
        >
          Panduan Langkah ({{ WORKFLOW_GUIDES.length }})
        </button>
        <button
          type="button"
          class="pill-btn docs-tab"
          :class="{ 'is-active': activeTab === 'videos' }"
          @click="setActiveTab('videos')"
        >
          Video Panduan ({{ VIDEO_GUIDES.length }})
        </button>
        <button
          type="button"
          class="pill-btn docs-tab"
          :class="{ 'is-active': activeTab === 'troubleshoot' }"
          @click="setActiveTab('troubleshoot')"
        >
          Atasi Kendala ({{ TROUBLESHOOTING_ITEMS.length }})
        </button>
        <button
          type="button"
          class="pill-btn docs-tab"
          :class="{ 'is-active': activeTab === 'qa' }"
          @click="setActiveTab('qa')"
        >
          Tanya Jawab &amp; Kamus ({{ ATOMIC_QA_PAIRS.length + GLOSSARY_TERMS.length }})
        </button>
        <button
          type="button"
          class="pill-btn docs-tab"
          :class="{ 'is-active': activeTab === 'ai-pack' }"
          @click="setActiveTab('ai-pack')"
        >
          Paket AI ({{ AI_PACK_FILES.length }})
        </button>
      </nav>

      <!-- Global FIND Search -->
      <div class="stack-sm">
        <div class="row-wrap" style="justify-content: space-between">
          <span class="muted" style="font-size: 0.85rem">
            Tekan <span class="mono">Ctrl+K</span> atau ketik kata kunci (contoh: QR 2, !lapor, offline, kartu A4).
          </span>
          <span v-if="globalQuery.trim().length >= 2" class="badge badge-low">
            Ditemukan {{ globalSearchResults.length }} hasil
          </span>
        </div>

        <div class="row-wrap">
          <input
            ref="searchInputEl"
            v-model="globalQuery"
            type="search"
            class="input input-find"
            style="flex: 1; min-width: 220px"
            placeholder="FIND: cari tombol, solusi kendala, atau tanya jawab... (Ctrl+K)"
            aria-label="Cari di seluruh dokumentasi"
            @focus="searchFocused = true"
          />
          <button
            type="button"
            class="btn btn-accent"
            @click="handleFindButtonClick"
          >
            {{ globalQuery.trim() ? 'Bersihkan' : 'Cari Cepat' }}
          </button>
        </div>

        <div
          v-if="searchFocused && globalQuery.trim().length >= 2"
          class="docs-search-dropdown"
        >
          <div class="docs-search-dropdown-head">
            <span class="muted" style="font-size: 0.82rem; font-weight: 700">
              Ditemukan {{ globalSearchResults.length }} hasil untuk "{{ globalQuery }}"
            </span>
            <button
              type="button"
              class="btn docs-btn-sm"
              @click="searchFocused = false"
            >
              Tutup
            </button>
          </div>

          <div v-if="globalSearchResults.length === 0" class="muted" style="padding: 14px; font-size: 0.9rem">
            Belum ada kecocokan tepat. Coba kata lain seperti <b>QR</b>, <b>!lapor</b>, <b>kartu A4</b>, atau <b>offline</b>.
          </div>

          <button
            v-for="res in globalSearchResults.slice(0, 12)"
            :key="res.key"
            type="button"
            class="docs-search-result-btn"
            @click="res.action"
          >
            <div class="row-wrap">
              <span class="badge" :class="res.badgeClass">{{ res.type }}</span>
              <strong style="font-size: 0.93rem">{{ res.title }}</strong>
            </div>
            <span class="muted docs-line-clamp">{{ res.snippet }}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- =================================================================== -->
    <!-- TAB 1: RINGKASAN                                                    -->
    <!-- =================================================================== -->
    <div v-if="activeTab === 'home'" class="stack-md">
      <section class="card stack-md">
        <div>
          <h2 style="margin: 0; font-size: 1.15rem">1. Mulai Cepat Berdasarkan Peran Anda</h2>
          <p class="page-subtitle">Pilih peran tugas hari ini untuk langsung membuka panduan bergambar yang sesuai.</p>
        </div>

        <div class="docs-role-grid">
          <article
            v-for="roleItem in ROLE_QUICK_START"
            :key="roleItem.id"
            class="card stack-sm"
            style="background: var(--bg-canvas)"
          >
            <div>
              <span class="badge" :class="SYSTEM_BADGE_CLASS[roleItem.systemId] ?? 'badge-neutral'">
                {{ SYSTEM_LABELS[roleItem.systemId] ?? roleItem.systemId.toUpperCase() }}
              </span>
            </div>
            <strong style="font-size: 0.98rem">{{ roleItem.role }}</strong>
            <p class="muted" style="margin: 0; font-size: 0.86rem; flex: 1">{{ roleItem.summary }}</p>
            <button
              type="button"
              class="btn btn-primary"
              style="width: 100%; margin-top: 6px"
              @click="openRoleGuide(roleItem)"
            >
              Buka Panduan
            </button>
          </article>
        </div>
      </section>

      <section class="card stack-md">
        <div>
          <h2 style="margin: 0; font-size: 1.15rem">2. Mengenal 4 Sistem Utama &amp; Perbedaannya</h2>
          <p class="page-subtitle">Ringkasan agar tidak tertukar antara KPM, STTPP, Stock Opname, dan WPL &amp; Bot.</p>
        </div>

        <div class="admin-two-col">
          <article
            v-for="sys in SYSTEM_OVERVIEWS"
            :key="sys.id"
            class="card stack-sm"
            style="background: var(--bg-canvas)"
          >
            <div class="row-wrap" style="justify-content: space-between">
              <span class="badge" :class="SYSTEM_BADGE_CLASS[sys.id] ?? 'badge-neutral'">{{ sys.badge }}</span>
              <span class="badge badge-neutral mono">{{ sys.shortName }}</span>
            </div>

            <h3 style="margin: 0; font-size: 1.05rem">{{ sys.name }}</h3>
            <p style="margin: 0; font-size: 0.92rem">{{ sys.whatIsIt }}</p>

            <div class="alert alert-warn" style="font-size: 0.88rem">
              <strong>Perbedaan Utama:</strong> {{ sys.difference }}
            </div>

            <div class="stack-sm">
              <strong style="font-size: 0.8rem; text-transform: uppercase" class="muted">Tempat Membuka</strong>
              <ul style="margin: 0; padding-left: 18px; font-size: 0.88rem">
                <li v-for="loc in sys.whereToOpen" :key="`${sys.id}-loc-${loc}`">{{ loc }}</li>
              </ul>
            </div>

            <div class="stack-sm">
              <strong style="font-size: 0.8rem; text-transform: uppercase" class="muted">Alur Singkat 1 Menit</strong>
              <ol class="docs-flow-list">
                <li v-for="(flow, idx) in sys.quickFlow" :key="`${sys.id}-flow-${idx}-${flow}`" class="docs-flow-item">
                  <span class="badge badge-neutral">{{ idx + 1 }}</span>
                  <span>{{ flow }}</span>
                </li>
              </ol>
            </div>

            <div class="row-wrap" style="margin-top: auto; padding-top: 8px; border-top: 1px solid var(--border-hairline)">
              <button
                type="button"
                class="btn btn-primary"
                @click="openSystemGuides(sys.id)"
              >
                Lihat Panduan
              </button>
              <button
                type="button"
                class="btn"
                @click="openSystemTroubleshooting(sys.id)"
              >
                Solusi Kendala
              </button>
            </div>
          </article>
        </div>
      </section>

      <section class="card stack-md">
        <div>
          <h2 style="margin: 0; font-size: 1.15rem">3. Tabel Perbandingan 4 Sistem</h2>
          <p class="page-subtitle">Rujukan cepat memilih sistem sesuai kebutuhan operasional lapangan.</p>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Sistem</th>
                <th>Fokus Utama</th>
                <th>Tempat Akses Utama</th>
                <th>Peran Pengguna</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="sys in SYSTEM_OVERVIEWS" :key="sys.id">
                <td><strong>{{ sys.shortName }}</strong></td>
                <td>{{ sys.tagline }}</td>
                <td>{{ sys.whereToOpen[0] }}</td>
                <td>{{ sys.roles.join(', ') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <!-- =================================================================== -->
    <!-- TAB 2: PANDUAN LANGKAH DEMI LANGKAH                                 -->
    <!-- =================================================================== -->
    <div v-else-if="activeTab === 'guides'" class="stack-md">
      <section class="card stack-md">
        <div class="page-header">
          <div>
            <h2 style="margin: 0; font-size: 1.2rem">Panduan Langkah demi Langkah</h2>
            <p class="page-subtitle">Pilih sistem atau peran di kiri lalu centang langkah yang sudah selesai.</p>
          </div>
          <div class="filter-pills">
            <button
              v-for="opt in guideFilterOptions"
              :key="opt.id"
              type="button"
              class="pill-btn"
              :class="{ 'is-active': guideSystemFilter === opt.id }"
              @click="guideSystemFilter = opt.id"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>
      </section>

      <div class="docs-split">
        <aside class="docs-sidebar-list">
          <strong class="muted" style="font-size: 0.78rem; text-transform: uppercase; padding: 0 4px">
            Daftar Panduan Peran ({{ filteredGuides.length }})
          </strong>
          <button
            v-for="guide in filteredGuides"
            :key="guide.id"
            type="button"
            class="docs-list-btn"
            :class="{ 'is-active': activeGuide?.id === guide.id }"
            @click="selectedGuideId = guide.id"
          >
            <div class="row-wrap" style="justify-content: space-between; width: 100%">
              <span class="badge" :class="SYSTEM_BADGE_CLASS[guide.systemId] ?? 'badge-neutral'">
                {{ SYSTEM_LABELS[guide.systemId] ?? guide.systemId.toUpperCase() }}
              </span>
              <span class="muted" style="font-size: 0.78rem">{{ guide.estimatedTime }}</span>
            </div>
            <strong style="font-size: 0.92rem; text-align: left">{{ guide.title }}</strong>
            <div class="row-wrap" style="justify-content: space-between; width: 100%; font-size: 0.78rem">
              <span class="muted">Peran: {{ guide.role }}</span>
              <span class="badge badge-good">{{ countGuideCompleted(guide) }}/{{ guide.steps.length }} selesai</span>
            </div>
          </button>
        </aside>

        <div v-if="activeGuide" class="stack-md">
          <section class="card stack-md">
            <div class="page-header">
              <div class="stack-sm">
                <div class="row-wrap">
                  <span class="badge" :class="SYSTEM_BADGE_CLASS[activeGuide.systemId] ?? 'badge-neutral'">
                    {{ SYSTEM_LABELS[activeGuide.systemId] ?? activeGuide.systemId.toUpperCase() }}
                  </span>
                  <span class="muted" style="font-size: 0.84rem">Untuk: {{ activeGuide.audience }}</span>
                </div>
                <h3 style="margin: 0; font-size: 1.15rem">{{ activeGuide.title }}</h3>
              </div>
              <button
                type="button"
                class="btn docs-btn-sm"
                @click="resetGuideChecklist(activeGuide)"
              >
                Reset Centang
              </button>
            </div>

            <div class="stack-sm">
              <div class="row-wrap" style="justify-content: space-between; font-size: 0.84rem">
                <span class="muted">Progres praktik (tersimpan otomatis di browser)</span>
                <span class="badge badge-good">
                  {{ countGuideCompleted(activeGuide) }} dari {{ activeGuide.steps.length }} langkah selesai
                </span>
              </div>
              <div class="progress-track">
                <div
                  class="progress-fill progress-fill--done"
                  :style="{ width: `${Math.round((countGuideCompleted(activeGuide) / activeGuide.steps.length) * 100)}%` }"
                />
              </div>
            </div>
          </section>

          <article
            v-for="(step, idx) in activeGuide.steps"
            :key="`${activeGuide.id}-${idx}`"
            class="card docs-step-card"
            :class="{ 'docs-step-card--checked': isStepChecked(activeGuide.id, idx) }"
          >
            <input
              type="checkbox"
              :checked="isStepChecked(activeGuide.id, idx)"
              :aria-label="`Tandai Langkah ${idx + 1} selesai`"
              class="docs-step-checkbox"
              @change="toggleStepChecked(activeGuide.id, idx)"
            />

            <div class="stack-sm" style="flex: 1; min-width: 0">
              <div class="row-wrap">
                <span
                  class="badge"
                  :class="isStepChecked(activeGuide.id, idx) ? 'badge-good' : 'badge-neutral'"
                >
                  Langkah {{ idx + 1 }}
                </span>
                <strong style="font-size: 1rem">{{ step.title }}</strong>
              </div>

              <p style="margin: 0; font-size: 0.93rem">{{ step.description }}</p>

              <div v-if="step.exactButtons?.length" class="row-wrap">
                <span class="muted" style="font-size: 0.8rem; font-weight: 700">Tombol / menu di layar:</span>
                <span
                  v-for="btn in step.exactButtons"
                  :key="btn"
                  class="badge badge-neutral mono"
                >
                  {{ btn }}
                </span>
              </div>

              <div v-if="step.tip" class="alert alert-warn" style="font-size: 0.88rem">
                <strong>Tips Penting:</strong> {{ step.tip }}
              </div>

              <div v-if="step.screenshot" class="docs-shot-box">
                <div class="docs-shot-head">
                  <div class="row-wrap" style="min-width: 0; flex: 1">
                    <span
                      class="badge"
                      :class="step.screenshot.device === 'mobile' ? 'badge-good' : 'badge-neutral'"
                    >
                      {{ step.screenshot.device === 'mobile' ? 'HP' : 'PC' }}
                    </span>
                    <span style="font-size: 0.82rem; font-weight: 600">{{ step.screenshot.caption }}</span>
                  </div>
                  <button
                    type="button"
                    class="btn btn-primary docs-btn-sm"
                    @click="openScreenshotPreview(idx)"
                  >
                    Perbesar
                  </button>
                </div>

                <button
                  type="button"
                  class="docs-shot-thumb-btn"
                  @click="openScreenshotPreview(idx)"
                >
                  <img
                    :src="step.screenshot.src"
                    :alt="step.screenshot.caption"
                    loading="lazy"
                    class="docs-shot-thumb"
                  />
                </button>
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>

    <!-- =================================================================== -->
    <!-- TAB 3: VIDEO PANDUAN                                                -->
    <!-- =================================================================== -->
    <div v-else-if="activeTab === 'videos'" class="stack-md">
      <section class="card">
        <div class="page-header">
          <div>
            <h2 style="margin: 0; font-size: 1.2rem">Video Panduan &amp; Ringkasan Eksekutif (Full HD MP4)</h2>
            <p class="page-subtitle">
              Dilengkapi rekaman layar UI nyata, narasi Bahasa Indonesia, subtitle (.vtt), lompat bab, &amp; unduhan MP4.
            </p>
          </div>
          <span class="badge badge-good">1920×1080 · 0 Rahasia / PIN</span>
        </div>
      </section>

      <div class="docs-split">
        <aside class="docs-sidebar-list">
          <strong class="muted" style="font-size: 0.78rem; text-transform: uppercase; padding: 0 4px">
            Daftar Video ({{ VIDEO_GUIDES.length }})
          </strong>
          <button
            v-for="vid in VIDEO_GUIDES"
            :key="vid.id"
            type="button"
            class="docs-list-btn"
            :class="{ 'is-active': activeVideo?.id === vid.id }"
            @click="selectedVideoId = vid.id"
          >
            <img
              :src="vid.poster"
              :alt="vid.title"
              class="docs-video-poster-thumb"
            />
            <div class="row-wrap" style="justify-content: space-between; width: 100%">
              <span class="badge" :class="SYSTEM_BADGE_CLASS[vid.systemId] ?? 'badge-neutral'">
                {{ vid.badge }}
              </span>
              <span class="badge badge-neutral mono">{{ vid.durationLabel }} · {{ vid.sizeLabel }}</span>
            </div>
            <strong style="font-size: 0.92rem; text-align: left">{{ vid.title }}</strong>
            <span class="muted docs-line-clamp" style="text-align: left">{{ vid.subtitle }}</span>
          </button>
        </aside>

        <div v-if="activeVideo" class="stack-md">
          <section class="card stack-md">
            <div class="row-wrap" style="justify-content: space-between">
              <div class="row-wrap">
                <span class="badge" :class="SYSTEM_BADGE_CLASS[activeVideo.systemId] ?? 'badge-neutral'">
                  {{ activeVideo.badge }}
                </span>
                <span class="badge badge-good mono">{{ activeVideo.durationLabel }}</span>
                <span class="badge badge-neutral mono">{{ activeVideo.sizeLabel }}</span>
              </div>
              <span class="muted" style="font-size: 0.84rem">Untuk: {{ activeVideo.audience }}</span>
            </div>

            <div>
              <h3 style="margin: 0 0 4px; font-size: 1.15rem">{{ activeVideo.title }}</h3>
              <p class="muted" style="margin: 0; font-size: 0.92rem">{{ activeVideo.subtitle }}</p>
            </div>

            <video
              ref="videoPlayerEl"
              :key="activeVideo.id"
              :src="activeVideo.src"
              :poster="activeVideo.poster"
              controls
              preload="metadata"
              playsinline
              class="docs-video-player"
            >
              <track
                kind="subtitles"
                srclang="id"
                label="Bahasa Indonesia"
                :src="activeVideo.vtt"
                default
              />
            </video>

            <div class="row-wrap">
              <a
                :href="activeVideo.src"
                :download="activeVideo.filename"
                class="btn btn-primary"
              >
                Unduh MP4 ({{ activeVideo.sizeLabel }})
              </a>
              <a
                :href="activeVideo.vtt"
                :download="`${activeVideo.id}.vtt`"
                class="btn"
              >
                Unduh Subtitle (.vtt)
              </a>
              <button
                type="button"
                class="btn"
                @click="openRoleGuide({ guideId: activeVideo.guideId })"
              >
                Buka Panduan Teks
              </button>
            </div>
          </section>

          <section class="card stack-sm">
            <div>
              <h4 style="margin: 0; font-size: 0.98rem">Daftar Bab Video (Klik untuk Lompat Waktu)</h4>
              <p class="page-subtitle">Pilih bagian tertentu untuk langsung menuju menit terkait.</p>
            </div>
            <div class="docs-chapters">
              <button
                v-for="ch in activeVideo.chapters"
                :key="`${activeVideo.id}-${ch.title}`"
                type="button"
                class="pill-btn"
                @click="seekVideoTo(ch.startSec)"
              >
                <span class="mono">[{{ ch.timeLabel }}]</span>
                <span>{{ ch.title }}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>

    <!-- =================================================================== -->
    <!-- TAB 4: ATASI KENDALA NON-IT                                         -->
    <!-- =================================================================== -->
    <div v-else-if="activeTab === 'troubleshoot'" class="stack-md">
      <section class="card stack-md">
        <div class="page-header">
          <div>
            <h2 style="margin: 0; font-size: 1.2rem">Panduan Cepat Mengatasi Kendala Harian (Non-IT)</h2>
            <p class="page-subtitle">Pilih sistem, pilih gejala yang dialami, lalu ikuti solusi aman langkah demi langkah.</p>
          </div>
          <input
            v-model="tsQuery"
            type="search"
            class="input input-find"
            style="max-width: 320px"
            placeholder="FIND: filter gejala (QR, offline, gembok)..."
            aria-label="Filter gejala kendala"
          />
        </div>

        <div class="filter-pills">
          <button
            type="button"
            class="pill-btn"
            :class="{ 'is-active': tsSystemFilter === 'all' }"
            @click="tsSystemFilter = 'all'"
          >
            Semua Sistem ({{ TROUBLESHOOTING_ITEMS.length }})
          </button>
          <button
            v-for="sys in SYSTEM_OVERVIEWS"
            :key="sys.id"
            type="button"
            class="pill-btn"
            :class="{ 'is-active': tsSystemFilter === sys.id }"
            @click="tsSystemFilter = sys.id"
          >
            {{ sys.shortName }} ({{ TROUBLESHOOTING_ITEMS.filter((t) => t.systemId === sys.id).length }})
          </button>
        </div>
      </section>

      <div class="docs-split">
        <aside class="docs-sidebar-list">
          <strong class="muted" style="font-size: 0.78rem; text-transform: uppercase; padding: 0 4px">
            Pilih Gejala ({{ filteredTroubleshooting.length }})
          </strong>
          <div v-if="filteredTroubleshooting.length === 0" class="card muted">
            Tidak ada gejala yang cocok dengan "{{ tsQuery }}".
          </div>
          <button
            v-for="item in filteredTroubleshooting"
            :key="item.id"
            type="button"
            class="docs-list-btn"
            :class="{ 'is-active': selectedTsItem?.id === item.id }"
            @click="selectedTsId = item.id"
          >
            <span class="badge" :class="SYSTEM_BADGE_CLASS[item.systemId] ?? 'badge-neutral'">
              {{ item.systemName }}
            </span>
            <strong style="font-size: 0.92rem; text-align: left">{{ item.symptom }}</strong>
          </button>
        </aside>

        <section v-if="selectedTsItem" class="card stack-md">
          <div class="page-header" style="padding-bottom: 12px; border-bottom: 1px solid var(--border-hairline)">
            <div class="stack-sm">
              <div>
                <span class="badge badge-bad">Solusi untuk {{ selectedTsItem.systemName }}</span>
              </div>
              <h3 style="margin: 0; font-size: 1.12rem">{{ selectedTsItem.symptom }}</h3>
            </div>
            <button
              type="button"
              class="btn docs-btn-sm"
              @click="copyTroubleshootSolution(selectedTsItem)"
            >
              {{ copiedTsId === selectedTsItem.id ? 'Tersalin' : 'Salin Solusi' }}
            </button>
          </div>

          <div class="stack-sm">
            <strong class="muted" style="font-size: 0.8rem; text-transform: uppercase">Mengapa Ini Terjadi</strong>
            <ul style="margin: 0; padding-left: 18px; font-size: 0.93rem">
              <li v-for="c in selectedTsItem.causes" :key="`${selectedTsItem.id}-cause-${c}`">{{ c }}</li>
            </ul>
          </div>

          <div class="stack-sm">
            <strong class="muted" style="font-size: 0.8rem; text-transform: uppercase">Cara Mengatasinya Sendiri</strong>
            <ol class="docs-flow-list">
              <li
                v-for="(s, idx) in selectedTsItem.steps"
                :key="`${selectedTsItem.id}-step-${s}`"
                class="status-list-row"
                style="justify-content: flex-start"
              >
                <span class="badge badge-good">{{ idx + 1 }}</span>
                <span style="font-size: 0.93rem">{{ s }}</span>
              </li>
            </ol>
          </div>

          <div class="alert alert-error">
            <strong style="display: block; font-size: 0.8rem; text-transform: uppercase; margin-bottom: 4px">
              Kapan Harus Menghubungi Admin / IT
            </strong>
            <span>{{ selectedTsItem.escalateWhen }}</span>
          </div>
        </section>
      </div>
    </div>

    <!-- =================================================================== -->
    <!-- TAB 5: TANYA JAWAB & KAMUS                                          -->
    <!-- =================================================================== -->
    <div v-else-if="activeTab === 'qa'" class="stack-md">
      <section class="card stack-md">
        <div class="page-header">
          <div>
            <h2 style="margin: 0; font-size: 1.2rem">
              Kamus Istilah &amp; {{ ATOMIC_QA_PAIRS.length }} Tanya Jawab Harian
            </h2>
            <p class="page-subtitle">
              Mendukung kata kunci sehari-hari &amp; perintah bot seperti <span class="mono">!lapor</span>, <span class="mono">!opname</span>, <b>QR 2</b>, atau <b>kartu A4</b>.
            </p>
          </div>
          <input
            v-model="qaQuery"
            type="search"
            class="input input-find"
            style="max-width: 340px"
            placeholder="FIND: cari istilah, perintah bot, atau tanya jawab..."
            aria-label="Filter tanya jawab dan kamus"
          />
        </div>

        <div class="filter-pills">
          <button
            v-for="top in qaTopicOptions"
            :key="top.id"
            type="button"
            class="pill-btn"
            :class="{ 'is-active': qaTopicFilter === top.id }"
            @click="qaTopicFilter = top.id"
          >
            {{ top.label }}
          </button>
        </div>
      </section>

      <section class="card stack-md">
        <div class="page-header">
          <h3 style="margin: 0; font-size: 1.1rem">
            Daftar Tanya Jawab ({{ filteredQaPairs.length }} dari {{ ATOMIC_QA_PAIRS.length }})
          </h3>
          <div class="row-wrap">
            <button type="button" class="btn docs-btn-sm" @click="expandAllQa">Buka Semua</button>
            <button type="button" class="btn docs-btn-sm" @click="collapseAllQa">Tutup Semua</button>
          </div>
        </div>

        <div v-if="filteredQaPairs.length === 0" class="muted">
          Tidak ada pertanyaan yang cocok dengan "{{ qaQuery }}".
        </div>

        <div class="stack-sm">
          <article
            v-for="qa in filteredQaPairs"
            :id="`qa-card-${qa.id}`"
            :key="qa.id"
            class="docs-qa-card"
          >
            <button
              type="button"
              class="docs-qa-trigger"
              @click="toggleQaItem(qa.id)"
            >
              <div class="stack-sm" style="flex: 1; min-width: 0; text-align: left">
                <div class="row-wrap">
                  <span class="badge badge-neutral">{{ qa.system }}</span>
                  <span class="badge badge-low">{{ qa.category }}</span>
                </div>
                <strong style="font-size: 0.96rem">{{ qa.question }}</strong>
              </div>
              <span class="btn docs-btn-sm">{{ openQaIds.includes(qa.id) ? 'Tutup' : 'Lihat' }}</span>
            </button>

            <div v-if="openQaIds.includes(qa.id)" class="docs-qa-body">
              <p style="margin: 0; font-weight: 500">{{ qa.short_answer }}</p>
              <ol v-if="qa.steps?.length" style="margin: 0; padding-left: 20px; font-size: 0.9rem">
                <li v-for="st in qa.steps" :key="`${qa.id}-step-${st}`">{{ st }}</li>
              </ol>
              <div class="row-wrap" style="justify-content: space-between">
                <div v-if="qa.ui_labels?.length" class="row-wrap">
                  <span class="muted" style="font-size: 0.8rem; font-weight: 700">Menu / Perintah:</span>
                  <span v-for="lbl in qa.ui_labels" :key="lbl" class="badge badge-neutral mono">
                    {{ lbl }}
                  </span>
                </div>
                <button type="button" class="btn docs-btn-sm" @click="copyQaAnswer(qa)">
                  {{ copiedQaId === qa.id ? 'Tersalin' : 'Salin Jawaban' }}
                </button>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section class="card stack-md">
        <h3 style="margin: 0; font-size: 1.1rem">
          Kamus Istilah Lapangan ({{ filteredGlossary.length }})
        </h3>
        <div v-if="filteredGlossary.length === 0" class="muted">
          Tidak ada istilah kamus yang cocok dengan pencarian Anda.
        </div>
        <div class="grid-cards">
          <article
            v-for="g in filteredGlossary"
            :key="g.term"
            class="card stack-sm"
            style="background: var(--bg-canvas)"
          >
            <div>
              <span class="badge badge-good">{{ g.system }}</span>
            </div>
            <strong style="font-size: 0.98rem">{{ g.term }}</strong>
            <p class="muted" style="margin: 0; font-size: 0.88rem; flex: 1">{{ g.meaning }}</p>
            <div class="row-wrap" style="gap: 6px">
              <span v-for="al in g.aliases" :key="al" class="badge badge-neutral">
                {{ al }}
              </span>
            </div>
          </article>
        </div>
      </section>
    </div>

    <!-- =================================================================== -->
    <!-- TAB 6: PAKET AI                                                     -->
    <!-- =================================================================== -->
    <div v-else-if="activeTab === 'ai-pack'" class="stack-md">
      <section class="card stack-sm">
        <h2 style="margin: 0; font-size: 1.2rem">Paket Pengetahuan AI &amp; Dataset FAQ Bot Opname/WPL</h2>
        <p class="muted" style="margin: 0; font-size: 0.92rem">
          Seluruh panduan dikemas menjadi berkas teks/JSON terstruktur agar AI umum (NotebookLM, ChatGPT, Gemini, maupun Ollama lokal) menjawab akurat sesuai tombol asli.
        </p>
        <div class="alert alert-good" style="font-size: 0.88rem">
          <strong>Aman Dibagikan:</strong> Seluruh password, PIN, script ID, dan token API sudah diredaksi.
        </div>
      </section>

      <div class="admin-two-col">
        <article
          v-for="file in AI_PACK_FILES"
          :key="file.id"
          class="card stack-sm"
          :style="activeAiFileId === file.id ? 'border: 2px solid var(--brand-primary); background: var(--bg-subtle)' : ''"
        >
          <div class="row-wrap" style="justify-content: space-between">
            <span class="badge badge-low">{{ file.badge }}</span>
            <span class="mono muted" style="font-size: 0.82rem">{{ file.filename }}</span>
          </div>
          <strong style="font-size: 1rem">{{ file.title }}</strong>
          <p class="muted" style="margin: 0; font-size: 0.88rem">{{ file.desc }}</p>
          <div style="font-size: 0.82rem; font-weight: 700; color: var(--status-good)">
            Cocok untuk: {{ file.bestFor }}
          </div>
          <div class="row-wrap" style="margin-top: auto; padding-top: 8px; border-top: 1px solid var(--border-hairline)">
            <button type="button" class="btn btn-primary docs-btn-sm" @click="selectAiFile(file.id)">
              Pratinjau
            </button>
            <button type="button" class="btn docs-btn-sm" @click="copyAiFileContent(file.id)">
              {{ copiedAiFileId === file.id ? 'Tersalin' : 'Salin Isi' }}
            </button>
            <a :href="file.path" :download="file.filename" class="btn docs-btn-sm">Unduh</a>
          </div>
        </article>
      </div>

      <section class="card stack-md">
        <div class="page-header">
          <div class="row-wrap">
            <strong>Pratinjau: {{ activeAiFile.filename }}</strong>
            <span v-if="!aiFileLoading && activeAiPreviewMeta.totalChars > 0" class="badge badge-neutral">
              ~{{ activeAiPreviewMeta.sizeKb }} KB · {{ activeAiPreviewMeta.totalLines }} baris
            </span>
          </div>
          <div class="row-wrap">
            <button
              v-if="activeAiPreviewMeta.isTruncated"
              type="button"
              class="btn docs-btn-sm"
              @click="aiShowFullPreview = true"
            >
              Tampilkan Semua Teks
            </button>
            <button
              type="button"
              class="btn btn-primary docs-btn-sm"
              @click="copyAiFileContent(activeAiFile.id)"
            >
              {{ copiedAiFileId === activeAiFile.id ? 'Tersalin' : 'Salin Semua' }}
            </button>
          </div>
        </div>

        <div v-if="aiFileLoading" class="muted" style="text-align: center; padding: 24px 0">
          Memuat isi {{ activeAiFile.filename }}...
        </div>
        <div v-else-if="aiFileError" class="alert alert-error">
          {{ aiFileError }}
        </div>
        <pre v-else class="docs-pre-box">{{ activeAiPreviewMeta.text }}</pre>
      </section>
    </div>

    <ScreenshotLightbox
      :item="activeModalItem"
      :has-prev="modalIndex > 0"
      :has-next="modalIndex >= 0 && modalIndex < modalItems.length - 1"
      @close="modalIndex = -1"
      @prev="modalIndex = Math.max(0, modalIndex - 1)"
      @next="modalIndex = Math.min(modalItems.length - 1, modalIndex + 1)"
    />
  </div>
</template>
