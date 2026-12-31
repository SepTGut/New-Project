import { createPinia } from 'pinia';
import { registerSW } from 'virtual:pwa-register';
import { createApp } from 'vue';
import App from './App.vue';
import { createAppRouter } from './router';
import { useOutboxStore } from './stores/outboxStore';
import { initTelegramMiniApp } from './telegramWebApp';
import './styles/main.css';

initTelegramMiniApp();

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);

const outbox = useOutboxStore(pinia);
outbox.bindNetworkListeners();
void outbox.refresh();

const router = createAppRouter(false);
app.use(router);

registerSW({ immediate: true });

app.mount('#app');
