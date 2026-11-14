// Verificação ponta a ponta da organização (pastas e tags) e das versões salvas (Fase 7).
// Requer `bun run dev` em execução. Uso: bun run e2e:organize
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
} from './lib.mjs';

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

const DECK_A =
  '# Material Deck\n1 Spirit of Fire\n\n# Main Deck\n4 Slime Eruption\n3 Baby Gray Slime\n';
const DECK_B = '# Main Deck\n2 Slime Eruption\n';

async function importDeck(page, text, name) {
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(text);
  await page.locator('.import-summary').waitFor();
  await page.getByLabel('Nome do deck').fill(name);
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
}

const zoneCount = async (page, zone) =>
  Number(await page.locator(`#zone-${zone} .deck-zone__count`).textContent());

async function organize(page, deckName, folder, tags) {
  await page
    .locator('.deck-card', { hasText: deckName })
    .getByRole('button', { name: 'Organizar' })
    .click();
  const dialog = page.locator('dialog.modal[open]');
  await dialog.getByLabel('Pasta').fill(folder);
  await dialog.getByLabel('Tags').fill(tags);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await dialog.waitFor({ state: 'detached' }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
}

const visibleDecks = (page) => page.locator('.deck-card__name').allTextContents();

{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');
  await importDeck(page, DECK_A, 'Slimes A');
  const deckAUrl = page.url();
  await importDeck(page, DECK_B, 'Teste B');
  await importDeck(page, DECK_B, 'Solto C');

  // ---------- Pastas e tags ----------
  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-card').first().waitFor();
  ok('sem pastas/tags, sem filtros na lista', (await page.locator('.deck-filters').count()) === 0);
  await organize(page, 'Slimes A', '  Torneios ', 'Slime, Aggro, slime');
  await organize(page, 'Teste B', 'Torneios', 'Testando');
  const cardA = page.locator('.deck-card', { hasText: 'Slimes A' });
  ok(
    'cartão mostra pasta e tags normalizadas',
    (await cardA.locator('.deck-folder').textContent()).includes('Torneios') &&
      (await cardA.locator('.tag').allTextContents()).join('|') === 'Slime|Aggro',
    (await cardA.locator('.tag').allTextContents()).join('|'),
  );
  const folderOptions = await page.getByLabel('Pasta').locator('option').allTextContents();
  ok(
    'filtro de pasta lista pastas com contagem',
    folderOptions.join('|') === 'Todas as pastas|Torneios (2)|Sem pasta',
    folderOptions.join('|'),
  );
  await page.getByLabel('Pasta').selectOption('Torneios');
  ok(
    'filtrar por pasta',
    (await visibleDecks(page)).sort().join('|') === 'Slimes A|Teste B' &&
      (await page.getByText('Mostrando 2 de 3 decks.').isVisible()),
  );
  await page.getByRole('button', { name: 'Slime (1)' }).click();
  ok('pasta + tag combinadas', (await visibleDecks(page)).join('|') === 'Slimes A');
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  ok('limpar filtros mostra todos', (await page.locator('.deck-card').count()) === 3);
  await page.getByLabel('Pasta').selectOption({ label: 'Sem pasta' });
  ok('filtro "Sem pasta"', (await visibleDecks(page)).join('|') === 'Solto C');
  await page.getByRole('button', { name: 'Limpar filtros' }).click();

  // Pasta existente sugerida; tags usadas como atalho.
  await page
    .locator('.deck-card', { hasText: 'Solto C' })
    .getByRole('button', { name: 'Organizar' })
    .click();
  const dialog = page.locator('dialog.modal[open]');
  ok(
    'organizar sugere tags já usadas',
    (await dialog.locator('.tag-suggestions .chip').allTextContents()).join('|') ===
      '+ Aggro|+ Slime|+ Testando',
  );
  await dialog.getByRole('button', { name: '+ Testando' }).click();
  ok('atalho preenche a tag', (await dialog.getByLabel('Tags').inputValue()) === 'Testando');
  await dialog.getByRole('button', { name: 'Cancelar' }).click();

  await page.reload();
  await page.locator('.deck-card').first().waitFor();
  ok(
    'pasta e tags persistem após recarregar',
    (await page.locator('.deck-card', { hasText: 'Teste B' }).locator('.tag').textContent()) ===
      'Testando',
  );
  await page.screenshot({ path: `${SHOTS}deck-list-organize.png` });

  // ---------- Versões ----------
  await page.goto(deckAUrl);
  await page.locator('.deck-editor').waitFor();
  await page.getByRole('button', { name: 'Versões' }).click();
  const versions = page.locator('dialog.modal[open]');
  ok('sem versões salvas', await versions.getByText('Nenhuma versão salva ainda.').isVisible());
  await versions.getByLabel('Nome da versão (opcional)').fill('antes do torneio');
  await versions.getByRole('button', { name: 'Salvar versão atual' }).click();
  await versions.locator('.version-item').first().waitFor();
  ok(
    'versão salva com nome e total',
    (await versions.locator('.version-item').textContent()).includes('antes do torneio') &&
      (await versions.locator('.version-item').textContent()).includes('8 cartas'),
  );
  await versions.getByRole('button', { name: 'Fechar' }).click();
  ok(
    'botão mostra a quantidade de versões',
    await page.getByRole('button', { name: 'Versões (1)' }).isVisible(),
  );

  // Edita o deck: −1 Slime Eruption, depois compara e restaura.
  await page.getByRole('radio', { name: 'Lista' }).click();
  await page
    .getByRole('button', { name: 'Remover uma cópia de Slime Eruption de Main Deck' })
    .click();
  await page.waitForFunction(
    () => document.querySelector('#zone-main .deck-zone__count')?.textContent === '6',
  );
  await page.getByRole('button', { name: 'Versões (1)' }).click();
  await versions.getByRole('button', { name: 'Comparar' }).click();
  const diff = await versions.locator('.version-diff').textContent();
  ok(
    'comparar versão com o deck atual',
    diff.includes('Main Deck') && diff.includes('−1') && diff.includes('Slime Eruption (4 → 3)'),
    diff,
  );
  await versions.getByRole('button', { name: 'Restaurar' }).click();
  ok(
    'restaurar pede confirmação',
    await versions.getByText(/O formato e as cartas do deck voltam/).isVisible(),
  );
  await versions.locator('.version-confirm').getByRole('button', { name: 'Restaurar' }).click();
  await page.waitForFunction(
    () => document.querySelector('#zone-main .deck-zone__count')?.textContent === '7',
  );
  ok(
    'restaurado: Main volta a 7 e a comparação fica sem diferenças',
    (await zoneCount(page, 'main')) === 7 &&
      (await versions.getByText('Nenhuma diferença nas cartas.').isVisible()),
  );

  // Recarregar mantém a versão; excluir pede confirmação.
  await page.reload();
  await page.locator('.deck-editor').waitFor();
  await page.getByRole('button', { name: 'Versões (1)' }).click();
  await versions.getByRole('button', { name: 'Excluir' }).click();
  await versions.locator('.version-confirm').getByRole('button', { name: 'Excluir' }).click();
  await versions.getByText('Nenhuma versão salva ainda.').waitFor();
  ok('excluir versão', true);
  await versions.getByRole('button', { name: 'Fechar' }).click();

  ok('sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

// ---------- Celular ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'mobile');
  await importDeck(page, DECK_A, 'Slimes mobile com nome comprido');
  await page.getByRole('button', { name: 'Versões' }).click();
  const versions = page.locator('dialog.modal[open]');
  await versions.getByRole('button', { name: 'Salvar versão atual' }).click();
  await versions.getByRole('button', { name: 'Comparar' }).click();
  const fits = await versions.evaluate((d) => d.scrollWidth <= d.clientWidth);
  ok('mobile-360: versões sem rolagem horizontal', fits);
  await versions.getByRole('button', { name: 'Fechar' }).click();
  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-card').first().waitFor();
  await organize(page, 'Slimes mobile', 'Uma pasta com nome longo', 'Slime, Aggro, Testando');
  const o = await horizontalOverflow(page);
  ok(
    'mobile-360: lista organizada sem rolagem horizontal',
    o.scrollWidth <= o.width,
    `${o.scrollWidth}/${o.width} ${o.offenders.join(', ')}`,
  );
  await page.screenshot({ path: `${SHOTS}mobile-360-organize.png`, fullPage: true });
  ok('mobile-360: sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
