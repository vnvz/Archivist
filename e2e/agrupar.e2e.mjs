// Agrupar e ordenar a lista do deck (spec 05): editor (Imagens e Lista, Editar e
// Visualizar), arrastar entre zonas com agrupamento, deck compartilhado, celular
// sem rolagem horizontal e axe nos três temas.
// Requer `bun run dev` em execução. Uso: bun run e2e:agrupar
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  collectErrors,
  createReport,
  editorAction,
  horizontalOverflow,
  launchBrowser,
  zoneCount,
} from './lib.mjs';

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

const zone = (page, id) => page.locator(`section.deck-zone[aria-labelledby="zone-${id}"]`);

/** Abre o painel "Organizar" (se fechado), escolhe e fecha com Esc. */
async function organize(page, choices) {
  const toggle = page.locator('.list-organization__toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  if (choices.group)
    await page.getByLabel('Agrupar por', { exact: true }).selectOption(choices.group);
  if (choices.sort)
    await page.getByLabel('Ordenar por', { exact: true }).selectOption(choices.sort);
  await page.keyboard.press('Escape');
}

/** Grupos de uma zona: título, contagem e cópias somadas das entradas. */
const groupsOf = (page, id) =>
  zone(page, id)
    .locator('.deck-group')
    .evaluateAll((groups) =>
      groups.map((g) => ({
        key: g.dataset.group,
        title: g.querySelector('.deck-group__title span')?.textContent ?? '',
        count: Number(g.querySelector('.deck-group__count')?.textContent),
        // Em Imagens, o número no canto; em Lista, o da linha (o +/− do cartão não conta).
        copies: [...g.querySelectorAll('.deck-tile__qty, .deck-entry .deck-entry__qty')]
          .map((q) => Number(q.textContent))
          .reduce((a, b) => a + b, 0),
        names: [...g.querySelectorAll('img[alt], .deck-entry__name')].map(
          (e) => e.getAttribute('alt') ?? e.textContent,
        ),
      })),
    );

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

async function dragTo(page, source, target) {
  await source.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const from = await source.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 3);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 3 + 10, { steps: 4 });
  const to = await target.boundingBox();
  const x = to.x + to.width / 2;
  const y = to.y + Math.min(to.height / 2, 40);
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.move(x + 2, y + 2);
  await page.mouse.up();
}

// ---------- Desktop: editor ----------
const ctx = await browser.newContext({ viewport: { width: 1366, height: 2000 } });
const page = await ctx.newPage();
const errors = collectErrors(page, 'desktop');

await page.goto(`${BASE}#/import`);
await page.locator('.import-textarea').waitFor({ timeout: 30000 });
await page.locator('.import-textarea').fill(SILVIE);
await page.locator('.import-summary').waitFor();
await page.getByLabel('Nome do deck').fill('Agrupar');
await page.getByRole('button', { name: 'Criar deck' }).click();
await page.locator('.deck-editor').waitFor();
await zone(page, 'main').locator('.deck-tile').first().waitFor();
await page.waitForLoadState('networkidle');

const groupBy = page.getByLabel('Agrupar por', { exact: true });
const sortBy = page.getByLabel('Ordenar por', { exact: true });
ok(
  'padrão: sem agrupamento e ordem padrão',
  (await groupBy.inputValue()) === 'none' &&
    (await sortBy.inputValue()) === 'default' &&
    (await page.locator('.deck-group').count()) === 0,
);

await organize(page, { group: 'element' });
ok(
  'botão Organizar mostra o critério ativo',
  (await page.locator('.list-organization__active').textContent()) === 'Elemento',
);
{
  const groups = await groupsOf(page, 'main');
  const total = await zoneCount(page, 'main');
  ok(
    'Elemento: grupos com título e contagem que somam a zona',
    groups.length > 0 &&
      groups.every((g) => g.title !== '' && g.count === g.copies) &&
      groups.reduce((s, g) => s + g.count, 0) === total,
    JSON.stringify(groups.map((g) => [g.title, g.count])),
  );
  ok(
    'títulos dos grupos como h4 dentro da seção da zona',
    (await zone(page, 'main').locator('h4.deck-group__title').count()) === groups.length,
  );
}

await organize(page, { group: 'cost', sort: 'quantity' });
{
  const groups = await groupsOf(page, 'main');
  const quantities = await zone(page, 'main')
    .locator('.deck-group')
    .first()
    .locator('.deck-tile__qty')
    .evaluateAll((q) => q.map((e) => Number(e.textContent)));
  ok(
    'Custo: grupos de reserva em ordem crescente',
    groups.every((g) => g.key.startsWith('cost:') || g.key.startsWith('none')) &&
      JSON.stringify(groups.map((g) => g.key)) ===
        JSON.stringify(
          [...groups.map((g) => g.key)].sort(
            (a, b) => Number(a.split(':')[2]) - Number(b.split(':')[2]),
          ),
        ),
    groups.map((g) => g.key).join(' '),
  );
  ok(
    'Ordenar por quantidade: mais cópias primeiro',
    JSON.stringify(quantities) === JSON.stringify([...quantities].sort((a, b) => b - a)),
    quantities.join(','),
  );
}

