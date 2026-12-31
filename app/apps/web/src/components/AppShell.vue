<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/authStore';
import { useOutboxStore } from '../stores/outboxStore';
import AboutModal from './AboutModal.vue';

const auth = useAuthStore();
const outbox = useOutboxStore();
const route = useRoute();
const router = useRouter();
const showAbout = ref(false);

const pageTitle = computed(() => {
  const metaTitle = route.meta?.title;
  return typeof metaTitle === 'string' && metaTitle ? metaTitle : 'Opname & WPL';
});

function isNavActive(
  section: 'home' | 'opname' | 'wpl' | 'rekap' | 'faq' | 'panduan' | 'outbox' | 'admin'
): boolean {
  const path = route.path;
  if (section === 'home') return path === '/';
  if (section === 'opname') return path.startsWith('/opname');
  if (section === 'wpl') return path === '/wpl' || path.startsWith('/wpl/lapor');
  if (section === 'rekap') return path.startsWith('/wpl/rekap');
  if (section === 'faq') return path.startsWith('/faq');
  if (section === 'panduan') return path.startsWith('/panduan');
  if (section === 'outbox') return path.startsWith('/outbox');
  if (section === 'admin') return path.startsWith('/admin');
  return false;
}

async function handleLogout() {
  await auth.logout();
  await router.push({ name: 'login' });
}
</script>

