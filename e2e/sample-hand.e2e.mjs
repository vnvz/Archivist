// Mão de exemplo e chances de compra (spec 01): deck da fixture Silvie (Spirit of Fire, 7
// cartas), nova mão, comprar por turno, tabela de chances, cartas relevantes, celular sem
// rolagem horizontal e axe nos três temas.
// Requer `bun run dev` em execução. Uso: bun run e2e:sample-hand
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { BASE, collectErrors, createReport, horizontalOverflow, launchBrowser } from './lib.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const SILVIE = readFileSync(
  fileURLToPath(
    new URL('../packages/core/test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
  ),
  'utf8',
).replace('Reduce to Ashes', 'Reduce to Ash');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

async function audit(page, selector) {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
  return page.evaluate(async (sel) => {
    const target = document.querySelector(sel);
    // Sem o elemento, o axe auditaria a página inteira e o teste passaria por engano.
    if (!target) return [`elemento não encontrado: ${sel}`];
    const result = await window.axe.run(target, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`);
  }, selector);
}

async function openDeck(page, name) {
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(SILVIE);
  await page.locator('.import-summary').waitFor();
  await page.getByLabel('Nome do deck').fill(name);
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
}

const handCount = (page) => page.locator('.sample-hand__block .sample-hand__cards li').count();
const turnText = (page) => page.locator('.sample-hand__turn').textContent();

/**
 * Abre o menu de cada carta indicada e confere que ele abriu, inteiro na tela e junto da
 * carta (alinhado a ela ou encostado na borda). Devolve as falhas.
 */
async function menuPlacementProblems(page, buttons) {
  const vp = page.viewportSize();
  const problems = [];
  for (const [label, button] of buttons) {
    await button.click();
    const menu = page.locator('.play-card-menu:not([hidden])');
    if ((await menu.count()) !== 1) {
      problems.push(`${label}: menu não abriu`);
      continue;
    }
    const box = await menu.boundingBox();
    const card = await button.boundingBox();
    const inside =
      box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height;
    const near =
      Math.abs(box.x - card.x) < 4 ||
      Math.abs(box.x + box.width - (card.x + card.width)) < 4 ||
      box.x <= 8 ||
      box.x + box.width >= vp.width - 8;
    if (!inside || !near) problems.push(`${label}: ${JSON.stringify({ box, card })}`);
    await page.keyboard.press('Escape');
  }
  return problems;
}

// ---------- Desktop ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');
  await openDeck(page, 'Mão de exemplo');

  const item = page.locator('.deck-summary__item--hand');
  await item.click();
  await page.locator('.sample-hand').waitFor();
  ok('painel abre pela faixa de resumo', (await item.getAttribute('aria-expanded')) === 'true');
  ok(
    'Spirit inicial pré-selecionado',
    (await page.getByLabel('Spirit inicial').locator('option:checked').textContent()) ===
      'Spirit of Fire',
  );
  ok('mão inicial com 7 cartas (Spirit of Fire)', (await handCount(page)) === 7);
  ok('começa no turno 1', (await turnText(page)) === 'Turno 1');
  ok(
    'avisos: sem mulligan e efeitos não simulados',
    /não têm mulligan/.test(await page.locator('.sample-hand__notes').innerText()),
  );

  // Quem começa pula a compra do turno 1: o turno 2 traz a 8ª carta.
  await page.getByRole('button', { name: 'Comprar (próximo turno)' }).click();
  ok(
    'comprar avança o turno e traz uma carta',
    (await turnText(page)) === 'Turno 2' && (await handCount(page)) === 8,
  );
  const live = await page.locator('.sample-hand [aria-live="polite"]').textContent();
  ok('compra anunciada para leitores de tela', /^Turno 2: comprou .+\.$/.test(live), live);

  await page.getByRole('button', { name: 'Nova mão' }).click();
  ok(
    'nova mão volta ao turno 1 com 7 cartas',
    (await turnText(page)) === 'Turno 1' && (await handCount(page)) === 7,
  );
  ok(
    'nova mão anunciada',
    /^Nova mão: /.test(await page.locator('.sample-hand [aria-live="polite"]').textContent()),
  );

  // Vou segundo: compra já no turno 1.
  await page.getByRole('radio', { name: 'Vou segundo' }).click();
  ok('indo segundo, o turno 1 já tem 8 cartas', (await handCount(page)) === 8);
  await page.getByRole('radio', { name: 'Vou primeiro' }).click();

  // Tabela de chances: cabeçalhos reais e valores exatos.
  const table = page.locator('.draw-odds__table').first();
  const headers = await table.locator('thead th').allTextContents();
  ok(
    'colunas: mão inicial e turnos 2 a 4 (turno 1 igual à mão inicial some)',
    headers.some((h) => h.startsWith('Mão inicial')) &&
      headers.some((h) => h.startsWith('Turno 4')) &&
      !headers.some((h) => h.startsWith('Turno 1')),
    headers.join(' | '),
  );
  const slime = table.locator('tbody tr', { hasText: 'Slime Eruption' });
  const cells = await slime.locator('td.draw-odds__num').allTextContents();
  ok(
    '4 cópias em 60: 39,9% na mão inicial, 52,8% até o turno 4',
    cells[0] === '4' && cells[1] === '39,9%' && cells.at(-1) === '52,8%',
    cells.join(' '),
  );
  await page.getByLabel('Até o turno').selectOption('6');
  ok(
    'horizonte maior acrescenta colunas',
    (await table.locator('thead th', { hasText: 'Turno 6' }).count()) === 1,
  );

  // Cartas relevantes.
  ok('grupo começa vazio', await page.getByText('Nenhuma carta relevante marcada.').isVisible());
  await page.getByRole('checkbox', { name: 'Marcar Slime Eruption como relevante' }).check();
  await page.getByRole('checkbox', { name: 'Marcar Storm Slime como relevante' }).check();
  const group = page.locator('.draw-odds__group .draw-odds__table');
  const groupRow = await group.locator('tbody tr').first().locator('td').allTextContents();
  ok(
    'grupo de 8 cópias: P(≥1) na mão inicial = 65,4%',
    groupRow[0] === '65,4%',
    groupRow.join(' '),
  );
  await page.getByLabel('Acrescentar por tipo').selectOption({ label: 'Action' });
  ok(
    'atalho por tipo acrescenta cartas ao grupo',
    (await page.locator('.draw-odds__table tbody tr[data-relevant]').count()) > 2,
  );
  await page.getByRole('button', { name: 'Limpar' }).click();
  ok(
    'limpar esvazia o grupo',
    await page.getByText('Nenhuma carta relevante marcada.').isVisible(),
  );

  for (const theme of ['light', 'dark', 'midnight']) {
    await page.evaluate((t) => localStorage.setItem('ga-theme', t), theme);
    await page.reload();
    await page.locator('.deck-summary__item--hand').click();
    await page.locator('.draw-odds').waitFor();
    await page.waitForTimeout(300);
    const violations = await audit(page, '.deck-summary');
    ok(`axe (${theme}): mão de exemplo`, violations.length === 0, violations.join(' | '));
  }
  ok('desktop: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- Mesa de teste ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1000 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'mesa');
  await openDeck(page, 'Mesa');
  await page.locator('.deck-summary__item--hand').click();
  await page.getByRole('button', { name: 'Abrir mesa' }).click();
  const table = page.locator('dialog.play-table[open]');
  await table.locator('.play-mat').waitFor();
  const count = (zone) => table.locator(`.play-${zone} .play-zone__count`).textContent();
  const slots = (zone) => table.locator(`.play-zone--${zone} .play-card-slot`);
  ok(
    'mesa: Spirit no field, 7 na mão, 53 no deck, 11 no Material Deck',
    (await count('zone--field')) === '1' &&
      (await slots('hand').count()) === 7 &&
      (await count('pile--deck')) === '53' &&
      (await count('pile--material')) === '11',
  );
  ok(
    'mesa: o field tem o Spirit of Fire',
    (await slots('field').first().locator('img').getAttribute('alt')) === 'Spirit of Fire',
  );

  // Menu da carta (toque/teclado): mão → cemitério.
  await slots('hand').first().locator('.play-card--button').click();
  const menu = table.locator('.play-card-menu:not([hidden])');
  await page.keyboard.press('Escape');
  ok(
    'Esc fecha só o menu da carta, não a mesa',
    (await menu.count()) === 0 && (await table.count()) === 1,
  );
  await slots('hand').first().locator('.play-card--button').click();
  await menu.getByRole('button', { name: 'Para Cemitério' }).click();
  ok(
    'menu: mão → cemitério',
    (await count('pile--graveyard')) === '1' && (await slots('hand').count()) === 6,
  );

  // Arrastar (mouse): mão → banimento.
  const source = slots('hand').first();
  const target = table.locator('.play-pile--banishment');
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  ok(
    'arrastar: mão → banimento',
    (await count('pile--banishment')) === '1' && (await slots('hand').count()) === 5,
  );

  // Repousar no field.
  await slots('field').first().locator('.play-card--button').click();
  await menu.getByRole('button', { name: 'Repousar (rest)' }).click();
  ok(
    'repousar: carta girada e anunciada no nome',
    (await slots('field').first().getAttribute('data-rested')) === 'true' &&
      /em repouso/.test(
        await slots('field').first().locator('.play-card--button').getAttribute('aria-label'),
      ),
  );

  await table.getByRole('button', { name: 'Próximo turno', exact: true }).click();
  ok(
    'próximo turno: compra 1',
    (await table.locator('.play-table__turn').textContent()) === 'Turno 2' &&
      (await slots('hand').count()) === 6 &&
      (await count('pile--deck')) === '52',
  );
  ok(
    'compra anunciada',
    /^Comprou .+\.$/.test(await table.locator('[aria-live="polite"]').textContent()),
  );

  // Ver uma pilha: lista com as cartas e o mesmo menu.
  await table.getByRole('button', { name: /^Ver Cemitério/ }).click();
  const list = page.locator('dialog.play-zone-list[open]');
  ok('ver pilha: lista do cemitério', (await list.locator('.play-card-slot').count()) === 1);
  await list.getByRole('button', { name: 'Fechar', exact: true }).click();
  const tableOpen = async () => (await page.locator('dialog.play-table[open]').count()) === 1;
  ok('fechar a lista pelo botão mantém a mesa', await tableOpen());

  // Diálogos dentro da mesa: fechar qualquer um deles não pode fechar a mesa.
  await table.getByRole('button', { name: /^Ver Material Deck/ }).click();
  await list.waitFor();
  await page.mouse.click(5, 5); // fora da lista (fundo escurecido)
  ok(
    'clicar fora da lista do Material Deck fecha só a lista',
    (await list.count()) === 0 && (await tableOpen()),
  );
  await table.getByRole('button', { name: /^Ver Material Deck/ }).click();
  await list.waitFor();
  await page.keyboard.press('Escape');
  ok('Esc na lista fecha só a lista', (await list.count()) === 0 && (await tableOpen()));

  // Materializar: Material Deck → field pela lista; a lista continua aberta e atualiza.
  await table.getByRole('button', { name: /^Ver Material Deck/ }).click();
  await list.locator('.play-card--button').first().click();
  await list
    .locator('.play-card-menu:not([hidden])')
    .getByRole('button', { name: 'Para Field' })
    .click();
  ok(
    'lista: mover Material Deck → field mantém a lista aberta e atualizada',
    (await list.count()) === 1 &&
      (await list.locator('.play-card-slot').count()) === 10 &&
      (await count('zone--field')) === '2',
  );

  // Menu da última carta da lista: inteiro na tela (antes ficava cortado pela caixa da lista).
  await list.locator('.play-card--button').last().click();
  const listMenu = await list.locator('.play-card-menu:not([hidden])').boundingBox();
  const viewport = page.viewportSize();
  ok(
    'menu da última carta da lista inteiro na tela',
    listMenu.x >= 0 &&
      listMenu.y >= 0 &&
      listMenu.x + listMenu.width <= viewport.width &&
      listMenu.y + listMenu.height <= viewport.height,
    JSON.stringify(listMenu),
  );
  await page.keyboard.press('Escape');
  ok('Esc no menu dentro da lista fecha só o menu', (await list.count()) === 1);

  // Detalhes da carta a partir da lista e da mesa.
  const details = page.locator('dialog.card-dialog[open]');
  await list.locator('.play-card--button').first().click();
  await list
    .locator('.play-card-menu:not([hidden])')
    .getByRole('button', { name: 'Detalhes da carta' })
    .click();
  await details.waitFor();
  await page.keyboard.press('Escape');
  ok(
    'Esc no detalhe aberto da lista fecha só o detalhe',
    (await details.count()) === 0 && (await list.count()) === 1 && (await tableOpen()),
  );
  await list.getByRole('button', { name: 'Fechar', exact: true }).click();
  await slots('hand').first().locator('.play-card--button').click();
  await menu.getByRole('button', { name: 'Detalhes da carta' }).click();
  await details.waitFor();
  await page.mouse.click(5, 5);
  ok(
    'clicar fora do detalhe da carta fecha só o detalhe',
    (await details.count()) === 0 && (await tableOpen()),
  );
  await slots('hand').first().locator('.play-card--button').click();
  await menu.getByRole('button', { name: 'Detalhes da carta' }).click();
  await details.waitFor();
  await page.keyboard.press('Escape');
  ok(
    'Esc no detalhe da carta fecha só o detalhe',
    (await details.count()) === 0 && (await tableOpen()),
  );

  for (const theme of ['light', 'dark', 'midnight']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.waitForTimeout(200);
    const violations = await audit(page, 'dialog.play-table');
    ok(`axe (${theme}): mesa`, violations.length === 0, violations.join(' | '));
  }

  await page.keyboard.press('Escape');
  ok('Esc fecha a mesa', (await page.locator('dialog.play-table[open]').count()) === 0);
  ok('mesa: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- Spirit que compra para a memória; deck sem Spirit nível 0 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'memória');
  const importText = async (text, name) => {
    await page.goto(`${BASE}#/import`);
    await page.locator('.import-textarea').waitFor({ timeout: 30000 });
    await page.locator('.import-textarea').fill(text);
    await page.locator('.import-summary').waitFor();
    await page.getByLabel('Nome do deck').fill(name);
    await page.getByRole('button', { name: 'Criar deck' }).click();
    await page.locator('.deck-editor').waitFor();
    await page.locator('.deck-summary__item--hand').click();
    await page.locator('.sample-hand').waitFor();
  };
  const MAIN = '# Main Deck\n4 Slime Eruption\n4 Storm Slime\n4 Baby Red Slime\n';

  await importText(`# Material Deck\n1 Spirit of Fortuitous Fire\n\n${MAIN}`, 'Memória');
  const blocks = page.locator('.sample-hand__block');
  ok(
    'Fortuitous: 7 cartas no bloco Memória, mão vazia no turno 1',
    (await blocks.nth(0).locator('h4').textContent()).startsWith('Memória') &&
      (await blocks.nth(0).locator('li').count()) === 7 &&
      (await blocks.nth(1).locator('li').count()) === 0,
  );
  ok(
    'Fortuitous: aviso de Glimpse 7 não simulado',
    /Glimpse 7/.test(await page.locator('.sample-hand__notes').innerText()),
  );

  await importText(MAIN, 'Sem Spirit');
  ok(
    'sem Spirit nível 0: aviso e campo do número, sem valor padrão',
    (await page.getByText(/Nenhum Spirit de nível 0/).isVisible()) &&
      (await page.getByLabel('Quantas cartas na mão inicial?').inputValue()) === '' &&
      (await page.locator('.sample-hand__block').count()) === 0,
  );
  await page.getByLabel('Quantas cartas na mão inicial?').fill('6');
  ok('número informado: mão com 6 cartas', (await handCount(page)) === 6);
  ok('sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- Celular ----------
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'celular');
  await openDeck(page, 'Mão celular');
  await page.getByRole('tab', { name: /^Deck/ }).click();
  await page.locator('.deck-summary__item--hand').click();
  await page.locator('.draw-odds').waitFor();
  ok('celular: mão inicial com 7 cartas', (await handCount(page)) === 7);
  const overflow = await horizontalOverflow(page);
  ok(
    'celular: sem rolagem horizontal da página (a tabela rola dentro do bloco)',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  await page.getByRole('button', { name: 'Abrir mesa' }).click();
  const table = page.locator('dialog.play-table[open]');
  await table.locator('.play-mat').waitFor();
  await table.locator('.play-zone--hand .play-card--button').first().click();
  await table
    .locator('.play-card-menu:not([hidden])')
    .getByRole('button', { name: 'Para Field' })
    .click();
  for (let i = 0; i < 8; i++)
    await table.locator('.play-table__actions button', { hasText: 'Comprar 1' }).click();
  const handButtons = table.locator('.play-zone--hand .play-card--button');
  const problems = await menuPlacementProblems(page, [
    ['primeira da mão', handButtons.first()],
    ['última da mão (abaixo da dobra)', handButtons.last()],
    ['field', table.locator('.play-zone--field .play-card--button').first()],
  ]);
  ok(
    'celular: menus abrem inteiros na tela e junto da carta',
    problems.length === 0,
    problems.join(' | '),
  );
  ok(
    'celular: mesa, mover pelo menu (toque)',
    (await table.locator('.play-zone--field .play-card-slot').count()) === 2,
  );
  const fits = await table
    .locator('.play-table__body')
    .evaluate((b) => b.scrollWidth <= b.clientWidth);
  ok('celular: mesa sem rolagem horizontal', fits);
  ok('celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
