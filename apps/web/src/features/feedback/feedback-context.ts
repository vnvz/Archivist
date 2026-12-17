import type { FeedbackContext, Locale } from '@ga-deckbuilder/core';
import type { Route } from '../../routing';
import { appVersionLabel } from '../../version';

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
    case 'admin':
      return '#/admin';
    case 'metagame':
      return '#/metagame';
    case 'connect':
      return '#/connect';
    case 'counter':
      return '#/counter';
    case 'backup':
      return '#/backup';
    case 'tierlists':
      return '#/tierlists';
    case 'tierlist':
      return '#/tierlists/:id';
    case 'tierlist-share':
      return '#/tierlists/share';
    case 'tournaments':
      return '#/tournaments';
    case 'tournament':
      return '#/tournaments/:id';
    case 'binders':
      return '#/binders';
    case 'binder':
      return '#/binders/:id';
    case 'print':
      return route.source.kind === 'deck' ? '#/print/:id' : '#/print/share';
  }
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
    appVersion: appVersionLabel(),
    route: routePattern(route),
    locale,
    userAgent: env.userAgent,
    viewport: `${env.width}×${env.height}`,
  };
}
