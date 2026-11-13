// Verificação ponta a ponta da importação de decklists no formato do Omnidex.
// Requer `bun run dev` em execução. Uso: bun run e2e:import
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
} from './lib.mjs';

const FIXTURE = fileURLToPath(
  new URL('../packages/core/test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
);
const silvie = readFileSync(FIXTURE, 'utf8');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

const summary = (page) => page.locator('.import-summary').textContent();
const createButton = (page) => page.getByRole('button', { name: 'Criar deck' });
const zoneCount = async (page, zone) =>
  Number(await page.locator(`#zone-${zone} .deck-zone__count`).textContent());

async function openImport(page) {
  await page.goto(`${BASE}#/decks`);
  await page.getByRole('link', { name: 'Importar decklist' }).click();
  await page.getByRole('heading', { name: 'Importar decklist' }).waitFor();
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
}

async function paste(page, text) {
  await page.locator('.import-textarea').fill(text);
  await page.locator('.import-summary, .import-preview .alert').first().waitFor();
}

// ---------- 1. Decklist real ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');
  await openImport(page);
  ok('tela de importação acessível pela lista de decks', true);

  await paste(page, silvie);
  let text = await summary(page);
  ok(
    'prévia: 79 cartas e "Reduce to Ashes" não importada por padrão',
    /79 cartas serão importadas/.test(text) &&
      /1 linha não será importada: 2 Reduce to Ashes/.test(text),
    text.trim().slice(0, 140),
  );
  const zones = await page.locator('.import-zone .deck-zone__title').allTextContents();
  ok(
    'prévia separada por seção',
    zones.join('|') === 'Material Deck12|Main Deck60|Sideboard9',
    zones.join('|'),
  );
  ok('formato sugerido: Standard', await page.getByRole('radio', { name: 'Standard' }).isChecked());

  const choice = page.getByRole('combobox', { name: 'Escolha para "Reduce to Ashes" (linha 40)' });
  const options = await choice.locator('option').allTextContents();
  ok(
    'sugestão para carta não encontrada',
    options.some((o) => o.startsWith('Substituir por: Reduce to Ash —')),
    options.join(' | '),
  );
  await page.screenshot({ path: `${SHOTS}import-preview.png`, fullPage: true });
  await choice.selectOption({ index: 1 });
  text = await summary(page);
  ok(
    'com a sugestão escolhida, todas as 81 cartas entram',
    /81 cartas serão importadas/.test(text) && !/não será importada/.test(text),
    text.trim().slice(0, 80),
  );

  await page.getByLabel('Nome do deck').fill('Silvie importado');
  await createButton(page).click();
  await page.locator('.deck-editor').waitFor();
  ok(
    'deck criado com as zonas preservadas',
    (await zoneCount(page, 'material')) === 12 &&
      (await zoneCount(page, 'main')) === 60 &&
      (await zoneCount(page, 'sideboard')) === 9 &&
      (await page.getByLabel('Nome do deck').inputValue()) === 'Silvie importado',
  );
  ok(
    'decklist real é válida pelo ruleset oficial',
    (await page.locator('.validation__status').textContent()) === '✓Deck válido para Standard',
  );
  await page.locator('.deck-tiles img').first().waitFor();
  const alts = await page
    .locator('#zone-sideboard ~ .deck-tiles img')
    .evaluateAll((els) => els.map((e) => e.alt));
  ok('carta substituída no Sideboard', alts.includes('Reduce to Ash'), alts.join(' | '));
  await page.reload();
  await page.locator('.deck-editor').waitFor();
  ok('deck importado persiste após recarregar', (await zoneCount(page, 'main')) === 60);
  await page.goto(`${BASE}#/decks`);
  const listed = page.locator('.deck-card', { hasText: 'Silvie importado' });
  await listed
    .locator('.deck-status', { hasText: /^válido$/ })
    .waitFor({ timeout: 30000 })
    .catch(() => {});
  ok(
    'lista de decks mostra o resultado da validação',
    (await listed.locator('.deck-status').textContent()) === 'válido',
  );

  // ---------- 2. Linhas inválidas, seção desconhecida, nome ambíguo ----------
  await openImport(page);
  await paste(page, '4 Slime Eruption\n# Main Deck\n4x Slime Eruption\n# Extras\n1 Slime King');
  const issues = await page.locator('.import-issues li').allTextContents();
  ok(
    'erros por linha: sem seção, "4x" e seção desconhecida',
    issues.length === 3 &&
      /Linha 1:.*antes de qualquer seção/.test(issues[0]) &&
      /Linha 3:.*sem o "x"/.test(issues[1]) &&
      /Linha 4:.*Seção desconhecida: "Extras"/.test(issues[2]),
    issues.join(' || '),
  );
  ok('sem cartas válidas não é possível criar', await createButton(page).isDisabled());

  await paste(page, '# Material Deck\n1 Nameless Champion\n1 Spirit of Fire');
  const ambiguous = page.getByRole('combobox', {
    name: 'Escolha para "Nameless Champion" (linha 2)',
  });
  const ambiguousOptions = await ambiguous.locator('option').count();
  text = await summary(page);
  ok(
    'nome ambíguo: 18 opções e nenhuma escolhida em silêncio',
    ambiguousOptions === 19 && /1 linha não será importada/.test(text),
    `${ambiguousOptions - 1} opções`,
  );
  await ambiguous.selectOption({ index: 5 });
  ok('após escolher, a carta entra', /2 cartas serão importadas/.test(await summary(page)));

  // ---------- 3. Pantheon ----------
  await paste(
    page,
    '# Material Deck\n1 Spirit of Fire\n# Pantheon\n1 Lesser Boon of Agni\n# Main Deck\n4 Slime Eruption',
  );
  ok(
    'seção Pantheon sugere o formato Pantheon',
    await page.getByRole('radio', { name: 'Pantheon' }).isChecked(),
  );
  await page.getByRole('radio', { name: 'Standard' }).check();
  ok(
    'Pantheon em Standard: aviso e criação bloqueada',
    (await page.getByText('não existe no formato Standard').isVisible()) &&
      (await createButton(page).isDisabled()),
  );
  await page.getByRole('radio', { name: 'Pantheon' }).check();
  await createButton(page).click();
  await page.locator('.deck-editor').waitFor();
  ok(
    'deck Pantheon importado',
    (await zoneCount(page, 'pantheon')) === 1 && (await zoneCount(page, 'main')) === 4,
  );

  // ---------- 4. Arquivo .txt ----------
  await openImport(page);
  await page.locator('input[type=file]').setInputFiles(FIXTURE);
  await page.locator('.import-summary').waitFor();
  ok(
    'arquivo .txt carregado e nome sugerido pelo arquivo',
    (await page.locator('.import-textarea').inputValue()) === silvie &&
      (await page.getByLabel('Nome do deck').inputValue()) === 'silvie-slime.standard',
  );

  ok('sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

// ---------- 5. Celular ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await openImport(page);
  await paste(page, silvie);
  const o = await horizontalOverflow(page);
  ok(
    'mobile-360: importação sem rolagem horizontal',
    o.scrollWidth <= o.width,
    `${o.scrollWidth}/${o.width} ${o.offenders.join(', ')}`,
  );
  await page.screenshot({ path: `${SHOTS}mobile-360-import.png`, fullPage: true });
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
