import { createPinia } from 'pinia';
import { registerSW } from 'virtual:pwa-register';
import { createApp } from 'vue';
import App from './App.vue';
import { createAppRouter } from './router';
import { useOutboxStore } from './stores/outboxStore';
import './styles/main.css';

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
