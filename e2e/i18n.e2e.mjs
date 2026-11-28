// Idioma da interface: inglês por padrão, seletor no cabeçalho, escolha mantida
// e nenhum texto em português sobrando nas telas e diálogos principais (texto
// visível, rótulos acessíveis, títulos e placeholders). Também roda o axe em inglês.
// Requer o app em execução. Uso: bun run e2e:i18n
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  editorAction,
  launchBrowser,
  waitFor,
} from './lib.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const SILVIE = readFileSync(
  fileURLToPath(
    new URL('../packages/core/test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
  ),
  'utf8',
).replace('Reduce to Ashes', 'Reduce to Ash');

/**
 * Marcas de português: letras acentuadas típicas e palavras comuns da interface
 * antiga. Nomes e textos de cartas vêm da API em inglês; os nomes de deck do
 * teste não têm acento.
 */
const PORTUGUESE =
  /[ãõçáéíóúâêôà]|\b(carta|cartas|salvar|excluir|importar|buscar|novo|fechar|exportar|formato|zona|zonas|mostrar|limpar|nenhum|nenhuma|tentar|pasta|raridade|custo|vida|poder|meus|adicionar|remover|mover|substituir|criar|voltar|escolha|linha|para)\b/i;

const report = createReport();
const { ok } = report;
const browser = await launchBrowser({ uiLocale: null });
const ctx = await browser.newContext({
  viewport: { width: 1366, height: 900 },
  colorScheme: 'dark',
});
const page = await ctx.newPage();
const errors = collectErrors(page, 'i18n');

/** Texto visível + aria-label, title, placeholder e alt, sem o seletor de idioma. */
const pageText = (selector = 'body') =>
  page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return '';
    const parts = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (
          node.closest(
            '.language-select, .currency-select, textarea, .card-text, .card-flavor, .ruling-list',
          )
        ) {
          continue;
        }
        for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
          const value = node.getAttribute(attr);
          if (value) parts.push(value);
        }
      } else if (
        !node.parentElement?.closest(
          '.language-select, .currency-select, textarea, .card-text, .card-flavor, .ruling-list',
        )
      ) {
        parts.push(node.textContent ?? '');
      }
    }
    return parts.join(' \n ');
  }, selector);

/** Falha mostrando o trecho com português, se houver. */
async function noPortuguese(name, selector) {
  const text = await pageText(selector);
  const lines = text.split('\n').filter((line) => PORTUGUESE.test(line));
  ok(`${name}: sem textos em português`, lines.length === 0, lines.slice(0, 5).join(' | '));
}

