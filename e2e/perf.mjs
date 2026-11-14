// Medição de carregamento (Fase 8). Rode contra o build de produção:
//   bun run start            (em outro terminal)
//   E2E_BASE_URL=http://localhost:3000/ bun run perf
// Mede a primeira visita (sem cache) e o retorno (recarregar: cache do navegador
// + IndexedDB), no desktop e no celular: bytes por tipo, imagens baixadas x
// visíveis, tempo até a grade do catálogo e heap JS.
import { BASE, launchBrowser } from './lib.mjs';

const VIEWPORTS = [
  { name: 'desktop 1366×900', viewport: { width: 1366, height: 900 }, isMobile: false },
  { name: 'celular 360×740', viewport: { width: 360, height: 740 }, isMobile: true },
];
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const kindOf = (url) =>
  url.includes('/api/catalog')
    ? 'catálogo'
    : /\.js(\?|$)/.test(url)
      ? 'js'
      : /\.css(\?|$)/.test(url)
        ? 'css'
        : url.startsWith('https://api.gatcg.com/cards/images')
          ? 'imagens'
          : 'outros';

const browser = await launchBrowser();
for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: vp.viewport, isMobile: vp.isMobile });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');

  let bytes = new Map();
  let images = 0;
  const urlOf = new Map();
  cdp.on('Network.responseReceived', (e) => urlOf.set(e.requestId, e.response.url));
  cdp.on('Network.loadingFinished', (e) => {
    const kind = kindOf(urlOf.get(e.requestId) ?? '');
    bytes.set(kind, (bytes.get(kind) ?? 0) + e.encodedDataLength);
    if (kind === 'imagens' && e.encodedDataLength > 0) images += 1;
  });

  for (const [label, reload] of [
    ['primeira visita (sem cache)', false],
    ['retorno (recarregar, com cache)', true],
  ]) {
    bytes = new Map();
    images = 0;
    const start = Date.now();
    if (reload) await page.reload();
    else await page.goto(`${BASE}#/catalog`);
    await page.locator('.card-grid > li').first().waitFor({ timeout: 60000 });
    const ready = Date.now() - start;
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
    const nav = await page.evaluate(() => {
      const [n] = performance.getEntriesByType('navigation');
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const visible = [...document.querySelectorAll('.card-grid img')].filter((img) => {
        const r = img.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight;
      }).length;
      return {
        domContentLoaded: Math.round(n.domContentLoadedEventEnd),
        fcp: fcp ? Math.round(fcp.startTime) : null,
        visible,
      };
    });
    const { metrics } = await cdp.send('Performance.getMetrics');
    const heap = metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0;
    const total = [...bytes.values()].reduce((s, n) => s + n, 0);
    console.log(`\n${vp.name} — ${label}`);
    console.log(`  primeira pintura (FCP):      ${nav.fcp} ms`);
    console.log(`  DOMContentLoaded:            ${nav.domContentLoaded} ms`);
    console.log(`  grade do catálogo pronta:    ${ready} ms`);
    console.log(`  imagens baixadas / visíveis: ${images} / ${nav.visible}`);
    console.log(`  heap JS em uso:              ${(heap / 1048576).toFixed(1)} MB`);
    console.log(`  transferido (total):         ${kb(total)}`);
    for (const [kind, n] of [...bytes.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${kind.padEnd(10)} ${kb(n)}`);
    }
  }
  await ctx.close();
}
await browser.close();
