// App instalável e uso offline. Só faz sentido contra um build de produção (no
// `bun run dev` não há service worker): rode contra a prévia estática ou o site.
//   bun run build:static && PORT=4173 bun run preview:static
//   E2E_BASE_URL=http://localhost:4173/ bun run e2e:pwa
import { BASE, collectErrors, createReport, launchBrowser, waitFor } from './lib.mjs';

const report = createReport();
const { ok } = report;

const swResponse = await fetch(new URL('sw.js', BASE)).catch(() => null);
// No `bun run dev`, o Vite responde qualquer caminho com a página do app (200, HTML).
const isWorker = /javascript/.test(swResponse?.headers.get('content-type') ?? '');
if (!swResponse?.ok || !isWorker) {
  console.log(
    'SKIP  pwa: sem /sw.js neste servidor (use um build de produção; ver o topo do arquivo)',
  );
  process.exit(report.finish());
}

// ---------- Manifest e ícones ----------
const manifest = await (await fetch(new URL('manifest.webmanifest', BASE))).json();
ok(
  'manifest: nome, tela cheia, início e cores',
  manifest.name === 'Archivist' &&
    manifest.display === 'standalone' &&
    manifest.start_url === '/#/' &&
    manifest.theme_color === '#10131b',
);
const icons = await Promise.all(
  manifest.icons.map(async (icon) => {
    const response = await fetch(new URL(icon.src, BASE));
    return `${icon.sizes}/${icon.purpose}:${response.status}:${response.headers.get('content-type')}`;
  }),
);
ok(
  'manifest: ícones 192, 512 e maskable publicados',
  icons.length === 3 &&
    icons.every((line) => line.includes(':200:image/png')) &&
    icons.some((line) => line.includes('maskable')),
  icons.join(' | '),
);
const sw = await swResponse.text();
ok(
  'sw.js: versão e lista de arquivos do build (com index.html)',
  /const VERSION = '[0-9a-f]{12}';/.test(sw) &&
    sw.includes('"/index.html"') &&
    !/const PRECACHE = __PRECACHE__/.test(sw),
);
ok(
  'sw.js: sem cache longo (atualizações chegam)',
  /max-age=0/.test(swResponse.headers.get('cache-control') ?? ''),
  swResponse.headers.get('cache-control'),
);

// ---------- Service worker e offline ----------
const browser = await launchBrowser();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  const errors = collectErrors(page, 'pwa');
  const csp = [];
  page.on(
    'console',
    (m) => /Content Security Policy|Refused to/.test(m.text()) && csp.push(m.text()),
  );

  await page.goto(`${BASE}#/catalog`);
  await page.locator('.card-tile').first().waitFor({ timeout: 60000 });
  ok(
    'manifest ligado na página',
    (await page.locator('link[rel=manifest]').getAttribute('href')) === '/manifest.webmanifest',
  );
  await waitFor(page, () => navigator.serviceWorker.ready.then(() => true), null, {
    timeout: 30000,
  });
  // A primeira visita não é controlada; a partir da próxima, é.
  await page.reload();
  await waitFor(page, () => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  ok('service worker assume a página', true);

  // Deixa as imagens visíveis carregarem (passam pelo service worker e ficam guardadas).
  await page.locator('.card-tile img').first().waitFor();
  await page.waitForTimeout(2500);
  const cached = await page.evaluate(async () => {
    const shell = (await caches.keys()).find((key) => key.startsWith('archivist-shell-'));
    const cards = await (await caches.open('archivist-cards-v1')).keys();
    return {
      shell: shell ? (await (await caches.open(shell)).keys()).length : 0,
      cards: cards.length,
    };
  });
  ok('casca do app guardada', cached.shell >= 10, JSON.stringify(cached));
  ok('imagens de cartas guardadas ao aparecer', cached.cards >= 4, JSON.stringify(cached));

  // Sem internet: recarregar abre o app; catálogo (IndexedDB) e imagens (cache) aparecem.
  await context.setOffline(true);
  const reload = await page.reload().then(
    () => 'ok',
    (error) => error.message.split('\n')[0],
  );
  await page
    .locator('.card-tile')
    .first()
    .waitFor({ timeout: 30000 })
    .catch(() => undefined);
  ok(
    'offline: recarregar abre o app',
    reload === 'ok' && (await page.locator('.brand').isVisible()),
    reload,
  );
  const images = await page
    .locator('.card-tile img')
    .evaluateAll((imgs) => imgs.slice(0, 4).map((img) => img.complete && img.naturalWidth > 0));
  ok(
    'offline: catálogo e imagens já vistas aparecem',
    images.length === 4 && images.every(Boolean),
    JSON.stringify(images),
  );
  await page.goto(`${BASE}#/`);
  await page.locator('.home__hero').waitFor({ timeout: 10000 });
  ok('offline: outras telas abrem', true);
  const privacy = await page.goto(new URL('privacy.html', BASE).href).then(
    () => page.locator('h1').first().textContent(),
    () => null,
  );
  ok('offline: política de privacidade guardada', privacy === 'Privacy Policy', String(privacy));
  await context.setOffline(false);

  ok('sem bloqueios da CSP', csp.length === 0, csp.slice(0, 2).join(' || '));
  const real = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR/.test(e));
  ok(
    'sem erros de console (fora os de rede offline)',
    real.length === 0,
    real.slice(0, 3).join(' || '),
  );
  await context.close();
} finally {
  await browser.close();
}
process.exit(report.finish());
