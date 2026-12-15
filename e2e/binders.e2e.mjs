// Verificação ponta a ponta da seção Binder (spec 12): criar, adicionar pelo "+" e pelo detalhe
// da carta, mudar quantidade/edição/acabamento/condição, persistir, valor de referência,
// exportar texto/CSV, importar com prévia, catálogo, lista (renomear, duplicar, excluir com
// desfazer), axe nos três temas e larguras de 360/390/768 e 760–1099 px.
// Requer `bun run dev` (com /api/prices, para o valor). Uso: bun run e2e:binders
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
  waitFor,
} from './lib.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

const MONEY = /(US\$|R\$)\s?\d/;

async function audit(page, selector = 'body') {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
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
    return result.violations.map(
      (v) => `[${v.impact}] ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`,
    );
  }, selector);
}

/** Linhas do binder aberto: "qtd nome | edição | acabamento | condição | observação". */
async function entries(page) {
  return page.locator('.binder-entry').evaluateAll((items) =>
    items.map((li) => {
      const name = li.querySelector('.want-entry__name')?.textContent?.trim() ?? '';
      const qty = li.querySelector('.deck-entry__qty')?.textContent?.trim() ?? '';
      const [edition, finish, condition] = [...li.querySelectorAll('select')].map(
        (s) => s.selectedOptions[0]?.textContent?.trim() ?? '',
      );
      const note = li.querySelector('.want-entry__note')?.value ?? '';
      return [`${qty} ${name}`, edition, finish, condition, note].filter(Boolean).join(' | ');
    }),
  );
}

const gridItem = (page, name) =>
  page
    .locator('.card-grid__item')
    .filter({ has: page.locator('.card-tile__name', { hasText: new RegExp(`^${name}$`) }) });

async function search(page, text) {
  const input = page.getByRole('searchbox', { name: 'Buscar cartas' });
  await input.fill(text);
  await gridItem(page, text).waitFor();
}

async function openCard(page, name) {
  await search(page, name);
  await gridItem(page, name).locator('.card-tile').click();
  const dialog = page.locator('dialog.card-dialog[open]');
  await dialog.waitFor();
  return dialog;
}

async function closeDialog(page) {
  await page.keyboard.press('Escape');
  await waitFor(page, () => !document.querySelector('dialog[open]'));
}

