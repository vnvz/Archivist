// Ajustes a partir de feedbacks de usuários (ROADMAP Fase 16): F05 (Sideboard em pontos),
// F06 (menu "Adicionar em…"), F01 (modos Editar/Visualizar) e F04 (wantlist em Material/Main).
// Requer `bun run dev` em execução. Uso: bun run e2e:ajustes
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BASE, SHOTS, collectErrors, createReport, launchBrowser, zoneCount } from './lib.mjs';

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

// ---------- F06: menu "Adicionar em…" no detalhe da carta ----------
const gridItem = (page, name) =>
  page
    .locator('.card-grid__item')
    .filter({ has: page.locator('.card-tile__name', { hasText: new RegExp(`^${name}$`) }) });

async function openCard(page, name) {
  await page.getByRole('searchbox', { name: 'Buscar cartas' }).fill(name);
  await gridItem(page, name).first().waitFor({ timeout: 30000 });
  await gridItem(page, name).first().locator('.card-tile').click();
  const dialog = page.locator('dialog.card-dialog[open]');
  await dialog.waitFor();
  return dialog;
}

async function createDeck(page, name, formatLabel) {
  await page.goto(`${BASE}#/decks`);
  await page.getByRole('button', { name: 'Novo deck' }).first().click();
  const modal = page.locator('dialog.modal[open]');
  await modal.getByLabel('Nome').fill(name);
  await modal.getByRole('radio', { name: formatLabel }).check();
  await modal.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
}

const focusedText = (page) => page.evaluate(() => document.activeElement?.textContent ?? '');

{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'F06 desktop');
  await createDeck(page, 'F06 menu', 'Standard');

  let dialog = await openCard(page, 'Creative Tinder');
  const toggle = dialog.getByRole('button', { name: 'Adicionar em…' });
  ok(
    'F06: botão principal continua (Main Deck)',
    await dialog.getByRole('button', { name: 'Adicionar em Main Deck' }).isVisible(),
  );
  ok(
    'F06: "Adicionar em…" ao lado, fechado',
    (await toggle.getAttribute('aria-expanded')) === 'false',
  );

  // Teclado: seta abre e foca o primeiro item; Enter adiciona; foco volta ao botão.
  await toggle.focus();
  await page.keyboard.press('ArrowDown');
  const menu = dialog.getByRole('menu');
  const items = await menu.getByRole('menuitem').allTextContents();
  ok('F06: menu com Sideboard e Maybeboard', items.join() === 'Sideboard,Maybeboard', items.join());
  ok('F06: seta para baixo foca o primeiro item', (await focusedText(page)) === 'Sideboard');
  await page.keyboard.press('ArrowDown');
  ok('F06: setas movem o foco', (await focusedText(page)) === 'Maybeboard');
  await page.keyboard.press('ArrowDown');
  ok('F06: setas dão a volta', (await focusedText(page)) === 'Sideboard');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  ok('F06: Enter adiciona ao Sideboard', (await zoneCount(page, 'sideboard')) === 1);
  ok('F06: tela da carta continua aberta', await dialog.isVisible());
  ok(
    'F06: menu fecha e o foco volta ao botão',
    !(await menu.isVisible()) && (await focusedText(page)) === 'Adicionar em…',
  );
  ok(
    'F06: mesmo aviso do botão principal',
    (await page.locator('.edit-toast__text').innerText()).includes('Sideboard'),
  );

  // Esc fecha só o menu, não a tela da carta.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  ok(
    'F06: Esc fecha o menu e mantém a carta aberta',
    !(await menu.isVisible()) &&
      (await dialog.isVisible()) &&
      (await focusedText(page)) === 'Adicionar em…',
  );

  // Clique: Maybeboard.
  await toggle.click();
  await menu.getByRole('menuitem', { name: 'Maybeboard' }).click();
  await page.waitForTimeout(300);
  ok('F06: clique adiciona ao Maybeboard', (await zoneCount(page, 'maybeboard')) === 1);
  await page.keyboard.press('Escape');

  // Token: Sideboard desativado com o motivo visível.
  dialog = await openCard(page, 'Atmos Shield');
  await dialog.getByRole('button', { name: 'Adicionar em…' }).click();
  const sideboardItem = dialog.getByRole('menuitem', { name: /^Sideboard/ });
  ok(
    'F06: token: Sideboard desativado, com motivo',
    (await sideboardItem.getAttribute('aria-disabled')) === 'true' &&
      (await sideboardItem.locator('.add-to-menu__reason').innerText()).length > 10,
    await sideboardItem.innerText(),
  );
  await page.screenshot({ path: `${SHOTS}ajustes-f06-menu.png` });
  await sideboardItem.click({ force: true });
  await page.waitForTimeout(200);
  ok('F06: opção desativada não adiciona', (await zoneCount(page, 'sideboard')) === 1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Pantheon: sem sideboard.
  await createDeck(page, 'F06 pantheon', 'Pantheon');
  dialog = await openCard(page, 'Creative Tinder');
  await dialog.getByRole('button', { name: 'Adicionar em…' }).click();
  const pantheonItem = dialog.getByRole('menuitem', { name: /^Sideboard/ });
  ok(
    'F06: Pantheon: Sideboard desativado, com motivo',
    (await pantheonItem.getAttribute('aria-disabled')) === 'true' &&
      (await pantheonItem.locator('.add-to-menu__reason').count()) === 1,
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Wantlist: o menu não aparece.
  await page.goto(`${BASE}#/wants`);
  await page.getByRole('button', { name: 'Nova wantlist' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('F06 wants');
  await page.getByRole('button', { name: 'Criar wantlist' }).click();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  dialog = await openCard(page, 'Creative Tinder');
  ok(
    'F06: wantlist sem o menu "Adicionar em…"',
    (await dialog.getByRole('button', { name: 'Adicionar em…' }).count()) === 0,
  );
  ok('F06 desktop: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
