import { useSyncExternalStore } from 'react';

/**
 * Navegação por hash (sem biblioteca de roteamento): funciona em hospedagem
 * estática, preserva o botão Voltar e restaura a tela ao recarregar.
 *
 *   #/decks       lista de decks (padrão)
 *   #/decks/:id   editor de deck
 *   #/catalog     catálogo
 *   #/import      importar decklist
 */
export type Route =
  | { readonly name: 'decks' }
  | { readonly name: 'import' }
  | { readonly name: 'deck'; readonly id: string }
  | { readonly name: 'catalog' };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const [first, second] = path.split('/');
  if (first === 'catalog') return { name: 'catalog' };
  if (first === 'import') return { name: 'import' };
  if (first === 'decks' && second) return { name: 'deck', id: decodeURIComponent(second) };
  return { name: 'decks' };
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'catalog':
      return '#/catalog';
    case 'import':
      return '#/import';
    case 'deck':
      return `#/decks/${encodeURIComponent(route.id)}`;
    default:
      return '#/decks';
  }
}

export function navigate(route: Route): void {
  window.location.hash = routeHref(route);
}

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}