{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await ctx.addInitScript(() => {
    try {
      if (!localStorage.getItem('ga-deckbuilder:currency')) {
        localStorage.setItem('ga-deckbuilder:currency', 'USD');
      }
    } catch {
      // about:blank
    }
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');

  // ---------- Seção vazia e criação ----------
  await page.goto(`${BASE}#/binders`);
  await page.getByRole('heading', { name: 'Nenhum binder ainda' }).waitFor();
  ok(
    'navegação: "Binders" no cabeçalho (desktop), marcada como atual',
    (await page.locator('.app-nav__link[aria-current="page"]').textContent()) === 'Binders',
  );
  ok('título da aba', (await page.title()).startsWith('Binders ·'), await page.title());
  await page.getByRole('button', { name: 'Novo binder' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('Coleção');
  await page.getByRole('button', { name: 'Criar binder' }).click();
  await page.locator('.empty-deck').first().waitFor();
  ok('criar abre o editor', page.url().includes('#/binders/'));

  // ---------- "+" na busca: 1 cópia, edição padrão, Normal, NM ----------
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  await search(page, 'Slime Eruption');
  const plus = gridItem(page, 'Slime Eruption').getByRole('button', {
    name: 'Adicionar Slime Eruption em Coleção',
  });
  await plus.click();
  await plus.click();
  await page.locator('.binder-entry').first().waitFor();
  const first = (await entries(page)).join(';');
  ok(
    '"+" adiciona Normal/NM e soma',
    /^2 Slime Eruption \| .+ \| Normal \| Near Mint \(NM\)$/.test(first),
    first,
  );

  // ---------- Desfazer/refazer ----------
  await page.getByRole('button', { name: 'Desfazer' }).click();
  ok('desfazer volta uma cópia', (await entries(page))[0]?.startsWith('1 Slime Eruption'));
  await page.getByRole('button', { name: 'Refazer' }).click();
  ok('refazer', (await entries(page))[0]?.startsWith('2 Slime Eruption'));

  // ---------- Detalhe da carta: edição, acabamento, condição, quantidade e observação ----------
  const dialog = await openCard(page, 'Spirit of Fire');
  ok(
    'detalhe: "Adicionar a este binder" aberto, sem o "Adicionar" comum',
    (await dialog.locator('.binder-add-section[open] summary').textContent()).startsWith(
      'Adicionar a este binder',
    ) && (await dialog.locator('.card-detail__add').count()) === 0,
  );
  const form = dialog.locator('form.binder-add');
  const alc = await form
    .getByLabel('Edição', { exact: true })
    .locator('option', { hasText: '(ALC) #001' })
    .first()
    .getAttribute('value');
  await form.getByLabel('Edição', { exact: true }).selectOption(alc);
  await form.getByLabel('Acabamento').selectOption('foil');
  await form.getByLabel('Condição').selectOption('LP');
  await form.getByLabel('Quantidade').fill('2');
  await form.getByLabel('Observação (opcional)').fill('  assinada  ');
  await form.getByRole('button', { name: 'Adicionar a este binder' }).click();
  await dialog.getByText('2× Spirit of Fire adicionada(s) a “Coleção”.').waitFor();
  // Mesma carta e edição, outro acabamento: entrada separada.
  await form.getByLabel('Acabamento').selectOption('normal');
  await form.getByLabel('Condição').selectOption('NM');
  await form.getByLabel('Quantidade').fill('1');
  await form.getByLabel('Observação (opcional)').fill('');
  await form.getByRole('button', { name: 'Adicionar a este binder' }).click();
  await closeDialog(page);
  await waitFor(page, () => document.querySelectorAll('.binder-entry').length === 3);
  const afterDetail = await entries(page);
  ok(
    'acabamentos e condições diferentes ficam separados; observação normalizada',
    afterDetail.some((e) =>
      /^2 Spirit of Fire \| .*\(ALC\) #001.* \| Foil \| Lightly Played \(LP\) \| assinada$/.test(e),
    ) &&
      afterDetail.some((e) =>
        /^1 Spirit of Fire \| .*\(ALC\) #001.* \| Normal \| Near Mint \(NM\)$/.test(e),
      ),
    afterDetail.join(';'),
  );

  // ---------- Editar na lista: quantidade, acabamento (junta), condição ----------
  const slime = page.locator('.binder-entry', { hasText: 'Slime Eruption' });
  await slime.getByRole('button', { name: 'Adicionar uma cópia de Slime Eruption' }).click();
  await slime.getByLabel('Acabamento de Slime Eruption').selectOption('curio-foil');
  await slime.getByLabel('Condição de Slime Eruption').selectOption('MP');
  const spiritNormal = page.locator('.binder-entry', { hasText: 'Spirit of Fire' }).filter({
    has: page.locator('select option:checked', { hasText: /^Normal$/ }),
  });
  // Condição primeiro (ainda é uma entrada nova), depois o acabamento: aí junta com a Foil/LP.
  await spiritNormal.getByLabel('Condição de Spirit of Fire').selectOption('LP');
  await spiritNormal.getByLabel('Acabamento de Spirit of Fire').selectOption('foil');
  await waitFor(page, () => document.querySelectorAll('.binder-entry').length === 2);
  const edited = await entries(page);
  ok(
    'trocar acabamento/condição para os de outra entrada junta as duas (soma)',
    edited.some((e) =>
      /^3 Spirit of Fire \| .* \| Foil \| Lightly Played \(LP\) \| assinada$/.test(e),
    ) &&
      edited.some((e) =>
        /^3 Slime Eruption \| .* \| Curio Foil \| Moderately Played \(MP\)$/.test(e),
      ),
    edited.join(';'),
  );

  // ---------- Valor de referência ----------
  const value = page.locator('.binder-value');
  await value.waitFor();
  const valueText = (await value.textContent()) ?? '';
  ok(
    'valor de referência no cabeçalho (ou aviso de preços indisponíveis)',
    MONEY.test(valueText) ||
      valueText.includes('sem preço ainda') ||
      valueText.includes('indisponíveis'),
    valueText,
  );
  if (MONEY.test(valueText)) {
    await page.locator('.binder-value__info .points-tip__button').focus();
    const tip = await page.locator('.binder-value__tip').textContent();
    ok('balão: base do valor (TCGplayer) e condição não altera', tip.includes('TCGplayer'), tip);
  }

  // ---------- Persistência ----------
  await page.waitForTimeout(800);
  await page.reload();
  await page.locator('.binder-entry').first().waitFor();
  ok(
    'recarregar mantém tudo',
    (await entries(page)).join(';') === edited.join(';'),
    (await entries(page)).join(';'),
  );

  // ---------- Filtro e ordenação ----------
  await page.getByLabel('Acabamento', { exact: true }).selectOption('curio-foil');
  ok(
    'filtro por acabamento',
    (await entries(page)).length === 1 && (await entries(page))[0].includes('Slime'),
  );
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await page.getByLabel('Ordenar por', { exact: true }).selectOption('quantity');
  ok('ordenação aplicada sem perder entradas', (await entries(page)).length === 2);

  // ---------- Exportação: texto ----------
  await page.getByRole('button', { name: 'Exportar / importar' }).click();
  const exportDialog = page.locator('dialog.modal[open]');
  await exportDialog.getByRole('heading', { name: 'Exportar ou importar' }).waitFor();
  const text = await exportDialog.locator('textarea').inputValue();
  ok(
    'texto: uma linha por entrada com coleção, número, acabamento, condição e observação',
    text.startsWith('Coleção\n\n') &&
      /3 Slime Eruption \[[^\]]+ #\d+\] \[Curio Foil, MP\]/.test(text) &&
      text.includes('3 Spirit of Fire [ALC #001] [Foil, LP] // assinada'),
    text,
  );
  check('exportar binder (texto)', await audit(page, 'dialog[open]'));

  // ---------- Exportação: CSV ----------
  await exportDialog.getByRole('tab', { name: 'Planilha (CSV)' }).click();
  ok(
    'CSV: separador padrão do pt-BR é ";"',
    (await exportDialog.getByLabel('Separador de colunas').inputValue()) === ';',
  );
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportDialog.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
  const csv = readFileSync(await download.path(), 'utf8');
  ok(
    'CSV: BOM, cabeçalho fixo, \\r\\n e ids oficiais',
    csv.startsWith(
      '﻿quantity;name;set;set_code;number;rarity;finish;condition;note;card_id;edition_id\r\n',
    ) &&
      csv.includes(';curio-foil;MP;') &&
      csv.endsWith('\r\n'),
    csv.slice(0, 300),
  );
  ok(
    'CSV: nome do arquivo',
    download.suggestedFilename() === 'colecao.csv',
    download.suggestedFilename(),
  );

  // ---------- Importação com prévia ----------
  await exportDialog.getByRole('tab', { name: 'Importar' }).click();
  await exportDialog
    .getByLabel('Cartas a importar')
    .fill('2 Lost in Thought\n1 Spirit of Fyre [ALC #001] [Foil, LP]\n0 Slime Eruption');
  await exportDialog.getByRole('button', { name: 'Ver prévia' }).click();
  const preview = exportDialog.locator('.binder-import__preview');
  await preview.waitFor();
  ok(
    'prévia: linhas com problema listadas, nada escolhido em silêncio',
    (await preview.locator('.binder-import__problem').count()) === 2 &&
      (await preview.textContent()).includes('2 cópias em 1 entrada'),
    await preview.textContent(),
  );
  ok(
    'prévia: aviso de edição padrão para linha sem coleção',
    (await preview.textContent()).includes('edição padrão'),
  );
  check('importar binder (prévia)', await audit(page, 'dialog[open]'));
  const choice = preview.getByLabel('Escolha para a linha 2');
  const alcFoil = await choice
    .locator('option', { hasText: /^Spirit of Fire — ALC #001/ })
    .first()
    .getAttribute('value');
  await choice.selectOption(alcFoil);
  await preview.getByRole('button', { name: 'Importar 3 cópias' }).click();
  await waitFor(page, () => !document.querySelector('dialog.modal[open]'));
  const imported = await entries(page);
  ok(
    'importar soma quantidades (Spirit 3 → 4) e adiciona as novas',
    imported.some((e) => /^4 Spirit of Fire \| .* \| Foil \| Lightly Played/.test(e)) &&
      imported.some((e) => e.startsWith('2 Lost in Thought')),
    imported.join(';'),
  );
  const pricedText = (await page.locator('.binder-value').textContent()) ?? '';
  ok(
    'valor de referência soma as entradas com preço (Lost in Thought, Normal)',
    MONEY.test(pricedText) || pricedText.includes('indisponíveis'),
    pricedText.slice(0, 160),
  );
  await page.getByRole('button', { name: 'Desfazer' }).click();
  ok('a importação é desfazível', (await entries(page)).length === 2);
  await page.getByRole('button', { name: 'Refazer' }).click();

  // ---------- Pelo catálogo ----------
  await page.waitForTimeout(800);
  await page.goto(`${BASE}#/catalog`);
  const catalogDialog = await openCard(page, 'Spirit of Fire');
  const section = catalogDialog.locator('.binder-add-section');
  ok(
    'catálogo: "Adicionar ao Binder" recolhido, com "No Binder: 4"',
    (await section.count()) === 1 &&
      (await catalogDialog.locator('.binder-add-section[open]').count()) === 0 &&
      (await section.locator('summary').textContent()).includes('No Binder: 4'),
    await section.locator('summary').textContent(),
  );
  await section.locator('summary').click();
  await section.getByLabel('Binder', { exact: true }).selectOption({ label: '+ Novo binder…' });
  await section.getByLabel('Nome do novo binder').fill('Trocas');
  await section.getByRole('button', { name: 'Adicionar ao Binder' }).click();
  await catalogDialog.getByText('adicionada(s) a “Trocas”').waitFor();
  check('detalhe da carta com "Adicionar ao Binder"', await audit(page, 'dialog[open]'));
  await catalogDialog.getByRole('link', { name: 'Abrir binder' }).click();
  await page.locator('.binder-entry').first().waitFor();
  ok(
    '"Abrir binder" leva ao binder novo',
    (await entries(page)).length === 1 && (await entries(page))[0].startsWith('1 Spirit of Fire'),
  );

  // ---------- Lista: valor, renomear, duplicar, excluir com desfazer ----------
  await page.goto(`${BASE}#/binders`);
  await page.locator('.deck-card').first().waitFor();
  const card = page.locator('.deck-card', { hasText: 'Coleção' });
  const cardText = await card.textContent();
  ok('cartão com contagens', cardText.includes('9 cópias · 3 cartas diferentes'), cardText);
  ok(
    'cartão com valor (se houver preços)',
    MONEY.test(cardText) || !MONEY.test(pricedText),
    cardText,
  );
  await card.getByRole('button', { name: 'Renomear' }).click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('Coleção 2026');
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Salvar' }).click();
  await page.locator('.deck-card', { hasText: 'Coleção 2026' }).waitFor();
  await page
    .locator('.deck-card', { hasText: 'Coleção 2026' })
    .getByRole('button', { name: 'Duplicar' })
    .click();
  await page.locator('.deck-card', { hasText: 'Coleção 2026 (cópia)' }).waitFor();
  await page
    .locator('.deck-card', { hasText: 'Trocas' })
    .getByRole('button', { name: 'Excluir' })
    .click();
  await page
    .locator('.edit-toast', { hasText: 'excluído' })
    .getByRole('button', { name: 'Desfazer' })
    .click();
  await page.locator('.deck-card', { hasText: 'Trocas' }).waitFor();
  ok('excluir com desfazer: o binder volta', true);
  await page
    .locator('.deck-card', { hasText: 'Trocas' })
    .getByRole('button', { name: 'Excluir' })
    .click();
  await page
    .locator('.edit-toast', { hasText: 'excluído' })
    .getByRole('button', { name: 'Fechar aviso' })
    .click();
  await waitFor(page, () => !document.body.textContent.includes('Trocas'));
  ok(
    'renomear, duplicar e excluir',
    (await page.locator('.deck-card__name').allTextContents()).sort().join('|') ===
      'Coleção 2026|Coleção 2026 (cópia)',
    (await page.locator('.deck-card__name').allTextContents()).join('|'),
  );
  await page.screenshot({ path: `${SHOTS}binder-list.png`, fullPage: true });

  // ---------- Página inicial: até 3 binders no hub ----------
  await page.goto(`${BASE}#/`);
  await page.locator('#hub-binders').waitFor();
  ok(
    'página inicial: seção Binders com os binders',
    (await page
      .locator('.hub__section', { has: page.locator('#hub-binders') })
      .locator('.hub-row')
      .count()) === 2,
  );

  ok('desktop: sem erros de console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- axe nos três temas ----------
for (const theme of ['light', 'dark', 'midnight']) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await ctx.addInitScript((t) => {
    try {
      localStorage.setItem('ga-theme', t);
    } catch {
      // about:blank
    }
  }, theme);
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/binders`);
  await page.getByRole('button', { name: 'Novo binder' }).first().waitFor();
  check(`[${theme}] lista vazia de binders`, await audit(page));
  await page.getByRole('button', { name: 'Novo binder' }).first().click();
  await page.getByRole('button', { name: 'Criar binder' }).click();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  await search(page, 'Slime Eruption');
  await gridItem(page, 'Slime Eruption')
    .getByRole('button', { name: /^Adicionar Slime Eruption em/ })
    .click();
  await page.locator('.binder-entry').first().waitFor();
  await page
    .locator('.binder-entry')
    .first()
    .getByLabel('Acabamento de Slime Eruption')
    .selectOption('curio-foil');
  check(`[${theme}] editor de binder`, await audit(page));
  await page.goto(`${BASE}#/binders`);
  await page.locator('.deck-card').first().waitFor();
  check(`[${theme}] lista de binders`, await audit(page));
  await ctx.close();
}

// ---------- Larguras ----------
for (const width of [360, 390, 768]) {
  const phone = width < 700;
  const ctx = await browser.newContext({
    viewport: { width, height: 800 },
    isMobile: phone,
    hasTouch: phone,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, `${width}px`);
  await page.goto(`${BASE}#/binders`);
  await page.getByRole('button', { name: 'Novo binder' }).first().click();
  await page.getByRole('button', { name: 'Criar binder' }).click();
  await page.locator('.empty-deck').waitFor({ state: 'attached' });
  ok(
    `${width}: sem nome vira "Minha coleção"`,
    (await page.locator('.deck-name-input').inputValue()) === 'Minha coleção',
  );
  const searchTab = page.getByRole('tab', { name: 'Buscar cartas' });
  if (await searchTab.isVisible()) await searchTab.click();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  await search(page, 'Slime Eruption');
  await page.getByRole('button', { name: 'Adicionar Slime Eruption em Minha coleção' }).click();
  const listTab = page.getByRole('tab', { name: 'Binder (1)' });
  if (await listTab.isVisible()) await listTab.click();
  await page.locator('.binder-entry').waitFor();
  const overflow = await horizontalOverflow(page);
  ok(
    `${width}: editor sem rolagem horizontal`,
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  if (phone) {
    ok(
      `${width}: barra do celular sem o link do Binder (fora do escopo)`,
      !(await page.locator('.app-nav__link', { hasText: 'Binders' }).isVisible()),
    );
  }
  await page.screenshot({ path: `${SHOTS}binder-${width}.png`, fullPage: true });
  ok(`${width}: sem erros de console`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- Cabeçalho do desktop com o link novo (760–1099 px) ----------
for (const width of [760, 860, 979, 1024, 1099]) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/binders`);
  await page.locator('.app-header').waitFor();
  const header = await page.evaluate(() => {
    const el = document.querySelector('.app-header');
    const nav = document.querySelector('.app-nav');
    return {
      header: el ? el.scrollWidth <= el.clientWidth + 1 : false,
      nav: nav ? nav.scrollWidth <= nav.clientWidth + 1 : false,
      page: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    };
  });
  ok(
    `${width}: cabeçalho cabe com o link "Binders"`,
    header.header && header.nav && header.page,
    JSON.stringify(header),
  );
  await ctx.close();
}

function check(name, violations) {
  ok(`${name}: sem violações WCAG A/AA`, violations.length === 0, violations.join('\n    '));
}

await browser.close();
process.exit(report.finish());
