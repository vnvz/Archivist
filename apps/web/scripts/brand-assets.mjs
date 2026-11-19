// Gera as imagens da marca em `apps/web/public/` a partir de `brand-assets.html`:
//   og.png               (1200×630) prévia do link em redes sociais e mensageiros
//   apple-touch-icon.png (180×180)  ícone ao salvar o site na tela inicial
//   icon-192.png, icon-512.png       ícones do app instalável (manifest.webmanifest)
//   icon-maskable-512.png            ícone recortável (Android), desenho na zona segura
// Uso (na raiz do repositório): bun run brand:assets
// Usa o mesmo Edge/Chrome dos testes ponta a ponta (`E2E_BROWSER_PATH` para outro).
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchBrowser } from '../../../e2e/lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', 'public');
const require = createRequire(join(here, '..', 'package.json'));
const cinzel = require.resolve('@fontsource-variable/cinzel/files/cinzel-latin-wght-normal.woff2');

const html = readFileSync(join(here, 'brand-assets.html'), 'utf8')
  .replace('CINZEL_URL', pathToFileURL(cinzel).href)
  .replaceAll('FAVICON_URL', pathToFileURL(join(publicDir, 'favicon.svg')).href);
const tmp = join(here, '.brand-assets.tmp.html');
writeFileSync(tmp, html);

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1300, height: 2200 } });
  await page.goto(pathToFileURL(tmp).href);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#og').screenshot({ path: join(publicDir, 'og.png') });
  await page.locator('#icon').screenshot({ path: join(publicDir, 'apple-touch-icon.png') });
  await page.locator('#icon192').screenshot({ path: join(publicDir, 'icon-192.png') });
  await page.locator('#icon512').screenshot({ path: join(publicDir, 'icon-512.png') });
  await page.locator('#maskable').screenshot({ path: join(publicDir, 'icon-maskable-512.png') });
} finally {
  await browser.close();
  rmSync(tmp, { force: true });
}
console.log('og.png e ícones gerados em', publicDir);