async function audit(context = 'document') {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
  return page.evaluate(async (c) => {
    const target = c === 'document' ? document : document.querySelector(c);
    const result = await window.axe.run(target, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`);
  }, context);
}

// ---------- Primeiro acesso: inglês ----------
await page.goto(`${BASE}#/decks`);
await page.locator('.deck-list').waitFor({ timeout: 30000 });
ok(
  'primeiro acesso: <html lang="en">',
  (await page.evaluate(() => document.documentElement.lang)) === 'en',
);
ok(
  'primeiro acesso: lista em inglês',
  (await page.getByRole('heading', { name: 'My decks' }).count()) === 1 &&
    (await page.getByRole('button', { name: 'New deck' }).count()) === 1,
);
ok(
  'seletor de idioma no cabeçalho, com English escolhido',
  (await page.locator('.app-header .language-select select').inputValue()) === 'en' &&
    (await page.getByRole('combobox', { name: 'Language' }).count()) === 1,
);
await noPortuguese('lista de decks vazia');

// Importação com uma linha inválida (mensagem do core em inglês).
await page.goto(`${BASE}#/import`);
await page.locator('.import-textarea').waitFor({ timeout: 30000 });
await page
  .locator('.import-textarea')
  .fill(`${SILVIE}\n4x Slime Eruption\n1 Card That Does Not Exist`);
await page.locator('.import-summary').waitFor();
ok(
  'importação: mensagem de linha inválida do core em inglês',
  (await page.locator('.import-issues').textContent()).includes('Invalid line'),
);
await page.locator('.import-page details summary').click();
await noPortuguese('importação com prévia');
check('importação com prévia', await audit());
await page.getByLabel('Deck name').fill('Silvie English');
await page.getByRole('button', { name: 'Create deck' }).click();
await page.locator('.deck-editor').waitFor();

// Editor: validação, estatísticas, lista.
await page.locator('.deck-summary__item--stats').click();
await page.waitForTimeout(500);
ok(
  'editor: validação em inglês',
  /Valid deck for|Invalid deck for|Validation incomplete for/.test(
    await page.locator('.validation__status').textContent(),
  ),
);
await noPortuguese('editor (imagens, estatísticas)');
check('editor (imagens, estatísticas)', await audit());
await page.getByRole('radio', { name: 'List' }).click();
await noPortuguese('editor (lista)');

// Versões com comparação.
await editorAction(page, /^Versions/);
await page
  .locator('dialog.modal[open]')
  .getByRole('button', { name: 'Save current version' })
  .click();
await page.locator('dialog.modal[open]').getByRole('button', { name: 'Compare' }).click();
await noPortuguese('diálogo de versões', 'dialog[open]');
await page.locator('dialog.modal[open]').getByRole('button', { name: 'Close' }).click();

// Exportar: as três abas.
await page.getByRole('button', { name: 'Export' }).click();
await page.locator('dialog.modal[open] .export-image__options').waitFor();
await page.waitForTimeout(1200);
await noPortuguese('exportar (imagem)', 'dialog[open]');
await page.screenshot({ path: `${SHOTS}i18n-export-en.png` });
for (const tab of ['Omnidex', 'Link & code']) {
  await page.locator('dialog.modal[open]').getByRole('tab', { name: tab }).click();
  await noPortuguese(`exportar (${tab})`, 'dialog[open]');
}
await page.locator('dialog.modal[open]').getByRole('button', { name: 'Close' }).click();

// Detalhes da carta.
await page.getByRole('radio', { name: 'Images' }).click();
await page
  .getByRole('button', { name: /^View details of / })
  .first()
  .click();
await page.locator('dialog.card-dialog[open]').waitFor();
await noPortuguese('detalhes da carta', 'dialog[open]');
await page.keyboard.press('Escape');

// Deck vazio: mensagem de validação do core em inglês.
await page.goto(`${BASE}#/decks`);
await page.getByRole('button', { name: 'New deck' }).click();
await page.locator('dialog.modal[open]').getByLabel('Name').fill('Empty English');
await page.locator('dialog.modal[open]').getByRole('button', { name: 'Create deck' }).click();
await page.locator('.deck-editor').waitFor();
// Deck vazio: a validação não abre sozinha (o convite "deck vazio" orienta); abre na faixa.
await page.locator('.deck-summary__item--validation').click();
await waitFor(page, () => document.querySelector('.validation__issues') !== null);
ok(
  'deck vazio: regra do ruleset explicada em inglês',
  /Main Deck has 0 cards; it must have at least/.test(
    await page.locator('.validation__issues').textContent(),
  ),
);

// Lista com decks e diálogo Organizar.
await page.goto(`${BASE}#/decks`);
await page.locator('.deck-card').first().waitFor();
await page.getByRole('button', { name: 'Folder & tags' }).first().click();
await noPortuguese('diálogo Organizar', 'dialog[open]');
await page.locator('dialog.modal[open]').getByRole('button', { name: 'Cancel' }).click();
await noPortuguese('lista de decks');
check('lista de decks', await audit());
await page.screenshot({ path: `${SHOTS}i18n-decks-en.png` });

// Catálogo com filtros.
await page.goto(`${BASE}#/catalog`);
await page.locator('.card-grid > li').first().waitFor({ timeout: 30000 });
ok(
  'catálogo: contagem em inglês',
  /cards?$/.test((await page.locator('#results-title').textContent()).trim()),
);
await noPortuguese('catálogo com filtros');

// ---------- Trocar para português ----------
await page.goto(`${BASE}#/decks`);
await page.locator('.deck-card').first().waitFor();
await page.getByRole('combobox', { name: 'Language' }).selectOption('pt-BR');
await page.getByRole('heading', { name: 'Meus decks' }).waitFor();
ok(
  'seletor: troca para português sem recarregar',
  (await page.evaluate(() => document.documentElement.lang)) === 'pt-BR' &&
    (await page.getByRole('button', { name: 'Novo deck' }).count()) === 1 &&
    (await page.locator('.deck-status').first().textContent()).match(
      /válido|inválido|incompleta/,
    ) !== null,
);
{
  // Controle: o detector usado acima encontra português quando ele existe.
  const lines = (await pageText()).split('\n').filter((line) => PORTUGUESE.test(line));
  ok('controle: o detector acha português na tela em português', lines.length >= 5, lines.length);
}
await page.reload();
await page.getByRole('heading', { name: 'Meus decks' }).waitFor({ timeout: 30000 });
ok(
  'seletor: escolha mantida ao recarregar (lang aplicado antes do app)',
  (await page.evaluate(() => document.documentElement.lang)) === 'pt-BR' &&
    (await page.getByRole('combobox', { name: 'Idioma' }).inputValue()) === 'pt-BR',
);
await page.getByRole('combobox', { name: 'Idioma' }).selectOption('en');
await page.getByRole('heading', { name: 'My decks' }).waitFor();
ok(
  'seletor: volta para o inglês',
  (await page.evaluate(() => document.documentElement.lang)) === 'en',
);

ok('sem erros de console ou de rede', errors.length === 0, errors.slice(0, 5).join(' | '));

function check(name, violations) {
  ok(`${name}: sem violações WCAG A/AA (inglês)`, violations.length === 0, violations.join(' | '));
}

await browser.close();
process.exit(report.finish());
