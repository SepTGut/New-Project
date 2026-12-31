<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { sanitizeRedirectPath } from '../domain/safeRedirect';
import { useAuthStore } from '../stores/authStore';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const username = ref('');
const password = ref('');
const localError = ref<string | null>(null);

async function submitLogin(): Promise<void> {
  localError.value = null;
  if (!username.value.trim() || !password.value) {
    localError.value = 'Username dan password wajib diisi.';
    return;
  }

  const ok = await auth.login(username.value.trim(), password.value);
  if (ok) {
    const redirect = sanitizeRedirectPath(route.query.redirect, '/');
    await router.push(redirect);
  } else {
    localError.value = auth.error ?? 'Username atau password salah.';
  }
}
</script>

<template>
  <div class="login-shell">
    <section class="login-brand-pane" aria-label="Informasi Sistem">
      <div class="stack-md">
        <div class="row-wrap">
          <span class="sidebar-logo-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
              <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
              <line x1="12" y1="22.08" x2="12" y2="12" />
            </svg>
          </span>
          <div>
            <div style="font-weight: 800; font-size: 1.08rem">Opname &amp; WPL Companion</div>
            <div style="font-size: 0.78rem; color: rgba(255, 255, 255, 0.7)">
              PWA Lapangan &amp; Kontrol Bot
            </div>
          </div>
        </div>

        <p style="margin: 0; font-size: 0.94rem; color: rgba(255, 255, 255, 0.88)">
          Portal operasional terpadu yang terhubung langsung ke Google Sheets
          <strong>OpName</strong> dan <strong>WaBot (WPL)</strong>.
        </p>

        <ul class="login-feature-list">
          <li class="login-feature-item">
            <span style="color: #F59E0B; font-weight: 800">✓</span>
            <span>Stock Opname, scanner barcode kamera &amp; cetak T-Card A4 offline</span>
          </li>
          <li class="login-feature-item">
            <span style="color: #F59E0B; font-weight: 800">✓</span>
            <span>Pelacakan progres WPL per bangunan + foto bukti lapangan</span>
          </li>
          <li class="login-feature-item">
            <span style="color: #F59E0B; font-weight: 800">✓</span>
            <span>Antrean IndexedDB offline-first &amp; integrasi Bot WhatsApp / Telegram</span>
          </li>
        </ul>
      </div>

      <RouterLink to="/panduan" class="hero-btn-secondary" style="justify-content: center; text-align: center">
        Buka Panduan &amp; Video (Tanpa Login)
      </RouterLink>
    </section>

    <section class="login-form-pane">
      <div>
        <h1 style="margin: 0 0 6px; font-size: 1.4rem">Masuk Opname &amp; WPL</h1>
        <p class="muted" style="margin: 0">
          Gunakan akun resmi yang dibuat Admin (tidak ada akun demo bawaan).
        </p>
      </div>

      <form class="stack-md" @submit.prevent="submitLogin">
        <div class="field">
          <label class="field-label" for="login-user">Username</label>
          <input
            id="login-user"
            v-model="username"
            class="input"
            autocomplete="username"
            required
          />
        </div>

        <div class="field">
          <label class="field-label" for="login-pass">Password</label>
          <input
            id="login-pass"
            v-model="password"
            type="password"
            class="input"
            autocomplete="current-password"
            required
          />
        </div>

        <div v-if="localError || auth.error" class="alert alert-error">
          {{ localError || auth.error }}
        </div>

        <button type="submit" class="btn btn-primary" style="width: 100%" :disabled="auth.loading">
          {{ auth.loading ? 'Memverifikasi...' : 'Masuk' }}
        </button>
      </form>
    </section>
  </div>
</template>
