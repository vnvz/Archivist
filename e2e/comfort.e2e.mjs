// Conforto de uso (Fase 11): desfazer/refazer no editor, aviso após adicionar/remover,
// cabeçalho enxuto no celular, atalhos de teclado, título da aba e primeiros passos.
// Requer o app em execução. Uso: bun run e2e:comfort
import { BASE, SHOTS, collectErrors, createReport, launchBrowser } from './lib.mjs';

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

const DECK =
  '# Material Deck\n1 Spirit of Fire\n\n# Main Deck\n4 Slime Eruption\n3 Baby Gray Slime\n';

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

/** Espera a contagem da zona chegar a `expected` (as gravações são assíncronas). */
async function countBecomes(page, zone, expected) {
  try {
    await page.locator(`#zone-${zone} .deck-zone__count`, { hasText: String(expected) }).waitFor({
      timeout: 5000,
    });
  } catch {
    // A verificação abaixo registra o valor real.
  }
  return (await zoneCount(page, zone)) === expected;
}

// ---------- Desfazer/refazer (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desfazer');
  await importDeck(page, DECK, 'Desfazer teste');
  const undoButton = page.getByRole('button', { name: 'Desfazer', exact: true }).first();
  const redoButton = page.getByRole('button', { name: 'Refazer', exact: true });

  ok('deck recém-aberto: nada a desfazer', await undoButton.isDisabled());
  ok('deck recém-aberto: nada a refazer', await redoButton.isDisabled());

  // Adicionar pelo catálogo mostra o aviso com "Desfazer".
  await page.locator('.card-tile').first().waitFor({ timeout: 30000 });
  const add = page.getByRole('button', { name: /^Adicionar .+ em Main Deck$/ }).first();
  const addLabel = await add.getAttribute('aria-label');
  const added = addLabel.replace(/^Adicionar (.+) em Main Deck$/, '$1');
  await add.click();
  const toast = page.locator('.edit-toast');
  await toast.waitFor({ timeout: 3000 }).catch(() => {});
  ok(
    'adicionar mostra aviso com o nome da carta e a zona',
    (await toast.textContent())?.includes(`${added} adicionada em Main Deck`) ?? false,
    (await toast.textContent()) ?? 'sem aviso',
  );
  ok(
    'aviso fica numa região anunciada ao leitor de tela',
    (await page.locator('.edit-toast-region[role="status"]').count()) === 1,
  );
  ok('contagem sobe para 8', await countBecomes(page, 'main', 8));
  await page.screenshot({ path: `${SHOTS}comfort-toast.png` });
  await toast.getByRole('button', { name: 'Desfazer' }).click();
  ok('"Desfazer" do aviso volta para 7', await countBecomes(page, 'main', 7));
  ok('aviso some após desfazer', (await toast.count()) === 0);
  ok('refazer fica disponível', await redoButton.isEnabled());

  // Atalhos de teclado.
  await page.keyboard.press('Control+Shift+Z');
  ok('Ctrl+Shift+Z refaz (8)', await countBecomes(page, 'main', 8));
  await page.keyboard.press('Control+Z');
  ok('Ctrl+Z desfaz (7)', await countBecomes(page, 'main', 7));
  await page.keyboard.press('Control+Y');
  ok('Ctrl+Y refaz (8)', await countBecomes(page, 'main', 8));
  await undoButton.click();
  ok('botão Desfazer desfaz (7)', await countBecomes(page, 'main', 7));

  // Em campos de texto, o atalho é do campo, não do editor.
  const nameInput = page.getByLabel('Nome do deck');
  await nameInput.click();
  await page.keyboard.press('Control+Shift+Z');
  ok('Ctrl+Shift+Z dentro do nome não refaz o deck', (await zoneCount(page, 'main')) === 7);
  await nameInput.blur();

  // Remover a última cópia (lista) também avisa e pode ser desfeito.
  await page.getByRole('radio', { name: 'Lista' }).click();
  await page.getByRole('button', { name: 'Remover Baby Gray Slime de Main Deck' }).click();
  ok(
    'remover mostra aviso',
    (await toast.textContent())?.includes('Baby Gray Slime removida de Main Deck') ?? false,
    (await toast.textContent()) ?? 'sem aviso',
  );
  ok('remoção aplicada (4)', await countBecomes(page, 'main', 4));
  await page.keyboard.press('Control+Z');
  ok('Ctrl+Z traz a carta de volta (7)', await countBecomes(page, 'main', 7));
  await page.getByRole('radio', { name: 'Imagens' }).click();

  // Uma edição nova descarta o "refazer".
  await page.keyboard.press('Control+Z');
  ok('antes da nova edição, há o que refazer', await redoButton.isEnabled());
  await page
    .getByRole('button', { name: 'Adicionar uma cópia de Slime Eruption em Main Deck' })
    .first()
    .click({ force: true });
  ok('nova edição limpa o refazer', await redoButton.isDisabled());

  // O aviso some sozinho.
  await page
    .getByRole('button', { name: /^Adicionar .+ em Main Deck$/ })
    .first()
    .click();
  await toast.waitFor({ timeout: 3000 }).catch(() => {});
  await page.mouse.move(5, 890);
  await page.waitForTimeout(6800);
  ok('aviso some sozinho após alguns segundos', (await toast.count()) === 0);

  // O histórico é da aba: ao reabrir o deck, recomeça (e o deck salvo continua igual).
  const before = await zoneCount(page, 'main');
  await page.waitForTimeout(1200);
  await page.reload();
  await page.locator('.deck-editor').waitFor();
  await page.locator('#zone-main').waitFor();
  ok('após recarregar, o deck salvo mantém as edições', (await zoneCount(page, 'main')) === before);
  ok('após recarregar, nada a desfazer', await undoButton.isDisabled());
  ok('desktop: sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
