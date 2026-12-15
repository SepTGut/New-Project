<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/authStore';
import { useOutboxStore } from '../stores/outboxStore';
import AboutModal from './AboutModal.vue';

const auth = useAuthStore();
const outbox = useOutboxStore();
const router = useRouter();
const showAbout = ref(false);

async function handleLogout() {
  await auth.logout();
  await router.push({ name: 'login' });
}
</script>

<template>
  <div class="app-shell">
    <header class="top-banner no-print">
      <div class="top-banner-inner">
        <RouterLink to="/" class="brand-title">
          <span>Opname &amp; WPL</span>
          <span
            class="badge"
            :class="outbox.isOnline ? 'badge-good' : 'badge-bad'"
          >
            {{ outbox.isOnline ? 'Online' : 'Offline' }}
          </span>
        </RouterLink>

        <div class="banner-actions">
          <RouterLink v-if="outbox.pendingCount > 0" to="/outbox" class="btn btn-accent">
            Antrean ({{ outbox.pendingCount }})
          </RouterLink>
          <span v-if="auth.user" class="badge badge-neutral">
            {{ auth.user.displayName }} · {{ auth.user.role }}
          </span>
          <button type="button" class="btn btn-ghost" @click="showAbout = true">
            Tentang
          </button>
          <button
            v-if="auth.isAuthenticated"
            type="button"
            class="btn btn-ghost"
            @click="handleLogout"
          >
            Keluar
          </button>
        </div>
      </div>
    </header>

    <nav v-if="auth.isAuthenticated" class="desktop-nav no-print" aria-label="Navigasi Utama">
      <div class="desktop-nav-inner">
        <RouterLink to="/" class="nav-link">Beranda</RouterLink>
        <RouterLink v-if="auth.canReadOpname" to="/opname" class="nav-link">Stock Opname</RouterLink>
        <RouterLink to="/wpl" class="nav-link">WPL Progress</RouterLink>
        <RouterLink to="/wpl/rekap" class="nav-link">Rekap Gedung</RouterLink>
        <RouterLink to="/faq" class="nav-link">FAQ</RouterLink>
        <RouterLink to="/outbox" class="nav-link">
          Outbox ({{ outbox.pendingCount }})
        </RouterLink>
        <RouterLink v-if="auth.isAdmin" to="/admin" class="nav-link">Admin</RouterLink>
      </div>
    </nav>

    <main class="main-content">
      <slot />
    </main>

    <nav v-if="auth.isAuthenticated" class="mobile-bottom-nav no-print" aria-label="Navigasi Mobile">
      <RouterLink to="/" class="mobile-bottom-link">Beranda</RouterLink>
      <RouterLink v-if="auth.canReadOpname" to="/opname" class="mobile-bottom-link">
        Opname
      </RouterLink>
      <RouterLink to="/wpl" class="mobile-bottom-link">WPL</RouterLink>
      <RouterLink to="/faq" class="mobile-bottom-link">FAQ</RouterLink>
      <RouterLink to="/outbox" class="mobile-bottom-link">
        Outbox ({{ outbox.pendingCount }})
      </RouterLink>
      <RouterLink v-if="auth.isAdmin" to="/admin" class="mobile-bottom-link">Admin</RouterLink>
    </nav>

    <AboutModal v-if="showAbout" @close="showAbout = false" />
  </div>
</template>
