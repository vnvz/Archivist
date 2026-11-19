/*
 * Service worker do Archivist (app instalável e uso offline).
 *
 * Modelo: o plugin `archivistServiceWorker` (vite.config.ts) gera `dist/sw.js`
 * a cada build, trocando __VERSION__ e __PRECACHE__ pela versão e pela lista de
 * arquivos daquele build. Em desenvolvimento não há service worker.
 *
 * - Casca do app (HTML, JS, CSS, fontes, ícones): guardada na instalação;
 *   servida do cache (os nomes têm hash, então nunca ficam velhos).
 * - Navegação: rede primeiro (para receber atualizações); sem rede, o
 *   `index.html` guardado, e o app abre offline.
 * - Imagens das cartas (api.gatcg.com): guardadas conforme aparecem, até um
 *   limite, para decks e wantlists abrirem completos sem internet.
 * - Catálogo (/api/catalog) e conta (Supabase): não passam por aqui. O app já
 *   guarda o catálogo no IndexedDB, e a conta precisa da rede.
 *
 * Atualização: a versão nova espera; o app mostra "Nova versão disponível" e,
 * ao confirmar, manda SKIP_WAITING e recarrega (ver src/pwa/register.ts).
 */

const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const SHELL_CACHE = `archivist-shell-${VERSION}`;
const CARDS_CACHE = 'archivist-cards-v1';
const CARD_IMAGES = 'https://api.gatcg.com/cards/images/';
/** ~130 KB cada: até ~50 MB. As mais antigas saem primeiro. */
const MAX_CARD_IMAGES = 400;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('archivist-shell-') && key !== SHELL_CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(navigation(request));
    return;
  }
  if (url.href.startsWith(CARD_IMAGES)) {
    event.respondWith(cardImage(url));
    return;
  }
  if (url.origin === self.location.origin && PRECACHE.includes(url.pathname)) {
    event.respondWith(fromShell(request));
  }
});

async function navigation(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(SHELL_CACHE);
    // Páginas estáticas (privacidade, termos) guardadas; o resto é o app.
    const page = await cache.match(new URL(request.url).pathname);
    const shell = page ?? (await cache.match('/index.html'));
    if (shell) return shell;
    throw error;
  }
}

async function fromShell(request) {
  const cached = await caches.match(request, { cacheName: SHELL_CACHE });
  return cached ?? fetch(request);
}

let writes = 0;

async function cardImage(url) {
  const cache = await caches.open(CARDS_CACHE);
  const cached = await cache.match(url.href);
  if (cached) return cached;
  // Pedido CORS (a API permite): resposta legível e de tamanho real no cache,
  // em vez de "opaca" (que conta muito mais na cota de armazenamento).
  const response = await fetch(url.href, { mode: 'cors', credentials: 'omit' });
  if (response.ok) {
    await cache.put(url.href, response.clone());
    if (++writes % 25 === 0) await trim(cache);
  }
  return response;
}

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_CARD_IMAGES))) {
    await cache.delete(key);
  }
}
