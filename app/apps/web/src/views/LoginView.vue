<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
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
  <div style="max-width: 440px; margin: 32px auto">
    <div class="card stack-md">
      <div>
        <h1 style="margin: 0 0 6px; font-size: 1.35rem">Masuk Opname &amp; WPL</h1>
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

        <button type="submit" class="btn btn-primary" :disabled="auth.loading">
          {{ auth.loading ? 'Memverifikasi...' : 'Masuk' }}
        </button>
      </form>
    </div>
  </div>
</template>
