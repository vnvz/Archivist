// Tierlists (spec 04): criar uma tierlist de Champions, mover por menu, teclado e arrastar,
// editar tiers, desfazer, persistência, exportar imagem/texto/código, link compartilhado com
// "Salvar uma cópia", celular e axe nos três temas.
// Requer `bun run dev` em execução. Uso: bun run e2e:tierlists
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { BASE, collectErrors, createReport, horizontalOverflow, launchBrowser } from './lib.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

async function audit(page, selector) {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
  return page.evaluate(async (sel) => {
    const target = document.querySelector(sel);
    if (!target) return [`elemento não encontrado: ${sel}`];
    const result = await window.axe.run(target, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`);
  }, selector);
}

/** Rola até o centro (fora do cabeçalho fixo do desktop) e clica. */
async function tap(locator) {
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await locator.click();
}

async function createChampions(page, name, level) {
  await page.goto(`${BASE}#/tierlists`);
  await page.getByRole('button', { name: 'Nova tierlist' }).first().click();
  const dialog = page.locator('dialog.modal[open]');
  await dialog.getByLabel('Nome', { exact: true }).fill(name);
  await dialog
    .locator('.chip-group', { hasText: 'Nível' })
    .getByRole('button', { name: String(level), exact: true })
    .click();
  const count = await dialog.locator('.tierlist-create__count').textContent();
  await dialog.getByRole('button', { name: 'Criar' }).click();
  await page.locator('.tier-board').waitFor({ timeout: 30000 });
  return count;
}

const row = (page, i) => page.locator('.tier-row').nth(i);
const rowCount = (page, i) => row(page, i).locator('.tier-item').count();
const unrankedCount = (page) => page.locator('.tier-unranked .tier-item').count();
const live = (page) => page.locator('.tier-board [aria-live="polite"]').textContent();

// ---------- Desktop ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1000 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');
  await page.goto(`${BASE}#/tierlists`);
  await page.getByText('Nenhuma tierlist ainda').waitFor({ timeout: 30000 });
  ok('lista vazia explica como começar', true);
  ok(
    'item "Tierlists" na navegação',
    (await page.locator('.app-nav a[aria-current="page"]').textContent()).includes('Tierlists'),
  );

  const matches = await createChampions(page, 'Champions nível 3', 3);
  const total = Number(/\d+/.exec(matches)[0]);
  ok(
    'criar: Champions nível 3 em "Sem tier"',
    total > 5 && (await unrankedCount(page)) === total,
    matches,
  );
  ok(
    'tiers padrão S, A, B, C, D',
    (await page.locator('.tier-row__label').allTextContents()).join('') === 'SABCD',
  );

  // Menu "Mover para…".
  await tap(page.locator('.tier-unranked .tier-item__button').first());
  await page
    .locator('.tier-item__menu:not([hidden])')
    .getByRole('button', { name: /Mover para S/ })
    .click();
  ok('menu: carta vai para S', (await rowCount(page, 0)) === 1);
  ok('mudança anunciada', /movida para S, posição 1\.$/.test(await live(page)), await live(page));

  // Teclado: 2 = tier A; foco continua na carta.
  await page.locator('.tier-unranked .tier-item__button').first().focus();
  await page.keyboard.press('2');
  ok('teclado: tecla 2 manda para A', (await rowCount(page, 1)) === 1);
  ok(
    'teclado: o foco acompanha a carta movida',
    await page.evaluate(() => !!document.activeElement?.closest('.tier-row')),
  );
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('0');
  ok('teclado: tecla 0 devolve para Sem tier', (await rowCount(page, 0)) === 0);
  await page.locator('.tier-unranked .tier-item__button').first().focus();
  await page.keyboard.press('1');

  // Arrastar com o mouse: Sem tier → B.
  const source = page.locator('.tier-unranked .tier-item__button').first();
  await source.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const target = row(page, 2).locator('.tier-row__items');
  const from = await source.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y - 20, { steps: 4 });
  const to = await target.boundingBox();
  await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 10 });
  ok('arrastar: indicador no destino', (await target.getAttribute('data-over')) === 'true');
  await page.mouse.up();
  ok('arrastar: carta cai em B', (await rowCount(page, 2)) === 1);

  // Desfazer e refazer.
  await page.keyboard.press('Control+z');
  ok('desfazer volta a carta', (await rowCount(page, 2)) === 0);
  await page.keyboard.press('Control+y');
  ok('refazer', (await rowCount(page, 2)) === 1);

  // Editar tiers.
  await page.getByRole('button', { name: 'Editar tiers' }).click();
  const tiers = page.locator('dialog.modal[open]');
  await tiers.getByRole('button', { name: 'Acrescentar tier' }).click();
  const labels = tiers.getByLabel('Rótulo');
  await labels.last().fill('F');
  await labels.last().press('Enter');
  await tiers.getByLabel('Cor do tier F (#rrggbb)').fill('#202060');
  await tiers.getByLabel('Cor do tier F (#rrggbb)').press('Enter');
  await tiers.getByRole('button', { name: 'Subir o tier F' }).click();
  await tiers.getByRole('button', { name: /^Excluir\s+B$/ }).click();
  await tiers.getByRole('button', { name: 'Concluir' }).click();
  ok(
    'tiers editados: F acrescentado e subido, B excluído',
    (await page.locator('.tier-row__label').allTextContents()).join(',') === 'S,A,C,F,D',
  );
  const fLabel = page.locator('.tier-row__label', { hasText: 'F' });
  ok(
    'cor livre com texto legível (branco no azul escuro)',
    (await fLabel.evaluate((el) => getComputedStyle(el).color)) === 'rgb(255, 255, 255)',
  );
  ok('a carta do tier excluído voltou para Sem tier', (await unrankedCount(page)) === total - 2);

  // Persistência.
  await page.waitForTimeout(1200);
  await page.reload();
  await page.locator('.tier-board').waitFor({ timeout: 30000 });
  ok(
    'salvo: recarregar mantém tiers e posições',
    (await page.locator('.tier-row__label').allTextContents()).join(',') === 'S,A,C,F,D' &&
      (await rowCount(page, 0)) === 1,
  );

  // Exportar: imagem, texto e link.
  await page.getByRole('button', { name: 'Exportar' }).click();
  const exportDialog = page.locator('dialog.modal[open]');
  await exportDialog.getByRole('button', { name: 'Baixar imagem' }).waitFor();
  // O botão só habilita com a imagem pronta; o clique espera por isso.
  const [image] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    exportDialog.getByRole('button', { name: 'Baixar imagem' }).click(),
  ]);
  ok('imagem PNG baixada', /\.png$/.test(image.suggestedFilename()), image.suggestedFilename());
  await exportDialog.getByRole('tab', { name: 'Texto' }).click();
  const text = await exportDialog.locator('.export-text').inputValue();
  ok(
    'texto: uma linha por tier',
    text.startsWith('Champions nível 3') && /\nS: .+\nA: .+\nC:\nF:\nD:$/.test(text),
    text.replace(/\n/g, ' | '),
  );
  await exportDialog.getByRole('tab', { name: 'Link e código' }).click();
  const link = await exportDialog.locator('.export-link').inputValue();
  const code = await exportDialog.locator('.export-code').inputValue();
  ok('código GATL1 e link', code.startsWith('GATL1;') && link.includes('#/tierlists/share/'));
  await exportDialog.getByRole('button', { name: 'Fechar', exact: true }).click();

  for (const theme of ['light', 'dark', 'midnight']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.waitForTimeout(200);
    const violations = await audit(page, '.tierlist-editor');
    ok(`axe (${theme}): editor de tierlist`, violations.length === 0, violations.join(' | '));
  }
  ok('desktop: sem erros no console', errors.length === 0, errors.join(' | '));

  // Link compartilhado em outro navegador: só leitura e "Salvar uma cópia".
  const other = await browser.newContext({ viewport: { width: 1366, height: 1000 } });
  const viewer = await other.newPage();
  const viewerErrors = collectErrors(viewer, 'link');
  await viewer.goto(link);
  await viewer.getByRole('heading', { name: 'Champions nível 3' }).waitFor({ timeout: 30000 });
  ok(
    'link: mesma tierlist, sem edição',
    (await viewer.locator('.tier-row__label').allTextContents()).join(',') === 'S,A,C,F,D' &&
      (await viewer.locator('.tier-item__menu').count()) === 0,
  );
  await viewer.getByRole('button', { name: 'Salvar uma cópia' }).click();
  await viewer.locator('.tierlist-editor').waitFor({ timeout: 30000 });
  ok('salvar uma cópia abre o editor da cópia', /#\/tierlists\/[^/]+$/.test(viewer.url()));
  await viewer.goto(`${BASE}#/tierlists/share/GATL1;quebrado`);
  await viewer.getByText('Link de tierlist inválido').waitFor({ timeout: 30000 });
  ok('link inválido explica o problema', true);
  ok('link: sem erros no console', viewerErrors.length === 0, viewerErrors.join(' | '));
  await other.close();
  await ctx.close();
}

// ---------- Celular ----------
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'celular');
  await createChampions(page, 'Celular', 3);
  await tap(page.locator('.tier-unranked .tier-item__button').first());
  await page
    .locator('.tier-item__menu:not([hidden])')
    .getByRole('button', { name: /Mover para A/ })
    .click();
  ok('celular: mover pelo menu (toque)', (await rowCount(page, 1)) === 1);
  const overflow = await horizontalOverflow(page);
  ok(
    'celular: sem rolagem horizontal',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  await page.locator('.tier-unranked__toggle').click();
  ok(
    'celular: a gaveta "Sem tier" recolhe',
    (await page.locator('.tier-unranked__toggle').getAttribute('aria-expanded')) === 'false',
  );
  ok('celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
