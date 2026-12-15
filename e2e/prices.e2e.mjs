// Preços do TCGplayer (Fase 17): preço no detalhe da carta pela edição exibida, troca de
// edição, balão "não encontrada" (mouse, teclado e toque), menor anúncio, total do deck no
// editor (Maybeboard fora do total: core/prices/deck-price.test.ts), troca de moeda (lembrada), preços indisponíveis sem quebrar o app e axe nos três
// temas, preço da wantlist. Requer o app em execução com /api/prices disponível. Uso: bun run e2e:prices
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { BASE, SHOTS, collectErrors, createReport, launchBrowser, waitFor } from './lib.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

/** Valor em dinheiro formatado em pt-BR (US$ 0,10; R$ 0,60). */
const MONEY = /(US\$|R\$)\s?\d/;

async function audit(page, selector) {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
  // Espera as animações acabarem, com limite: transições dentro de um <details> fechado
  // (ex.: "Adicionar a uma wantlist") não rodam e nunca terminam.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          // Só as do relógio: as guiadas pela rolagem (cabeçalho, planisfério) não terminam sozinhas.
          .filter(
            (a) =>
              a.timeline instanceof DocumentTimeline &&
              a.effect?.getComputedTiming().iterations !== Infinity,
          )
          .map((a) => a.finished.catch(() => undefined)),
      ),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]),
  );
  return page.evaluate(async (ctx) => {
    const result = await window.axe.run(document.querySelector(ctx), {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((v) => `[${v.impact}] ${v.id}: ${v.nodes[0]?.target.join(' ')}`);
  }, selector);
}

async function newPage(viewport, { currency = 'USD', theme = 'dark', touch = false } = {}) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
  await ctx.addInitScript(
    ([c, t]) => {
      try {
        if (!localStorage.getItem('ga-deckbuilder:currency')) {
          localStorage.setItem('ga-deckbuilder:currency', c);
        }
        localStorage.setItem('ga-theme', t);
      } catch {
        // sem localStorage (about:blank)
      }
    },
    [currency, theme],
  );
  return { ctx, page: await ctx.newPage() };
}

async function openCard(page, name) {
  if (!page.url().includes('#/catalog')) {
    await page.goto(`${BASE}#/catalog`);
  }
  const search = page.getByRole('searchbox', { name: 'Buscar cartas' });
  await search.waitFor({ timeout: 60000 });
  await search.fill(name);
  await page.waitForTimeout(300);
  await page
    .locator('.card-tile', { hasText: new RegExp(`^${name}$`) })
    .first()
    .click();
  const dialog = page.locator('dialog.card-dialog[open]');
  await dialog.waitFor();
  // Espera os preços (uma tentativa ao abrir o app).
  await waitFor(
    page,
    () => {
      const block = document.querySelector('dialog.card-dialog[open] .price-card');
      return Boolean(block) && !block.textContent.includes('Carregando preços');
    },
    null,
    { timeout: 30000 },
  );
  return dialog;
}

const closeDialog = async (page) => {
  await page.keyboard.press('Escape');
  // Com um balão à vista pelo foco, o primeiro Esc só o esconde (WCAG 1.4.13).
  await page.waitForTimeout(150);
  if (await page.locator('dialog.card-dialog[open]').isVisible())
    await page.keyboard.press('Escape');
  await page.locator('dialog.card-dialog[open]').waitFor({ state: 'hidden' });
};

/** Escolhe a edição do menu pelo começo do texto ("HVN #035"). */
async function chooseEdition(dialog, prefix) {
  const select = dialog.locator('select.edition-select');
  const options = await select
    .locator('option')
    .evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent ?? '' })));
  const option = options.find((o) => o.text.startsWith(prefix));
  if (!option) throw new Error(`edição ${prefix} ausente: ${options.map((o) => o.text)}`);
  await select.selectOption(option.value);
}

