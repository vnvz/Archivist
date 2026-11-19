import type { FeedbackContext, Locale } from '@ga-deckbuilder/core';
import type { Route } from '../../routing';

/**
 * Rota reduzida ao padrão: identificadores de decks e wantlists viram `:id`, e
 * o link compartilhado (que carrega o deck inteiro no endereço) vira só
 * `#/share`. Nada do conteúdo da pessoa vai no contexto técnico.
 */
export function routePattern(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'decks':
      return '#/decks';
    case 'deck':
      return '#/decks/:id';
    case 'import':
      return route.into ? '#/import/:id' : '#/import';
    case 'catalog':
      return '#/catalog';
    case 'wantlists':
      return '#/wants';
    case 'wantlist':
      return '#/wants/:id';
    case 'share':
      return '#/share';
    case 'feedback':
      return '#/feedback';
    case 'counter':
      return '#/counter';
  }
}

/** Versão do build (definida pelo Vite; fora dele, como nos testes, `dev`). */
function appVersion(): string {
  return typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
}

/** Contexto técnico anexado ao relato: exatamente o que o formulário mostra. */
export function collectFeedbackContext(
  route: Route,
  locale: Locale,
  env: { readonly userAgent: string; readonly width: number; readonly height: number } = {
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    height: window.innerHeight,
  },
): Required<FeedbackContext> {
  return {
    appVersion: appVersion(),
    route: routePattern(route),
    locale,
    userAgent: env.userAgent,
    viewport: `${env.width}×${env.height}`,
  };
}
