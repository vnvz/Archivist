import { useSyncExternalStore } from 'react';

/**
 * App instalável: registra o service worker (`pwa/sw.js`, gerado no build) e
 * expõe dois estados para a interface:
 * - `updateReady`: há uma versão nova esperando ("Atualizar" recarrega nela);
 * - `canInstall`: o navegador ofereceu a instalação (Chrome, Edge, Android).
 *   No iOS não há esse evento: instala-se pelo menu Compartilhar do Safari.
 *
 * Só em produção: no `bun run dev` não há service worker (evita cache velho
 * durante o desenvolvimento).
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  readonly updateReady: boolean;
  readonly canInstall: boolean;
}

let state: PwaState = { updateReady: false, canInstall: false };
const listeners = new Set<() => void>();
let waiting: ServiceWorker | null = null;
let installPrompt: InstallPromptEvent | null = null;

function set(patch: Partial<PwaState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function usePwa(): PwaState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}

/** Procura versão nova ao voltar para a aba, no máximo a cada 30 minutos. */
const UPDATE_CHECK_MS = 30 * 60 * 1000;

function watch(registration: ServiceWorkerRegistration): void {
  const offer = (worker: ServiceWorker | null) => {
    // Sem `controller` é a primeira instalação: nada a atualizar.
    if (worker && navigator.serviceWorker.controller) {
      waiting = worker;
      set({ updateReady: true });
    }
  };
  offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') offer(worker);
    });
  });
  let lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastCheck < UPDATE_CHECK_MS) return;
    lastCheck = Date.now();
    registration.update().catch(() => undefined);
  });
}

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // o app mostra o próprio botão "Instalar app"
    installPrompt = event as InstallPromptEvent;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    set({ canInstall: false });
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(watch)
      .catch((error: unknown) => console.warn('Service worker not registered', error));
  });
}

/** Passa para a versão nova e recarrega quando ela assumir. */
export function applyUpdate(): void {
  if (!waiting) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
    once: true,
  });
  waiting.postMessage('SKIP_WAITING');
}

export function dismissUpdate(): void {
  set({ updateReady: false });
}

/** Abre o pedido de instalação do navegador. */
export async function installApp(): Promise<void> {
  const prompt = installPrompt;
  if (!prompt) return;
  await prompt.prompt();
  await prompt.userChoice.catch(() => undefined);
  installPrompt = null;
  set({ canInstall: false });
}
