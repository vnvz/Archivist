// Ajustes a partir de feedbacks de usuários (ROADMAP Fase 16): F05 (Sideboard em pontos),
// F06 (menu "Adicionar em…"), F01 (modos Editar/Visualizar) e F04 (wantlist em Material/Main).
// Requer `bun run dev` em execução. Uso: bun run e2e:ajustes
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BASE, SHOTS, collectErrors, createReport, launchBrowser } from './lib.mjs';

const ORACLE = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../packages/core/test/fixtures/validation-oracle.json', import.meta.url),
    ),
    'utf8',
  ),
);
// Deck real do validador oficial: sideboard com 20 pontos (8 de Main + 4 Tariff Ring de Material).
const SIDEBOARD_20 = ORACLE.cases.find((c) => c.id === 'standard-sideboard-16-pontos').raw;

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

async function importDeck(page, text, name) {
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(text);
  await page.locator('.import-summary').waitFor();
  await page.getByLabel('Nome do deck').fill(name);
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
}

const sideboardTitle = (page) =>
  page.locator('.deck-zone', { has: page.locator('#zone-sideboard') }).locator('.deck-zone__title');

// ---------- F05: Sideboard em pontos ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'F05 desktop');
  await importDeck(page, SIDEBOARD_20, 'F05 pontos');
  const title = sideboardTitle(page);
  const button = title.locator('.points-tip__button');
  await button.waitFor({ timeout: 30000 });
  ok('F05: Standard mostra "20 / 15 pts"', (await button.innerText()) === '20 / 15 pts');
  ok(
    'F05: acima do limite fica destacado',
    (await title.locator('.points-tip').getAttribute('data-over')) === 'true',
  );
  ok(
    'F05: rótulo acessível traz pontos e cartas',
    (await button.getAttribute('aria-label')) === 'Sideboard: 20 de 15 pontos, 12 cartas',
  );
  const bubble = title.locator('.points-tip__bubble');
  ok('F05: balão fechado por padrão', !(await bubble.isVisible()));
  await button.hover();
  ok(
    'F05: balão abre ao passar o mouse, com a contagem de cartas',
    (await bubble.isVisible()) && (await bubble.innerText()).startsWith('12 cartas'),
  );
  await page
    .locator('.deck-zone', { has: page.locator('#zone-sideboard') })
    .screenshot({ path: `${SHOTS}ajustes-f05-balao.png` });
  // A validação aponta o mesmo total.
  ok(
    'F05: validação cita os mesmos 20 pontos',
    (await page.locator('.validation').innerText()).includes('20'),
  );

  // Draft: sem limite de pontos ⇒ contagem de cartas.
  await page.locator('.editor-header select').selectOption('DRAFT');
  await page.waitForTimeout(300);
  ok(
    'F05: Draft volta à contagem de cartas',
    (await title.locator('.points-tip__button').count()) === 0 &&
      (await title.locator('.deck-zone__count').innerText()) === '12',
  );
  await page.screenshot({ path: `${SHOTS}ajustes-f05-desktop.png` });
  ok('F05 desktop: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'F05 celular');
  await importDeck(page, SIDEBOARD_20, 'F05 celular');
  await page.getByRole('tab', { name: /Deck/ }).click();
  const title = sideboardTitle(page);
  const button = title.locator('.points-tip__button');
  await button.scrollIntoViewIfNeeded();
  await button.tap();
  const bubble = title.locator('.points-tip__bubble');
  ok('F05 celular: toque abre o balão', await bubble.isVisible());
  ok(
    'F05 celular: aria-expanded acompanha',
    (await button.getAttribute('aria-expanded')) === 'true',
  );
  await button.tap();
  ok('F05 celular: segundo toque fecha', !(await bubble.isVisible()));
  ok('F05 celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