<template>
  <div :class="auth.isAuthenticated ? 'app-shell app-shell--authed' : 'app-shell app-shell--guest'">
    <aside
      v-if="auth.isAuthenticated"
      class="app-sidebar no-print"
      aria-label="Navigasi Utama"
    >
      <RouterLink to="/" class="sidebar-brand" active-class="">
        <span class="sidebar-logo-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
            <line x1="12" y1="22.08" x2="12" y2="12" />
          </svg>
        </span>
        <span class="sidebar-brand-text">
          <span class="sidebar-brand-name">Opname &amp; WPL</span>
          <span class="sidebar-brand-sub">Companion PWA</span>
        </span>
      </RouterLink>

      <div class="sidebar-scroll">
        <div class="sidebar-group">
          <div class="sidebar-section-label">Utama</div>
          <nav class="sidebar-nav" aria-label="Menu Utama">
            <RouterLink
              to="/"
              class="sidebar-link"
              active-class=""
              :class="{ 'is-active': isNavActive('home') }"
            >
              <svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span>Beranda</span>
            </RouterLink>
          </nav>
        </div>

        <div class="sidebar-group">
          <div class="sidebar-section-label">Operasional</div>
          <nav class="sidebar-nav" aria-label="Menu Operasional">
            <RouterLink
              v-if="auth.canReadOpname"
              to="/opname"
              class="sidebar-link"
              active-class=""
              :class="{ 'is-active': isNavActive('opname') }"
            >
              <svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                <path d="m3.3 7 8.7 5 8.7-5" />
                <path d="M12 22V12" />
              </svg>
              <span>Stock Opname</span>
            </RouterLink>

            <RouterLink
              to="/wpl"
              class="sidebar-link"
              active-class=""
              :class="{ 'is-active': isNavActive('wpl') }"
            >
              <svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 11l3 3L22 4" />
                <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
              </svg>
              <span>WPL Progress</span>
            </RouterLink>

            <RouterLink
              to="/wpl/rekap"
              class="sidebar-link"
              active-class=""
              :class="{ 'is-active': isNavActive('rekap') }"
            >
              <svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="18" y1="20" x2="18" y2="10" />
                <line x1="12" y1="20" x2="12" y2="4" />
                <line x1="6" y1="20" x2="6" y2="14" />
              </svg>
              <span>Rekap Gedung</span>
            </RouterLink>
          </nav>
        </div>

        <div class="sidebar-group">
          <div class="sidebar-section-label">Bantuan &amp; Sinkron</div>
          <nav class="sidebar-nav" aria-label="Menu Bantuan dan Sinkron">
            <RouterLink
              to="/faq"
              class="sidebar-link"
              active-class=""
              :class="{ 'is-active': isNavActive('faq') }"
            >
              <svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              <span>FAQ</span>
            </RouterLink>

            <RouterLink
              to="/panduan"
              class="sidebar-link"
              active-class=""
              :class="{ 'is-active': isNavActive('panduan') }"
            >
              <svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
              </svg>
              <span>Panduan</span>
            </RouterLink>

            <RouterLink
              to="/outbox"
              class="sidebar-link"
              active-class=""
              :class="{ 'is-active': isNavActive('outbox') }"
            >
              <svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
                <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
              </svg>
              <span>Outbox ({{ outbox.pendingCount }})</span>
            </RouterLink>
          </nav>
        </div>

        <div v-if="auth.isAdmin" class="sidebar-group">
          <div class="sidebar-section-label">Administrasi</div>
          <nav class="sidebar-nav" aria-label="Menu Administrasi">
            <RouterLink
              to="/admin"
              class="sidebar-link"
              active-class=""
              :class="{ 'is-active': isNavActive('admin') }"
            >
              <svg class="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              <span>Admin</span>
            </RouterLink>
          </nav>
        </div>
      </div>

      <div class="sidebar-footer">
        <div class="sidebar-status-chip">
          <div class="sidebar-status-title">
            <span
              class="sidebar-status-dot"
              :class="{ 'sidebar-status-dot--offline': !outbox.isOnline }"
              aria-hidden="true"
            />
            <span>{{ outbox.isOnline ? 'Sinkron Otomatis' : 'Mode Offline Lokal' }}</span>
          </div>
          <div class="sidebar-status-sub">
            {{ outbox.pendingCount }} transaksi menunggu kirim
          </div>
        </div>
      </div>
    </aside>

    <div class="app-workspace">
      <header class="top-banner no-print">
        <div class="top-banner-inner">
          <div class="topbar-left">
            <RouterLink
              v-if="auth.isAuthenticated"
              to="/"
              class="brand-title mobile-only-brand"
            >
              <span>Opname &amp; WPL</span>
            </RouterLink>
            <RouterLink
              v-else
              to="/login"
              class="brand-title"
            >
              <span>Opname &amp; WPL</span>
            </RouterLink>
            <span v-if="auth.isAuthenticated" class="topbar-page-title">
              {{ pageTitle }}
            </span>
            <span v-else-if="route.name === 'panduan'" class="topbar-page-title">
              {{ pageTitle }}
            </span>
            <span
              class="badge"
              :class="outbox.isOnline ? 'badge-good' : 'badge-bad'"
            >
              {{ outbox.isOnline ? 'Online' : 'Offline' }}
            </span>
          </div>

          <div class="banner-actions">
            <RouterLink
              v-if="outbox.pendingCount > 0"
              to="/outbox"
              class="btn btn-accent"
              style="min-height: 38px; padding: 6px 12px; font-size: 0.88rem"
            >
              Antrean ({{ outbox.pendingCount }})
            </RouterLink>
            <span v-if="auth.user" class="badge badge-neutral">
              {{ auth.user.displayName }} · {{ auth.user.role }}
            </span>
            <RouterLink
              v-if="!auth.isAuthenticated && route.name !== 'login'"
              to="/login"
              class="btn btn-primary"
              style="min-height: 38px; padding: 6px 14px; font-size: 0.88rem"
            >
              Masuk
            </RouterLink>
            <RouterLink to="/panduan" class="btn-topbar">
              Panduan
            </RouterLink>
            <button type="button" class="btn-topbar" @click="showAbout = true">
              Tentang
            </button>
            <button
              v-if="auth.isAuthenticated"
              type="button"
              class="btn-topbar"
              @click="handleLogout"
            >
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main class="main-content">
        <slot />
      </main>
    </div>

    <nav v-if="auth.isAuthenticated" class="mobile-bottom-nav no-print" aria-label="Navigasi Mobile">
      <RouterLink
        to="/"
        class="mobile-bottom-link"
        active-class=""
        :class="{ 'is-active': isNavActive('home') }"
      >
        <svg class="mobile-bottom-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
        <span>Beranda</span>
      </RouterLink>
      <RouterLink
        v-if="auth.canReadOpname"
        to="/opname"
        class="mobile-bottom-link"
        active-class=""
        :class="{ 'is-active': isNavActive('opname') }"
      >
        <svg class="mobile-bottom-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
        <span>Opname</span>
      </RouterLink>
      <RouterLink
        to="/wpl"
        class="mobile-bottom-link"
        active-class=""
        :class="{ 'is-active': isNavActive('wpl') }"
      >
        <svg class="mobile-bottom-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
        <span>WPL</span>
      </RouterLink>
      <RouterLink
        to="/faq"
        class="mobile-bottom-link"
        active-class=""
        :class="{ 'is-active': isNavActive('faq') }"
      >
        <svg class="mobile-bottom-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        <span>FAQ</span>
      </RouterLink>
      <RouterLink
        to="/outbox"
        class="mobile-bottom-link"
        active-class=""
        :class="{ 'is-active': isNavActive('outbox') }"
      >
        <svg class="mobile-bottom-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </svg>
        <span>Outbox ({{ outbox.pendingCount }})</span>
      </RouterLink>
      <RouterLink
        v-if="auth.isAdmin"
        to="/admin"
        class="mobile-bottom-link"
        active-class=""
        :class="{ 'is-active': isNavActive('admin') }"
      >
        <svg class="mobile-bottom-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
        <span>Admin</span>
      </RouterLink>
    </nav>

    <AboutModal v-if="showAbout" @close="showAbout = false" />
  </div>
</template>
