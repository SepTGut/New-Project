import { createMemoryHistory, createRouter, createWebHistory, RouteRecordRaw } from 'vue-router';
import { useAuthStore } from '../stores/authStore';
import AdminView from '../views/AdminView.vue';
import DocsHubView from '../views/DocsHubView.vue';
import FaqView from '../views/FaqView.vue';
import HomeView from '../views/HomeView.vue';
import LoginView from '../views/LoginView.vue';
import OpnameListView from '../views/OpnameListView.vue';
import OpnameLogView from '../views/OpnameLogView.vue';
import OpnameNewView from '../views/OpnameNewView.vue';
import OpnamePrintView from '../views/OpnamePrintView.vue';
import OutboxView from '../views/OutboxView.vue';
import WplFormView from '../views/WplFormView.vue';
import WplRekapView from '../views/WplRekapView.vue';
import WplView from '../views/WplView.vue';

export const appRoutes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: LoginView, meta: { public: true, title: 'Masuk' } },
  {
    path: '/panduan',
    name: 'panduan',
    component: DocsHubView,
    meta: { public: true, title: 'Panduan & Video' }
  },
  { path: '/docs', redirect: '/panduan' },
  { path: '/docs/', redirect: '/panduan' },
  { path: '/', name: 'home', component: HomeView, meta: { title: 'Beranda' } },
  { path: '/opname', name: 'opname', component: OpnameListView, meta: { title: 'Stock Opname' } },
  { path: '/opname/new', name: 'opname-new', component: OpnameNewView, meta: { title: 'Item Opname Baru' } },
  { path: '/opname/print', name: 'opname-print', component: OpnamePrintView, meta: { title: 'Cetak Kartu A4' } },
  { path: '/opname/log', name: 'opname-log', component: OpnameLogView, meta: { title: 'Riwayat Log Opname' } },
  { path: '/wpl', name: 'wpl', component: WplView, meta: { title: 'WPL Progress' } },
  { path: '/wpl/lapor', name: 'wpl-lapor', component: WplFormView, meta: { title: 'Lapor Progres WPL' } },
  { path: '/wpl/rekap', name: 'wpl-rekap', component: WplRekapView, meta: { title: 'Rekap Gedung WPL' } },
  { path: '/faq', name: 'faq', component: FaqView, meta: { title: 'FAQ & Pengadaan' } },
  { path: '/outbox', name: 'outbox', component: OutboxView, meta: { title: 'Antrean Offline (Outbox)' } },
  {
    path: '/admin',
    name: 'admin',
    component: AdminView,
    meta: { requiresAdmin: true, title: 'Panel Admin & Bot' }
  }
];

export function createAppRouter(memory = false) {
  const router = createRouter({
    history: memory ? createMemoryHistory() : createWebHistory(),
    routes: appRoutes,
    scrollBehavior(to, _from, savedPosition) {
      if (savedPosition) return savedPosition;
      if (to.hash) return { el: to.hash, behavior: 'smooth' };
      return { top: 0 };
    }
  });

  router.beforeEach(async (to) => {
    const auth = useAuthStore();
    if (!auth.initialized) {
      await auth.fetchMe();
    }

    if (to.meta.public) {
      if (auth.isAuthenticated && to.name === 'login') {
        return { name: 'home' };
      }
      return true;
    }

    if (!auth.isAuthenticated) {
      return to.fullPath && to.fullPath !== '/'
        ? { name: 'login', query: { redirect: to.fullPath } }
        : { name: 'login' };
    }

    if (to.meta.requiresAdmin && !auth.isAdmin) {
      return { name: 'home' };
    }

    return true;
  });

  return router;
}
