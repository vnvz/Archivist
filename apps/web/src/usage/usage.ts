import {
  USAGE_MAX_EVENTS_PER_REQUEST,
  USAGE_PAGES,
  deviceFromWidth,
  isUsageDim,
  respectsPrivacySignals,
  type UsageEvent,
  type UsageEventName,
} from '@ga-deckbuilder/core';
import { currentTheme } from '../ui/theme';
import { appRelease } from '../version';

/**
 * Contagens anônimas de uso (docs/ADMIN.md; política de privacidade, "Usage counts").
 *
 * Só eventos de uma lista fechada (`core/usage`), em lotes para `POST /api/usage`, que soma
 * contagens por dia: nada de ids de deck, buscas, nomes ou textos; sem cookies nem
 * identificador guardado no aparelho. Não mede quem ativou "Do Not Track" ou "Global Privacy
 * Control", e só roda no site publicado (não em desenvolvimento nem nos testes).
 */

const ENDPOINT = '/api/usage';
const FLUSH_DELAY_MS = 5000;

let queue: UsageEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let enabled = false;

/** Pura, para testar: `true` se o ambiente permite medir. */
export function usageAllowed(env: {
  readonly production: boolean;
  readonly doNotTrack: string | null | undefined;
  readonly globalPrivacyControl: boolean | undefined;
}): boolean {
  return (
    env.production &&
    respectsPrivacySignals({
      doNotTrack: env.doNotTrack,
      globalPrivacyControl: env.globalPrivacyControl,
    })
  );
}

/** Telas contadas em `page_view`; a administração e o formulário de contato ficam de fora. */
export function isUsagePage(name: string): boolean {
  return (USAGE_PAGES as readonly string[]).includes(name);
}

function send(events: readonly UsageEvent[]): void {
  const body = JSON.stringify({ events });
  try {
    // `sendBeacon` não atrasa a página nem a saída dela.
    if (!navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'application/json' }))) {
      void fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => undefined);
    }
  } catch {
    // Medir uso nunca pode causar um erro.
  }
}

export function flushUsage(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  if (queue.length === 0) return;
  const batch = queue;
  queue = [];
  send(batch);
}

/** Conta um evento (ignorado se a medição está desligada ou o evento não é da lista). */
export function track(event: UsageEventName, dim: string): void {
  if (!enabled || !isUsageDim(event, dim)) return;
  queue.push({ event, dim });
  if (queue.length >= USAGE_MAX_EVENTS_PER_REQUEST) {
    flushUsage();
  } else {
    timer ??= setTimeout(flushUsage, FLUSH_DELAY_MS);
  }
}

/** Liga a medição (uma vez, em `main.tsx`) e registra a abertura do site. */
export function startUsage(): void {
  enabled = usageAllowed({
    production: import.meta.env.PROD,
    doNotTrack: navigator.doNotTrack,
    globalPrivacyControl: (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl,
  });
  if (!enabled) return;
  // Ao sair ou esconder a aba, envia o que faltar.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushUsage();
  });
  window.addEventListener('pagehide', flushUsage);

  const installed =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as { standalone?: boolean }).standalone === true;
  track('ctx_device', deviceFromWidth(window.innerWidth));
  track('ctx_theme', currentTheme());
  track('ctx_locale', document.documentElement.lang);
  track('ctx_mode', installed ? 'installed' : 'browser');
  track('ctx_version', appRelease());
}
