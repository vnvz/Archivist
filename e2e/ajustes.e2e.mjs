// Ajustes a partir de feedbacks de usuários (ROADMAP Fase 16): F05 (Sideboard em pontos),
// F06 (menu "Adicionar em…"), F01 (modos Editar/Visualizar) e F04 (wantlist em Material/Main).
// Requer `bun run dev` em execução. Uso: bun run e2e:ajustes
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
  waitFor,
  zoneCount,
} from './lib.mjs';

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
    (await button.getAttribute('aria-label')) ===
      '20 / 15 pts — Sideboard: 20 de 15 pontos, 12 cartas',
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
    (await page.locator('.deck-summary__panel--validation').innerText()).includes('20'),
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

// ---------- F01: modos Editar / Visualizar ----------
const modeRadio = (page, name) =>
  page.locator('.edit-mode-toggle').getByRole('radio', { name, exact: true });
const isChecked = async (locator) => (await locator.getAttribute('aria-checked')) === 'true';
const storedMode = (page) => page.evaluate(() => localStorage.getItem('ga-deckbuilder:edit-mode'));

{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'F01 desktop');
  await page.goto(BASE);
  await page.evaluate(() => localStorage.setItem('ga-deckbuilder:edit-mode', 'view'));

  await createDeck(page, 'F01 modos', 'Standard');
  ok(
    'F01: deck novo abre em Editar (mesmo com Visualizar salvo)',
    await isChecked(modeRadio(page, 'Editar')),
  );
  ok('F01: Editar mostra o catálogo', await page.locator('.editor-catalog').isVisible());
  await page.getByRole('searchbox', { name: 'Buscar cartas' }).fill('Creative Tinder');
  await page
    .getByRole('button', { name: 'Adicionar Creative Tinder em Main Deck', exact: true })
    .first()
    .click();
  await page.waitForTimeout(300);

  await modeRadio(page, 'Visualizar').click();
  ok('F01: Visualizar marcado', await isChecked(modeRadio(page, 'Visualizar')));
  ok('F01: Visualizar esconde o catálogo', !(await page.locator('.editor-catalog').isVisible()));
  ok(
    'F01: Visualizar esconde +/−, mover, remover e "Adicionar em"',
    (await page.locator('.editor-deck .qty-button').count()) === 0 &&
      (await page.locator('.editor-deck .deck-entry__move').count()) === 0 &&
      (await page.locator('.editor-deck .deck-tile__controls').count()) === 0 &&
      (await page.locator('#add-target-label').count()) === 0,
  );
  ok(
    'F01: cartas continuam na lista, com a quantidade acessível',
    (await page.locator('#zone-main ~ .deck-tiles .deck-tile').count()) === 1 &&
      (await page.locator('.deck-tile__qty .visually-hidden').first().textContent()) === '1 cópia',
  );
  const widths = await page.evaluate(() => ({
    deck: document.querySelector('.editor-deck').getBoundingClientRect().width,
    layout: document.querySelector('.editor-layout').getBoundingClientRect().width,
  }));
  ok(
    'F01: a lista ocupa a largura disponível',
    widths.deck >= widths.layout - 2,
    JSON.stringify(widths),
  );
  await page.locator('#zone-main ~ .deck-tiles .deck-tile__image').first().click();
  const dialog = page.locator('dialog.card-dialog[open]');
  await dialog.waitFor();
  ok(
    'F01: detalhe da carta sem botões de adicionar',
    (await dialog.locator('.card-detail__add').count()) === 0 &&
      (await dialog.locator('.want-add-section').count()) === 0,
  );
  await page.keyboard.press('Escape');
  await page.screenshot({ path: `${SHOTS}ajustes-f01-visualizar.png` });
  ok('F01: preferência salva como Visualizar', (await storedMode(page)) === 'view');

  // Lista compacta também sem controles.
  await page.getByRole('radio', { name: 'Lista', exact: true }).click();
  ok(
    'F01: lista compacta sem controles, com a quantidade',
    (await page.locator('.deck-entry .qty-button').count()) === 0 &&
      (await page.locator('.deck-entry .icon-button').count()) === 0 &&
      (await page.locator('.deck-entry .deck-entry__qty').first().innerText()) === '1',
  );
  await page.getByRole('radio', { name: 'Imagens', exact: true }).click();

  await page.reload();
  await page.locator('.deck-editor').waitFor();
  ok(
    'F01: deck existente reabre no último modo (Visualizar)',
    await isChecked(modeRadio(page, 'Visualizar')),
  );
  await modeRadio(page, 'Editar').click();
  ok(
    'F01: voltar a Editar mostra catálogo e controles',
    (await page.locator('.editor-catalog').isVisible()) &&
      (await page.locator('#add-target-label').count()) === 1,
  );
  ok('F01: preferência salva como Editar', (await storedMode(page)) === 'edit');

  // Wantlist: mesma preferência.
  await modeRadio(page, 'Visualizar').click();
  await page.goto(`${BASE}#/wants`);
  await page.getByRole('button', { name: 'Nova wantlist' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('F01 wants');
  await page.getByRole('button', { name: 'Criar wantlist' }).click();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  ok('F01: wantlist nova (vazia) abre em Editar', await isChecked(modeRadio(page, 'Editar')));
  await page.getByRole('searchbox', { name: 'Buscar cartas' }).fill('Creative Tinder');
  await page
    .getByRole('button', { name: 'Adicionar Creative Tinder em F01 wants', exact: true })
    .first()
    .click();
  await page.locator('.want-entry').first().waitFor();
  await modeRadio(page, 'Visualizar').click();
  ok(
    'F01: wantlist em Visualizar: sem catálogo, versão, observação e +/−',
    !(await page.locator('.editor-catalog').isVisible()) &&
      (await page.locator('.want-entry__version').count()) === 0 &&
      (await page.locator('.want-entry__note').count()) === 0 &&
      (await page.locator('.want-entry .qty-button').count()) === 0 &&
      (await page.locator('.want-entry__meta').first().innerText()).length > 0,
  );
  await page.reload();
  await page.locator('.want-entry').first().waitFor();
  ok('F01: wantlist reabre no último modo', await isChecked(modeRadio(page, 'Visualizar')));
  ok('F01 desktop: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'F01 celular');
  await importDeck(page, SIDEBOARD_20, 'F01 celular');
  // Em Editar, o seletor fica na aba do deck (acima da lista).
  await page.getByRole('tab', { name: /Deck/ }).tap();
  await modeRadio(page, 'Visualizar').tap();
  ok('F01 celular: abas Buscar/Deck escondidas', !(await page.locator('.editor-tabs').isVisible()));
  ok('F01 celular: deck visível', await page.locator('.editor-deck').isVisible());
  const overflow = await horizontalOverflow(page);
  ok(
    'F01 celular: sem rolagem horizontal',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  await page.screenshot({ path: `${SHOTS}ajustes-f01-celular.png`, fullPage: false });
  await modeRadio(page, 'Editar').tap();
  ok('F01 celular: Editar volta com as abas', await page.locator('.editor-tabs').isVisible());
  ok(
    'F01 celular: e continua na aba do deck',
    (await page.getByRole('tab', { name: /Deck/ }).getAttribute('aria-selected')) === 'true',
  );
  ok('F01 celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- F04: wantlist em Material Deck e Main Deck ----------
const sectionOf = (page, title) =>
  page.locator('.want-section', { has: page.getByRole('heading', { name: title }) });
const sectionNames = (page, title) =>
  sectionOf(page, title)
    .locator('.want-entry__name')
    .evaluateAll((els) => els.map((e) => e.firstChild.textContent));
const sectionCount = async (page, title) =>
  Number(await sectionOf(page, title).locator('.deck-zone__count').textContent());

async function createWantlist(page, name) {
  await page.goto(`${BASE}#/wants`);
  await page.getByRole('button', { name: 'Nova wantlist' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill(name);
  await page.getByRole('button', { name: 'Criar wantlist' }).click();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
}

async function quickAdd(page, card, wantlist) {
  await page.getByRole('searchbox', { name: 'Buscar cartas' }).fill(card);
  await gridItem(page, card).first().waitFor({ timeout: 30000 });
  await page
    .getByRole('button', { name: `Adicionar ${card} em ${wantlist}`, exact: true })
    .first()
    .click();
}

{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'F04 desktop');
  await createWantlist(page, 'F04 trocas');
  await quickAdd(page, 'Spirit of Fire', 'F04 trocas');
  await quickAdd(page, 'Creative Tinder', 'F04 trocas');
  await quickAdd(page, 'Creative Tinder', 'F04 trocas');
  await quickAdd(page, 'Atmos Shield', 'F04 trocas');
  await waitFor(page, () => document.querySelectorAll('.want-entry').length === 3);

  const headings = await page
    .locator('.want-section .deck-zone__title')
    .evaluateAll((els) => els.map((e) => e.firstChild.textContent));
  ok(
    'F04: seções Material Deck e Main Deck, nessa ordem',
    headings.join() === 'Material Deck,Main Deck',
    headings.join(),
  );
  ok(
    'F04: Champion no Material; Action e token no Main',
    (await sectionNames(page, 'Material Deck')).join() === 'Spirit of Fire' &&
      (await sectionNames(page, 'Main Deck')).join() === 'Atmos Shield,Creative Tinder',
  );
  ok(
    'F04: contagem por seção',
    (await sectionCount(page, 'Material Deck')) === 1 &&
      (await sectionCount(page, 'Main Deck')) === 3,
  );
  const doubt = page
    .locator('.want-entry', { hasText: 'Atmos Shield' })
    .locator('.want-entry__doubt');
  ok(
    'F04: token (sem seção certa) fica no Main com aviso visível',
    (await doubt.isVisible()) &&
      (await doubt.innerText()).includes('não é carta de Main Deck nem de Material Deck'),
  );
  ok(
    'F04: cartas classificadas sem aviso',
    (await page
      .locator('.want-entry', { hasText: 'Creative Tinder' })
      .locator('.want-entry__doubt')
      .count()) === 0,
  );

  // Registro gravado antes do F04 (mesmo esquema 1), com uma carta que saiu do catálogo.
  await page.waitForTimeout(800);
  const id = decodeURIComponent(new URL(page.url()).hash.split('/')[2] ?? '');
  await page.evaluate(async (wantlistId) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('ga-deckbuilder-user');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const store = (mode) => db.transaction('wantlists', mode).objectStore('wantlists');
    const record = await new Promise((resolve) => {
      const get = store('readonly').get(wantlistId);
      get.onsuccess = () => resolve(get.result);
    });
    const entries = [
      ...record.entries,
      {
        cardId: 'sumiu12345',
        editionId: null,
        quantity: 2,
        nameSnapshot: 'Carta Removida',
        note: '',
      },
    ];
    await new Promise((resolve) => {
      const put = store('readwrite').put({ ...record, entries });
      put.onsuccess = () => resolve(null);
    });
    db.close();
  }, id);
  await page.reload();
  await page.locator('.want-entry').first().waitFor();
  const removed = page.locator('.want-entry', { hasText: 'Carta Removida' });
  ok(
    'F04: wantlist salva antes continua inteira; carta fora do catálogo no Main com aviso',
    (await page.locator('.want-entry').count()) === 4 &&
      (await sectionNames(page, 'Main Deck')).includes('Carta Removida') &&
      (await removed.locator('.want-entry__doubt').innerText()).includes('fora do catálogo') &&
      (await sectionCount(page, 'Material Deck')) + (await sectionCount(page, 'Main Deck')) === 6,
  );
  await page.screenshot({ path: `${SHOTS}ajustes-f04-wantlist.png` });

  await page.getByRole('button', { name: 'Exportar' }).click();
  const exportDialog = page.locator('dialog.modal[open]');
  await exportDialog.getByRole('tab', { name: 'Texto' }).click();
  const text = await exportDialog.locator('textarea').inputValue();
  ok(
    'F04: texto exportado separado em Material Deck e Main Deck',
    text ===
      'F04 trocas\n\n# Material Deck\n1 Spirit of Fire\n\n# Main Deck\n1 Atmos Shield\n2 Carta Removida\n2 Creative Tinder\n',
    JSON.stringify(text),
  );
  await exportDialog.getByRole('tab', { name: 'Imagem' }).click();
  await waitFor(page, () => !document.querySelector('dialog[open] .export-image__preview p'));
  await exportDialog
    .locator('.export-image__preview')
    .screenshot({ path: `${SHOTS}ajustes-f04-imagem.png` });
  ok('F04 desktop: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'F04 celular');
  await createWantlist(page, 'F04 celular');
  await quickAdd(page, 'Spirit of Fire', 'F04 celular');
  await quickAdd(page, 'Atmos Shield', 'F04 celular');
  await page.getByRole('tab', { name: /^Wantlist [(]/ }).tap();
  await page.locator('.want-section').first().waitFor();
  ok(
    'F04 celular: seções visíveis',
    (await sectionOf(page, 'Material Deck').isVisible()) &&
      (await sectionOf(page, 'Main Deck').isVisible()),
  );
  const overflow = await horizontalOverflow(page);
  ok(
    'F04 celular: sem rolagem horizontal (aviso longo quebra linha)',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  await page.locator('.want-section').last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}ajustes-f04-celular.png` });
  ok('F04 celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- Catálogo recolhível ao lado do editor ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'Catálogo recolhível desktop');
  await page.goto(BASE);
  await page.evaluate(() => localStorage.removeItem('ga-deckbuilder:catalog-collapsed'));
  await createDeck(page, 'Catálogo recolhível', 'Standard');

  const toggle = page.locator('.catalog-collapse');
  const search = page.getByRole('searchbox', { name: 'Buscar cartas' });
  const deckWidth = () =>
    page.evaluate(() => document.querySelector('.editor-deck').getBoundingClientRect().width);
  await search.fill('Creative Tinder');
  await page
    .getByRole('button', { name: 'Adicionar Creative Tinder em Main Deck', exact: true })
    .first()
    .click();
  await page.waitForTimeout(300);

  ok(
    'Recolher: botão "Recolher catálogo" aberto por padrão',
    (await toggle.innerText()).trim() === 'Recolher catálogo' &&
      (await toggle.getAttribute('aria-expanded')) === 'true',
  );
  const before = await deckWidth();
  await toggle.click();
  await page.waitForTimeout(200);
  const after = await deckWidth();
  ok(
    'Recolher: vira "Mostrar catálogo", com aria-expanded=false',
    (await toggle.innerText()).replace(/\s+/g, ' ').trim() === 'Mostrar catálogo' &&
      (await toggle.getAttribute('aria-expanded')) === 'false',
  );
  ok('Recolher: a busca do catálogo some', !(await search.isVisible()));
  ok('Recolher: a lista ganha o espaço', after > before + 300, JSON.stringify({ before, after }));
  ok(
    'Recolher: o foco fica no botão',
    await toggle.evaluate((el) => el === document.activeElement),
  );
  ok(
    'Recolher: a lista continua editável (+/− presentes)',
    (await page.locator('.editor-deck .qty-button').count()) > 0,
  );
  ok(
    'Recolher: escolha guardada',
    (await page.evaluate(() => localStorage.getItem('ga-deckbuilder:catalog-collapsed'))) ===
      'collapsed',
  );
  await page.screenshot({ path: `${SHOTS}ajustes-catalogo-recolhido.png` });

  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  ok(
    'Recolher: Enter no botão mostra o catálogo de novo, com a busca preservada',
    (await search.isVisible()) && (await search.inputValue()) === 'Creative Tinder',
  );
  await toggle.click();

  await page.reload();
  await page.locator('.deck-editor').waitFor();
  ok(
    'Recolher: continua recolhido ao reabrir',
    (await page.locator('.catalog-collapse').getAttribute('aria-expanded')) === 'false' &&
      !(await search.isVisible()),
  );

  await modeRadio(page, 'Visualizar').click();
  const viewWidths = await page.evaluate(() => ({
    deck: document.querySelector('.editor-deck').getBoundingClientRect().width,
    layout: document.querySelector('.editor-layout').getBoundingClientRect().width,
  }));
  ok(
    'Recolher + Visualizar: a lista ocupa toda a largura',
    viewWidths.deck >= viewWidths.layout - 2,
    JSON.stringify(viewWidths),
  );
  await modeRadio(page, 'Editar').click();

  // Como `createWantlist`, mas sem esperar a grade: o catálogo abre recolhido.
  await page.goto(`${BASE}#/wants`);
  await page.getByRole('button', { name: 'Nova wantlist' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('Catálogo recolhível');
  await page.getByRole('button', { name: 'Criar wantlist' }).click();
  await page.locator('.editor-layout').waitFor({ timeout: 30000 });
  ok(
    'Recolher: a wantlist usa a mesma escolha',
    (await page.locator('.catalog-collapse').getAttribute('aria-expanded')) === 'false' &&
      !(await page.getByRole('searchbox', { name: 'Buscar cartas' }).isVisible()),
  );
  await page.locator('.catalog-collapse').click();
  ok(
    'Recolher: na wantlist, mostrar volta a busca',
    await page.getByRole('searchbox', { name: 'Buscar cartas' }).isVisible(),
  );
  ok('Recolher desktop: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.evaluate(() => localStorage.setItem('ga-deckbuilder:catalog-collapsed', 'collapsed'));
  await createDeck(page, 'Catálogo recolhível celular', 'Standard');
  ok(
    'Recolher celular: sem botão; a aba de busca mostra o catálogo mesmo com a escolha salva',
    !(await page.locator('.catalog-collapse').isVisible()) &&
      (await page.getByRole('searchbox', { name: 'Buscar cartas' }).isVisible()),
  );
  await ctx.close();
}

// ---------- Versão do site no rodapé (CHANGELOG.md) ----------
{
  const { version } = JSON.parse(
    readFileSync(fileURLToPath(new URL('../apps/web/package.json', import.meta.url)), 'utf8'),
  );
  for (const [label, viewport] of [
    ['desktop', { width: 1366, height: 900 }],
    ['celular', { width: 390, height: 844 }],
  ]) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    await page.goto(BASE);
    const line = page.locator('.app-footer__version');
    await line.waitFor({ timeout: 30000 });
    // A página inicial só aparece depois de ler as listas salvas (a altura muda).
    await page.locator('.home__hero, .hub__intro').first().waitFor();
    // Fim da página: o rodapé reserva espaço para a barra de abas fixa do celular.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    ok(
      `Versão ${label}: rodapé mostra "Versão ${version}"`,
      (await line.innerText()) === `Versão ${version}`,
      await line.innerText(),
    );
    const box = await line.boundingBox();
    const tabbar = await page.locator('.app-nav').boundingBox();
    ok(
      `Versão ${label}: visível, sem ficar sob a barra de abas`,
      box !== null &&
        (await line.isVisible()) &&
        (label === 'desktop' || tabbar === null || box.y + box.height <= tabbar.y),
      JSON.stringify({ box, tabbar }),
    );
    // Crédito do lead dev (spec 07): nome visível; se virar link, abre em nova aba com noopener.
    const credit = page.locator('.app-footer__credit');
    ok(
      `Crédito ${label}: rodapé mostra "Lead dev: maintainer (Omnidex)"`,
      (await credit.innerText()) === 'Lead dev: maintainer (Omnidex)',
      await credit.innerText(),
    );
    const creditLink = credit.locator('a');
    if ((await creditLink.count()) > 0) {
      ok(
        `Crédito ${label}: link externo com target e rel`,
        (await creditLink.getAttribute('target')) === '_blank' &&
          ((await creditLink.getAttribute('rel')) ?? '').includes('noopener'),
      );
    }
    ok(
      `Crédito ${label}: sem rolagem horizontal`,
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    );
    if (label === 'celular') await page.screenshot({ path: `${SHOTS}ajustes-versao-celular.png` });
    await ctx.close();
  }
}

await browser.close();
process.exit(report.finish());