// ---------- 1. Detalhe da carta (desktop) ----------
{
  const { ctx, page } = await newPage({ width: 1366, height: 900 });
  const errors = collectErrors(page, 'desktop');
  await page.goto(`${BASE}#/catalog`);

  const dialog = await openCard(page, 'Break Apart');
  const block = dialog.locator('.price-card');
  ok(
    'detalhe: bloco "Preço no TCGplayer"',
    await block.getByText('Preço no TCGplayer').isVisible(),
  );
  await chooseEdition(dialog, 'HVN #035');
  const rows = block.locator('.price-tiles');
  const hvnText = await rows.innerText();
  ok(
    'HVN #035: Normal e Foil com valores em US$',
    /Normal/.test(hvnText) && /Foil/.test(hvnText) && MONEY.test(hvnText),
    hvnText.replace(/\s+/g, ' '),
  );
  const link = block.getByRole('link', { name: /Ver no TCGplayer/ });
  ok(
    'link do produto no TCGplayer em nova aba',
    /^https:\/\/www\.tcgplayer\.com\/product\/\d+$/.test((await link.getAttribute('href')) ?? '') &&
      (await link.getAttribute('target')) === '_blank' &&
      /noopener/.test((await link.getAttribute('rel')) ?? ''),
  );
  ok('data de atualização visível', /atualizado em \d{2}\/\d{2}/.test(await block.innerText()));
  // Detalhes de como o preço é obtido (serviços, bibliotecas) não aparecem para o usuário.
  ok(
    'sem nomes de serviços técnicos no detalhe',
    !/TCGCSV|Frankfurter|API|api\.gatcg/.test(await dialog.innerText()),
  );

  await chooseEdition(dialog, 'P26 #014');
  await page.waitForTimeout(100);
  const promoText = await rows.innerText();
  ok('trocar a edição troca o preço', promoText !== hvnText, promoText.replace(/\s+/g, ' '));

  await chooseEdition(dialog, 'RDOPD #048B');
  const lowText = await block.innerText();
  ok('sem preço de mercado: mostra o "menor anúncio" rotulado', /menor anúncio/.test(lowText));
  await closeDialog(page);

  // Balão "não encontrada": FTCA não existe no TCGplayer.
  const ripper = await openCard(page, "Assassin's Ripper");
  await chooseEdition(ripper, 'FTCA #001');
  const missing = ripper.locator('.price-missing .points-tip__button');
  const bubble = ripper.locator('.price-missing .points-tip__bubble');
  ok('FTCA: "— Não encontrada" em vez de preço', /Não encontrada/.test(await missing.innerText()));
  ok('balão fechado antes da interação', !(await bubble.isVisible()));
  await missing.hover();
  ok(
    'mouse: balão "Esta edição não foi encontrada no TCGplayer."',
    (await bubble.isVisible()) &&
      (await bubble.innerText()) === 'Esta edição não foi encontrada no TCGplayer.',
  );
  await page.mouse.move(5, 5);
  // Teclado de verdade: Tab a partir do menu de edições até o botão.
  await ripper.locator('select.edition-select').focus();
  for (let i = 0; i < 8 && !(await missing.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  ok('teclado (Tab): balão visível', await bubble.isVisible());
  ok(
    'balão ligado ao botão por aria-describedby',
    (await missing.getAttribute('aria-describedby')) === (await bubble.getAttribute('id')),
  );
  await page.keyboard.press('Escape');
  ok(
    'Esc esconde o balão aberto pelo foco e o diálogo continua aberto',
    !(await bubble.isVisible()) && (await ripper.isVisible()),
  );
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  ok('focar de novo mostra o balão outra vez', await bubble.isVisible());

  // axe no detalhe com preços, nos três temas.
  for (const theme of ['dark', 'light', 'midnight']) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    const violations = await audit(page, 'dialog.card-dialog[open]');
    ok(`axe: detalhe com preço, tema ${theme}`, violations.length === 0, violations.join(' | '));
  }
  await closeDialog(page);

  // ---------- 2. Total no editor e troca de moeda ----------
  await page.goto(`${BASE}#/decks`);
  await page.getByRole('button', { name: 'Novo deck' }).click();
  const modal = page.locator('dialog.modal[open]');
  await modal.getByLabel('Nome').fill('E2E preços');
  await modal.getByRole('radio', { name: 'Standard' }).check();
  await modal.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  const search = page.getByRole('searchbox', { name: 'Buscar cartas' });
  for (const card of ['Break Apart', 'Cremation Ritual']) {
    await search.fill(card);
    await waitFor(page, () => !document.querySelector('.catalog-results[aria-busy="true"]'));
    const add = page
      .getByRole('button', { name: `Adicionar ${card} em Main Deck`, exact: true })
      .first();
    await add.click();
    await add.click();
  }
  await page.locator('.deck-summary__item--price').click();
  const panel = page.locator('.deck-summary__panel--price');
  const total = panel.locator('tfoot');
  await total.waitFor();
  const totalText = await total.innerText();
  ok('editor: total do deck em US$', MONEY.test(totalText), totalText.replace(/\s+/g, ' '));
  ok('editor: 4 de 4 cópias com preço', /4 de 4/.test(totalText));
  ok(
    'resumo na faixa do deck',
    /(US\$|R\$)/.test(await page.locator('.deck-summary__item--price').innerText()),
  );

  const currency = panel.getByRole('combobox', { name: 'Moeda' });
  await currency.selectOption('BRL');
  await page.waitForTimeout(100);
  const brl = await total.innerText();
  ok('moeda BRL: total em R$', /R\$/.test(brl), brl.replace(/\s+/g, ' '));
  const note = await panel.locator('.price-note').first().innerText();
  ok(
    'nota única da conversão, com a data da cotação',
    /^Convertido de dólar pela cotação de \d{2}\/\d{2}\/\d{4}\.$/.test(note),
    note,
  );
  ok(
    'painel sem nomes de serviços técnicos',
    !/TCGCSV|Frankfurter|API/.test(await panel.innerText()),
  );
  const violations = await audit(page, '.deck-summary');
  ok('axe: painel de preço do deck', violations.length === 0, violations.join(' | '));
  await page.screenshot({ path: `${SHOTS}prices-editor.png` });

  await page.reload();
  await page.locator('.deck-editor').waitFor();
  await page.locator('.deck-summary__item--price').click();
  ok(
    'moeda escolhida lembrada após recarregar',
    (await page
      .locator('.deck-summary__panel--price')
      .getByRole('combobox', { name: 'Moeda' })
      .inputValue()) === 'BRL',
  );

  await page.evaluate(() => {
    try {
      localStorage.removeItem('ga-deckbuilder:currency');
    } catch {
      // ignore
    }
  });
  // ---------- 3. Wantlist: preço de referência (não vai para a exportação) ----------
  await page.goto(`${BASE}#/wants`);
  await page.getByRole('button', { name: 'Nova wantlist' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('Compras');
  await page.getByRole('button', { name: 'Criar wantlist' }).click();
  await page.locator('.empty-deck').waitFor();
  const wantSearch = page.getByRole('searchbox', { name: 'Buscar cartas' });
  await wantSearch.fill('Fast Cure');
  await waitFor(page, () => !document.querySelector('.catalog-results[aria-busy="true"]'));
  await page
    .getByRole('button', { name: 'Adicionar Fast Cure em Compras', exact: true })
    .first()
    .click();
  const fastCure = page.locator('.want-entry', { hasText: 'Fast Cure' });
  await fastCure.waitFor();
  const tag = fastCure.locator('.want-entry__price');
  ok(
    'wantlist, qualquer versão: "a partir de" com a versão mais barata',
    /^a partir de (US|R)\$\s\d+,\d{2} \(\S+ #\d+\)$/.test(await tag.innerText()),
    await tag.innerText(),
  );
  const wantPanel = page.locator('details.want-price');
  await wantPanel.locator('summary').click();
  const anyTotal = await wantPanel.locator('.want-price__value').innerText();
  ok(
    'painel "Preço da wantlist" com total e cópias com preço',
    MONEY.test(anyTotal) && /1 de 1 cópias com preço/.test(await wantPanel.innerText()),
    anyTotal,
  );
  ok('nota da versão mais barata', /pela versão mais barata/.test(await wantPanel.innerText()));
  const version = fastCure.locator('select.want-entry__version');
  const ftc = await version
    .locator('option')
    .evaluateAll((os) => os.find((o) => /FTC/.test(o.textContent ?? ''))?.value);
  await version.selectOption(ftc);
  await page.waitForTimeout(150);
  const fixedTag = await page
    .locator('.want-entry', { hasText: 'Fast Cure' })
    .locator('.want-entry__price')
    .innerText();
  ok(
    'versão escolhida: "cada", pelo preço dela',
    /^(US|R)\$\s\d+,\d{2} cada$/.test(fixedTag),
    fixedTag,
  );
  ok(
    'trocar a versão muda o total',
    (await wantPanel.locator('.want-price__value').innerText()) !== anyTotal,
  );
  const wantViolations = await audit(page, 'details.want-price');
  ok('axe: painel de preço da wantlist', wantViolations.length === 0, wantViolations.join(' | '));
  await page.getByRole('button', { name: 'Exportar' }).click();
  const exportDialog = page.locator('dialog.modal[open]');
  await exportDialog.getByRole('heading', { name: 'Exportar wantlist' }).waitFor();
  ok('exportação da wantlist sem preço', !/US\$|Preço/.test(await exportDialog.innerText()));
  await page.keyboard.press('Escape');

  // Trocar de edição rápido cancela o download da arte anterior (ERR_ABORTED): não é erro.
  const real = errors.filter(
    (e) => !/requestfailed: \S+\/cards\/images\/\S+ net::ERR_ABORTED/.test(e),
  );
  ok('desktop: sem erros no console', real.length === 0, real.join(' | '));
  await ctx.close();
}

// ---------- 3. Celular: toque no balão ----------
{
  const { ctx, page } = await newPage(
    { width: 390, height: 844 },
    { touch: true, theme: 'midnight' },
  );
  const errors = collectErrors(page, 'celular');
  await page.goto(`${BASE}#/catalog`);
  const dialog = await openCard(page, "Assassin's Ripper");
  await chooseEdition(dialog, 'FTCA #001');
  const missing = dialog.locator('.price-missing .points-tip__button');
  await missing.tap();
  ok(
    'toque: balão "não encontrada" abre',
    await dialog.locator('.price-missing .points-tip__bubble').isVisible(),
  );
  const overflow = await page.evaluate(() => {
    const d = document.querySelector('dialog.card-dialog[open] .price-card');
    return d ? d.scrollWidth <= d.clientWidth + 1 : false;
  });
  ok('celular: bloco de preço sem rolagem horizontal', overflow);
  await page.screenshot({ path: `${SHOTS}prices-mobile.png` });
  ok('celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- 4. Preços indisponíveis: o app segue funcionando ----------
{
  const { ctx, page } = await newPage({ width: 1366, height: 900 });
  await ctx.route(/\/api\/prices/, (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto(`${BASE}#/catalog`);
  // Banco de preços de outro teste não existe neste contexto: sem cache.
  const dialog = await openCard(page, 'Break Apart');
  ok(
    'sem /api/prices: "Preços indisponíveis no momento." e o detalhe abre normalmente',
    /Preços indisponíveis no momento\./.test(await dialog.locator('.price-card').innerText()) &&
      (await dialog.locator('select.edition-select').isVisible()),
  );
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
