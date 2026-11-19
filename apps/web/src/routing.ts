import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

/**
 * Navegação por hash (sem biblioteca de roteamento): funciona em hospedagem
 * estática, preserva o botão Voltar e restaura a tela ao recarregar.
 *
 *   #/            página inicial (apresentação do Archivist; padrão)
 *   #/decks       lista de decks
 *   #/decks/:id   editor de deck
 *   #/catalog     catálogo
 *   #/import      importar decklist
 *   #/import/:id  importar substituindo o conteúdo de um deck
 *   #/wants       lista de wantlists
 *   #/wants/:id   editor de wantlist
 *   #/share/:code deck compartilhado por link (código do deck; ver features/share)
 *   #/counter     contador de dano de dois jogadores, em tela cheia (features/damage-counter)
 *   #/feedback    abre o formulário de contato sobre a página inicial (link das
 *                 páginas estáticas de privacidade e termos; ver features/feedback)
 */
export type Route =
  | { readonly name: 'home' }
  | { readonly name: 'decks' }
  | { readonly name: 'import'; readonly into?: string }
  | { readonly name: 'deck'; readonly id: string }
  | { readonly name: 'catalog' }
  | { readonly name: 'wantlists' }
  | { readonly name: 'wantlist'; readonly id: string }
  | { readonly name: 'share'; readonly code: string }
  | { readonly name: 'feedback' }
  | { readonly name: 'counter' };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const [first, second] = path.split('/');
  if (first === 'catalog') return { name: 'catalog' };
  if (first === 'feedback') return { name: 'feedback' };
  if (first === 'counter') return { name: 'counter' };
  if (first === 'share') {
    // O código pode conter "/" codificado: junta o resto do caminho.
    const raw = path.slice('share/'.length);
    try {
      return { name: 'share', code: decodeURIComponent(raw) };
    } catch {
      return { name: 'share', code: '' }; // link corrompido: a tela explica
    }
  }
  if (first === 'wants')
    return second ? { name: 'wantlist', id: decodeURIComponent(second) } : { name: 'wantlists' };
  if (first === 'import')
    return second ? { name: 'import', into: decodeURIComponent(second) } : { name: 'import' };
  if (first === 'decks') {
    return second ? { name: 'deck', id: decodeURIComponent(second) } : { name: 'decks' };
  }
  return { name: 'home' };
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'catalog':
      return '#/catalog';
    case 'import':
      return route.into ? `#/import/${encodeURIComponent(route.into)}` : '#/import';
    case 'deck':
      return `#/decks/${encodeURIComponent(route.id)}`;
    case 'wantlists':
      return '#/wants';
    case 'share':
      return `#/share/${encodeURIComponent(route.code)}`;
    case 'wantlist':
      return `#/wants/${encodeURIComponent(route.id)}`;
    case 'feedback':
      return '#/feedback';
    case 'counter':
      return '#/counter';
    default:
      return '#/decks';
  }
}

/** Endereço (hash) da tela anterior dentro do app, ou `null` se a página abriu direto nesta. */
let previousHash: string | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', (event) => {
    previousHash = new URL(event.oldURL).hash;
  });
}

/**
 * Volta para a tela anterior do app (como o botão Voltar). Se a página abriu
 * direto nesta tela (link ou favorito), vai para `fallback` em vez de sair do site.
 */
export function goBack(fallback: Route = { name: 'home' }): void {
  if (previousHash !== null) window.history.back();
  else window.location.replace(routeHref(fallback));
}

export function navigate(route: Route): void {
  window.location.hash = routeHref(route);
}

/**
 * Troca de tela com a View Transitions API: o navegador fotografa a tela antiga,
 * o React desenha a nova (`flushSync`, dentro do callback) e as duas se cruzam
 * num fade curto (`theme.css`, "Transição entre telas"). Sem suporte, com
 * "reduzir movimento" ou com a aba em segundo plano, a troca é imediata.
 */
function withViewTransition(update: () => void) {
  const reduce =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeof document.startViewTransition !== 'function' || reduce || document.hidden) {
    update();
    return;
  }
  const transition = document.startViewTransition(() => flushSync(update));
  // Duas trocas seguidas (ex.: um redirecionamento) cancelam a primeira animação; a tela
  // é atualizada do mesmo jeito, então a rejeição de `ready` não é erro.
  transition.ready.catch(() => undefined);
}

function subscribe(callback: () => void) {
  const onChange = () => withViewTransition(callback);
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}