// Lista: os mesmos grupos, como subtítulos entre as linhas.
await page.getByRole('radio', { name: 'Lista' }).click();
{
  const groups = await groupsOf(page, 'main');
  ok(
    'Lista: mesmos grupos e contagens',
    groups.length > 0 && groups.every((g) => g.count === g.copies),
    JSON.stringify(groups.map((g) => [g.key, g.count, g.copies])),
  );
}
await page.getByRole('radio', { name: 'Imagens' }).click();

// Arrastar entre zonas com agrupamento: soltar sobre a zona (ou um grupo dela) move.
{
  // Alto o bastante para a origem e o alvo caberem na tela durante o arraste.
  await page.setViewportSize({ width: 1366, height: 5000 });
  const before = await zoneCount(page, 'main');
  const sideBefore = await zoneCount(page, 'sideboard');
  const source = zone(page, 'main').locator('.deck-tile').first();
  await dragTo(page, source, zone(page, 'sideboard').locator('.deck-group').first());
  const moved = before - (await zoneCount(page, 'main'));
  ok(
    'arrastar Main → grupo do Sideboard move as cópias',
    moved > 0 && (await zoneCount(page, 'sideboard')) === sideBefore + moved,
    `${moved}`,
  );
  await page.keyboard.press('Control+z');
  await page.setViewportSize({ width: 1366, height: 2000 });
}

// Preferência lembrada entre visitas.
await page.reload();
await zone(page, 'main').locator('.deck-group').first().waitFor({ timeout: 30000 });
ok(
  'preferência lembrada após recarregar',
  (await page.getByLabel('Agrupar por', { exact: true }).inputValue()) === 'cost' &&
    (await page.getByLabel('Ordenar por', { exact: true }).inputValue()) === 'quantity',
);

// Visualizar: grupos continuam.
await page.getByRole('radio', { name: 'Visualizar' }).click();
ok('Visualizar: grupos exibidos', (await zone(page, 'main').locator('.deck-group').count()) > 0);

await organize(page, { group: 'type' });
for (const theme of ['light', 'dark', 'midnight']) {
  await page.evaluate((t) => localStorage.setItem('ga-theme', t), theme);
  await page.reload();
  await zone(page, 'main').locator('.deck-group').first().waitFor({ timeout: 30000 });
  const violations = await audit(page, '.editor-deck');
  ok(
    `axe (${theme}): deck agrupado sem violações`,
    violations.length === 0,
    violations.join(' | '),
  );
}
await page.getByRole('radio', { name: 'Editar' }).click();

// ---------- Deck compartilhado ----------
await editorAction(page, 'Exportar');
const dialog = page.locator('dialog.modal[open]');
await dialog.getByRole('tab', { name: 'Link e código' }).click();
const link = await dialog.locator('.export-link').inputValue();
await dialog.getByRole('button', { name: 'Fechar' }).click();
{
  const viewer = await ctx.newPage();
  const viewerErrors = collectErrors(viewer, 'compartilhado');
  await viewer.goto(link);
  await zone(viewer, 'main').locator('.deck-group').first().waitFor({ timeout: 30000 });
  ok(
    'deck compartilhado: mesma preferência e seletores',
    (await viewer.getByLabel('Agrupar por', { exact: true }).inputValue()) === 'type' &&
      (await zone(viewer, 'main').locator('.deck-group').count()) > 0,
  );
  await organize(viewer, { group: 'none' });
  ok(
    'deck compartilhado: sem agrupamento volta à lista simples',
    (await viewer.locator('.deck-group').count()) === 0,
  );
  ok('compartilhado: sem erros no console', viewerErrors.length === 0, viewerErrors.join(' | '));
  await viewer.close();
}

// ---------- Celular ----------
{
  const phone = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  const mobile = await phone.newPage();
  const mobileErrors = collectErrors(mobile, 'celular');
  await mobile.goto(link);
  await zone(mobile, 'main').locator('.deck-tile').first().waitFor({ timeout: 30000 });
  const toggle = mobile.locator('.list-organization__toggle');
  ok(
    'celular: seletores atrás do botão "Organizar"',
    (await toggle.isVisible()) &&
      !(await mobile.getByLabel('Agrupar por', { exact: true }).isVisible()),
  );
  await toggle.click();
  await mobile.getByLabel('Agrupar por', { exact: true }).selectOption('element');
  await mobile.getByLabel('Ordenar por', { exact: true }).selectOption('name');
  await zone(mobile, 'main').locator('.deck-group').first().waitFor();
  const overflow = await horizontalOverflow(mobile);
  ok(
    'celular: sem rolagem horizontal com grupos e painel aberto',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  await mobile.keyboard.press('Escape');
  ok('celular: Esc fecha o painel', (await toggle.getAttribute('aria-expanded')) === 'false');
  ok('celular: sem erros no console', mobileErrors.length === 0, mobileErrors.join(' | '));
  await phone.close();
}

ok('sem erros no console', errors.length === 0, errors.join(' | '));

await browser.close();
process.exit(report.finish());
