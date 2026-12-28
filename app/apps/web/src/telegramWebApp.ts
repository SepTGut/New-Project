export interface TelegramMiniAppInstance {
  initData?: string;
  platform?: string;
  colorScheme?: 'light' | 'dark';
  ready?: () => void;
  expand?: () => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramMiniAppInstance;
    };
  }
}

export function getTelegramWebApp(): TelegramMiniAppInstance | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

export function getTelegramInitData(): string {
  const raw = getTelegramWebApp()?.initData;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function initTelegramMiniApp(): void {
  const wa = getTelegramWebApp();
  if (!wa) return;

  if (typeof wa.ready === 'function') {
    wa.ready();
  }
  if (typeof wa.expand === 'function') {
    wa.expand();
  }
  if (getTelegramInitData() !== '' && typeof document !== 'undefined') {
    document.documentElement.classList.add('tg-mini-app');
  }
}
