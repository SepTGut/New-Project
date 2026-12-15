import { createMemoryHistory, createRouter, createWebHistory, RouteRecordRaw } from 'vue-router';
import { useAuthStore } from '../stores/authStore';
import AdminView from '../views/AdminView.vue';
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
  { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
  { path: '/', name: 'home', component: HomeView },
  { path: '/opname', name: 'opname', component: OpnameListView },
  { path: '/opname/new', name: 'opname-new', component: OpnameNewView },
  { path: '/opname/print', name: 'opname-print', component: OpnamePrintView },
  { path: '/opname/log', name: 'opname-log', component: OpnameLogView },
  { path: '/wpl', name: 'wpl', component: WplView },
  { path: '/wpl/lapor', name: 'wpl-lapor', component: WplFormView },
  { path: '/wpl/rekap', name: 'wpl-rekap', component: WplRekapView },
  { path: '/faq', name: 'faq', component: FaqView },
  { path: '/outbox', name: 'outbox', component: OutboxView },
  { path: '/admin', name: 'admin', component: AdminView, meta: { requiresAdmin: true } }
];

export function createAppRouter(memory = false) {
  const router = createRouter({
    history: memory ? createMemoryHistory() : createWebHistory(),
    routes: appRoutes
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
      return { name: 'login', query: { redirect: to.fullPath } };
    }

    if (to.meta.requiresAdmin && !auth.isAdmin) {
      return { name: 'home' };
    }

    return true;
  });

  return router;
}
