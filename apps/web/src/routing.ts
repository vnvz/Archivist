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
 *   #/binders     lista de binders (coleção pessoal; features/binders)
 *   #/binders/:id editor de binder
 *   #/share/:code deck compartilhado por link (código do deck; ver features/share)
 *   #/print/:id   impressão de proxies de um deck salvo (features/print)
 *   #/print/share/:code  impressão de proxies de um deck compartilhado
 *   #/tierlists   lista de tierlists (features/tierlists)
 *   #/tierlists/:id          editor de tierlist
 *   #/tierlists/share/:code  tierlist compartilhada por link (somente leitura)
 *   #/backup      backup completo deste navegador: baixar e restaurar (features/backup)
 *   #/counter     contador de dano de dois jogadores, em tela cheia (features/damage-counter)
 *   #/admin       painel de administração, só leitura (features/admin; link só no menu
 *                 da conta, para administradores)
 *   #/metagame    pacote de metagame para o Claude, só admin (features/metagame; sem link
 *                 fora do menu da conta)
 *   #/connect     consentimento para um app conectado ler a conta (features/connect; chega
 *                 por `/oauth/consent`, ver consent-request.ts)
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
  | { readonly name: 'admin' }
  | { readonly name: 'metagame' }
  | { readonly name: 'connect' }
  | { readonly name: 'counter' }
  | { readonly name: 'backup' }
  | { readonly name: 'print'; readonly source: PrintSource }
  | { readonly name: 'tierlists' }
  | { readonly name: 'tierlist'; readonly id: string }
  | { readonly name: 'tierlist-share'; readonly code: string }
  | { readonly name: 'tournaments' }
  | { readonly name: 'tournament'; readonly id: string }
  | { readonly name: 'binders' }
  | { readonly name: 'binder'; readonly id: string };

/** De onde vem o deck a imprimir: um deck salvo ou o código de um link compartilhado. */
export type PrintSource =
  | { readonly kind: 'deck'; readonly id: string }
  | { readonly kind: 'share'; readonly code: string };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const [first, second] = path.split('/');
  if (first === 'catalog') return { name: 'catalog' };
  if (first === 'feedback') return { name: 'feedback' };
  if (first === 'admin') return { name: 'admin' };
  if (first === 'metagame') return { name: 'metagame' };
  if (first === 'connect') return { name: 'connect' };
  if (first === 'counter') return { name: 'counter' };
  if (first === 'backup') return { name: 'backup' };
  if (first === 'tournaments') {
    if (!second) return { name: 'tournaments' };
    try {
      return { name: 'tournament', id: decodeURIComponent(second) };
    } catch {
      return { name: 'tournaments' };
    }
  }
  if (first === 'binders') {
    if (!second) return { name: 'binders' };
    try {
      return { name: 'binder', id: decodeURIComponent(second) };
    } catch {
      return { name: 'binders' };
    }
  }
  if (first === 'print') {
    // `#/print/share/<código>` (o código pode conter "/" codificado) ou `#/print/<id>`.
    const rest = path.slice('print/'.length);
    try {
      if (second === 'share')
        return {
          name: 'print',
          source: { kind: 'share', code: decodeURIComponent(rest.slice('share/'.length)) },
        };
      return { name: 'print', source: { kind: 'deck', id: decodeURIComponent(second ?? '') } };
    } catch {
      return { name: 'print', source: { kind: 'share', code: '' } };
    }
  }
  if (first === 'tierlists') {
    if (second === 'share') {
      try {
        return {
          name: 'tierlist-share',
          code: decodeURIComponent(path.slice('tierlists/share/'.length)),
        };
      } catch {
        return { name: 'tierlist-share', code: '' };
      }
    }
    return second ? { name: 'tierlist', id: decodeURIComponent(second) } : { name: 'tierlists' };
  }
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
    case 'tournaments':
      return '#/tournaments';
    case 'tournament':
      return `#/tournaments/${encodeURIComponent(route.id)}`;
    case 'binders':
      return '#/binders';
    case 'binder':
      return `#/binders/${encodeURIComponent(route.id)}`;
    case 'tierlists':
      return '#/tierlists';
    case 'tierlist':
      return `#/tierlists/${encodeURIComponent(route.id)}`;
    case 'tierlist-share':
      return `#/tierlists/share/${encodeURIComponent(route.code)}`;
    case 'print':
      return route.source.kind === 'deck'
        ? `#/print/${encodeURIComponent(route.source.id)}`
        : `#/print/share/${encodeURIComponent(route.source.code)}`;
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
 * num fade curto (`styles/transitions.css`). Sem suporte, com
 * "reduzir movimento" ou com a aba em segundo plano, a troca é imediata.
 */
function withViewTransition(update: () => void, direction: NavDirection) {
  const reduce =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeof document.startViewTransition !== 'function' || reduce || document.hidden) {
    update();
    return;
  }
  // Sentido da leitura (styles/transitions.css): por atributo, não por "types" da API, que o
  // Firefox ainda não tem.
  const root = document.documentElement;
  if (direction) root.dataset.nav = direction;
  else delete root.dataset.nav;
  // O conteúdo só ganha nome de transição durante a troca (styles/transitions.css).
  root.dataset.routing = '';
  const transition = document.startViewTransition(() => flushSync(update));
  // Duas trocas seguidas (ex.: um redirecionamento) cancelam a primeira animação; a tela
  // é atualizada do mesmo jeito, então a rejeição de `ready` não é erro.
  transition.ready.catch(() => undefined);
  transition.finished.finally(() => {
    if (root.dataset.nav === direction) delete root.dataset.nav;
    delete root.dataset.routing;
  });
}

type NavDirection = 'forward' | 'back' | '';

/** Profundidade do endereço (`#/decks` = 2, `#/decks/<id>` = 3), para saber se a tela avança ou volta. */
const hashDepth = (hash: string) => hash.split('/').filter(Boolean).length;
let shownHash = typeof window === 'undefined' ? '' : window.location.hash;

function subscribe(callback: () => void) {
  const onChange = () => {
    const next = window.location.hash;
    const from = hashDepth(shownHash);
    const to = hashDepth(next);
    shownHash = next;
    withViewTransition(callback, to > from ? 'forward' : to < from ? 'back' : '');
  };
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}
