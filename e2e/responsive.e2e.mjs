// Responsividade (Fase 8): sem rolagem horizontal nas telas e diálogos principais em
// celular, tablet (retrato e paisagem) e desktop. Requer o app em execução.
// Uso: bun run e2e:responsive
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BASE, SHOTS, createReport, horizontalOverflow, launchBrowser } from './lib.mjs';

const SILVIE = readFileSync(
  fileURLToPath(
    new URL('../packages/core/test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
  ),
  'utf8',
).replace('Reduce to Ashes', 'Reduce to Ash');

const VIEWPORTS = [
  { name: 'celular 360', width: 360, height: 740, mobile: true },
  { name: 'tablet 768', width: 768, height: 1024, mobile: true },
  { name: 'tablet 1024', width: 1024, height: 768, mobile: true },
  { name: 'desktop 1366', width: 1366, height: 900, mobile: false },
];

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
  });
  const page = await ctx.newPage();
  const fits = async (screen) => {
    const o = await horizontalOverflow(page);
    const dialog = page.locator('dialog[open]');
    const dialogFits = (await dialog.count())
      ? await dialog.first().evaluate((d) => d.scrollWidth <= d.clientWidth + 1)
      : true;
    ok(
      `${vp.name}: ${screen} sem rolagem horizontal`,
      o.scrollWidth <= o.width && dialogFits,
      `${o.scrollWidth}/${o.width} ${o.offenders.join(', ')}${dialogFits ? '' : ' (diálogo)'}`,
    );
  };

  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(SILVIE);
  await page.locator('.import-summary').waitFor();
  await fits('importação');
  await page.getByLabel('Nome do deck').fill('Deck responsivo');
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  const deckTab = page.getByRole('tab', { name: /^Deck/ });
  if (await deckTab.isVisible()) await deckTab.click();
  await page.locator('details.deck-stats summary').click();
  await fits('editor (deck e estatísticas)');
  await page.screenshot({ path: `${SHOTS}responsive-${vp.width}-editor.png`, fullPage: true });
  await page.getByRole('button', { name: 'Versões' }).click();
  await page
    .locator('dialog.modal[open]')
    .getByRole('button', { name: 'Salvar versão atual' })
    .click();
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Comparar' }).click();
  await fits('diálogo de versões');
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.locator('dialog.modal[open] .export-image__options').waitFor();
  await fits('diálogo Exportar');
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Fechar' }).click();

  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-card').first().waitFor();
  await page.getByRole('button', { name: 'Organizar' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Pasta').fill('Uma pasta de torneios');
  await page.locator('dialog.modal[open]').getByLabel('Tags').fill('Slime, Aggro, Testando');
  await fits('diálogo Organizar');
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Salvar' }).click();
  await page.locator('.deck-filters').waitFor();
  await fits('lista de decks');

  await page.goto(`${BASE}#/catalog`);
  await page.locator('.card-grid > li').first().waitFor({ timeout: 30000 });
  await fits('catálogo');
  // Em telas estreitas os filtros ficam atrás de um botão; nas largas, sempre visíveis.
  const filters = page.getByRole('button', { name: /^Filtros/ }).first();
  if (await filters.isVisible()) {
    await filters.click();
    await fits('catálogo (filtros)');
  }
  await page.screenshot({ path: `${SHOTS}responsive-${vp.width}-catalog.png` });
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
