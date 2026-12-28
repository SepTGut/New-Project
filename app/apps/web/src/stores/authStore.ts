import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { httpClient, PublicUser } from '../api/httpClient';
import { getTelegramInitData } from '../telegramWebApp';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<PublicUser | null>(null);
  const initialized = ref(false);
  const loading = ref(false);
  const error = ref<string | null>(null);

  const isAuthenticated = computed(() => user.value !== null);
  const isAdmin = computed(() => user.value?.role === 'admin');

  const canReadOpname = computed(() => {
    const u = user.value;
    if (!u) return false;
    return (
      u.role === 'admin' ||
      u.role === 'gudang' ||
      u.role === 'viewer' ||
      (u.role === 'teknisi' && u.allowOpname)
    );
  });

  const canWriteOpname = computed(() => {
    const u = user.value;
    if (!u) return false;
    return (
      u.role === 'admin' ||
      ((u.role === 'gudang' || u.role === 'teknisi') && u.allowOpname)
    );
  });

  const canCreateOpname = computed(() => {
    const u = user.value;
    if (!u) return false;
    return u.role === 'admin' || (u.role === 'gudang' && u.allowOpname);
  });

  const canWriteWpl = computed(() => {
    const u = user.value;
    if (!u) return false;
    return (
      u.role === 'admin' ||
      ((u.role === 'teknisi' || u.role === 'gudang') && u.allowWpl)
    );
  });

  async function fetchMe(): Promise<boolean> {
    loading.value = true;
    try {
      const res = await httpClient.me();
      if (res.ok && res.data?.user) {
        user.value = res.data.user;
        return true;
      }

      const initData = getTelegramInitData();
      if (initData) {
        const tgRes = await httpClient.loginWithTelegramWebApp(initData);
        if (tgRes.ok && tgRes.data?.user) {
          httpClient.setAccessToken(tgRes.data.accessToken);
          user.value = tgRes.data.user;
          error.value = null;
          return true;
        }
        error.value = tgRes.error?.message ?? 'Login otomatis Telegram Mini App gagal.';
      }

      user.value = null;
      return false;
    } finally {
      initialized.value = true;
      loading.value = false;
    }
  }

  async function login(username: string, password: string): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const res = await httpClient.login(username, password);
      if (res.ok && res.data?.user) {
        httpClient.setAccessToken(res.data.accessToken);
        user.value = res.data.user;
        initialized.value = true;
        return true;
      }
      error.value = res.error?.message ?? 'Login gagal.';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function logout(): Promise<void> {
    try {
      await httpClient.logout();
    } finally {
      httpClient.setAccessToken(null);
      user.value = null;
    }
  }

  return {
    user,
    initialized,
    loading,
    error,
    isAuthenticated,
    isAdmin,
    canReadOpname,
    canWriteOpname,
    canCreateOpname,
    canWriteWpl,
    fetchMe,
    login,
    logout
  };
});
