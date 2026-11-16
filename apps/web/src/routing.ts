import { useSyncExternalStore } from 'react';

/**
 * Navegação por hash (sem biblioteca de roteamento): funciona em hospedagem
 * estática, preserva o botão Voltar e restaura a tela ao recarregar.
 *
 *   #/decks       lista de decks (padrão)
 *   #/decks/:id   editor de deck
 *   #/catalog     catálogo
 *   #/import      importar decklist
 *   #/import/:id  importar substituindo o conteúdo de um deck
 *   #/wants       lista de wantlists
 *   #/wants/:id   editor de wantlist
 */
export type Route =
  | { readonly name: 'decks' }
  | { readonly name: 'import'; readonly into?: string }
  | { readonly name: 'deck'; readonly id: string }
  | { readonly name: 'catalog' }
  | { readonly name: 'wantlists' }
  | { readonly name: 'wantlist'; readonly id: string };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const [first, second] = path.split('/');
  if (first === 'catalog') return { name: 'catalog' };
  if (first === 'wants')
    return second ? { name: 'wantlist', id: decodeURIComponent(second) } : { name: 'wantlists' };
  if (first === 'import')
    return second ? { name: 'import', into: decodeURIComponent(second) } : { name: 'import' };
  if (first === 'decks' && second) return { name: 'deck', id: decodeURIComponent(second) };
  return { name: 'decks' };
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'catalog':
      return '#/catalog';
    case 'import':
      return route.into ? `#/import/${encodeURIComponent(route.into)}` : '#/import';
    case 'deck':
      return `#/decks/${encodeURIComponent(route.id)}`;
    case 'wantlists':
      return '#/wants';
    case 'wantlist':
      return `#/wants/${encodeURIComponent(route.id)}`;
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
