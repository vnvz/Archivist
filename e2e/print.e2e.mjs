// Print & Play (spec 06): página de impressão do deck da fixture Silvie, contagem de cartas e
// páginas, opções, mídia de impressão com a carta medida em mm, PDF gerado pelo navegador,
// deck compartilhado, celular e axe.
// Requer `bun run dev` em execução. Uso: bun run e2e:print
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
const PX_PER_MM = 96 / 25.4;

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

async function openDeck(page, name) {
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(SILVIE);
  await page.locator('.import-summary').waitFor();
  await page.getByLabel('Nome do deck').fill(name);
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
}

const summary = (page) => page.locator('.print-summary__count').textContent();
const printButton = (page) => page.getByRole('button', { name: 'Imprimir', exact: true });

// ---------- Desktop ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');
  await openDeck(page, 'Imprimir');

  // Entrada pelo menu "Mais" do deck.
  await editorAction(page, 'Imprimir proxies', 'link');
  await page.locator('.print-sheets').waitFor();
  ok('abre pela ação "Imprimir proxies"', /#\/print\//.test(page.url()), page.url());
  ok(
    'padrão: Main + Material, todas as cópias (72 cartas em 8 páginas)',
    (await summary(page)) === '72 cartas em 8 páginas' &&
      (await page.locator('.print-sheet').count()) === 8,
    await summary(page),
  );
  ok(
    'aviso de uso casual e nota do Vault (Stonescale Band)',
    (await page.getByText(/Proxies servem só para testar o deck/).isVisible()) &&
      (await page.getByText(/1 carta está no Proxia's Vault/).isVisible()),
  );
  ok(
    'selo do Vault na prévia',
    (await page.locator('.print-card__badge').count()) === 1 &&
      (await page.locator('.print-card:has(.print-card__badge) img').getAttribute('alt')) ===
        'Stonescale Band',
  );
  await page.getByText('Todas as imagens estão prontas.').waitFor({ timeout: 60000 });
  ok('imagens carregadas liberam "Imprimir"', await printButton(page).isEnabled());

  // Opções.
  await page.getByLabel('Uma de cada').check();
  const one = await summary(page);
  ok(
    'uma de cada: cartas diferentes',
    /^\d+ cartas em \d+ páginas$/.test(one) && one !== '72 cartas em 8 páginas',
    one,
  );
  await page.getByLabel('Todas as cópias').check();
  await page.getByLabel(/^Sideboard/).check();
  ok(
    'marcar o Sideboard soma as cartas dele',
    /^8\d cartas/.test(await summary(page)),
    await summary(page),
  );
  await page.getByLabel(/^Sideboard/).uncheck();
  await page.getByLabel("Só cartas do Proxia's Vault").check();
  ok(
    'só Vault: 1 carta, 1 página, sem rodapé de playtest',
    (await summary(page)) === '1 carta em 1 página' &&
      (await page.locator('.print-sheet__footer').count()) === 0,
  );
  await page.getByLabel("Só cartas do Proxia's Vault").uncheck();
  ok(
    'rodapé de playtest nas páginas comuns',
    (await page.locator('.print-sheet__footer').count()) === 8,
  );
  await page.getByLabel('Economizar tinta (escala de cinza)').check();
  ok(
    'escala de cinza não vale para cartas do Vault',
    (await page.locator('.print-card[data-gray]').count()) === 71 &&
      (await page.getByText(/continuam em cores/).isVisible()),
  );
  await page.getByLabel('Economizar tinta (escala de cinza)').uncheck();

  const violations = await audit(page, '.print-page');
  ok('axe: página de impressão', violations.length === 0, violations.join(' | '));

  // Mídia de impressão: só as folhas, carta com 63 × 88 mm (tolerância 0,5 mm).
  for (const paper of ['a4', 'letter']) {
    await page.getByLabel('Papel').selectOption(paper);
    await page.emulateMedia({ media: 'print' });
    const measured = await page.evaluate(() => {
      const card = document.querySelector('.print-card').getBoundingClientRect();
      const sheet = document.querySelector('.print-sheet').getBoundingClientRect();
      const hidden = (sel) => {
        const el = document.querySelector(sel);
        return !el || getComputedStyle(el).display === 'none';
      };
      return {
        w: card.width,
        h: card.height,
        sheetW: sheet.width,
        chromeHidden: hidden('.app-header') && hidden('.app-footer') && hidden('.print-controls'),
      };
    });
    const w = measured.w / PX_PER_MM;
    const h = measured.h / PX_PER_MM;
    ok(
      `impressão (${paper}): carta de 63 × 88 mm`,
      Math.abs(w - 63) <= 0.5 && Math.abs(h - 88) <= 0.5,
      `${w.toFixed(2)} × ${h.toFixed(2)} mm`,
    );
    ok(
      `impressão (${paper}): folha na largura do papel e app escondido`,
      Math.abs(measured.sheetW / PX_PER_MM - (paper === 'a4' ? 210 : 215.9)) <= 0.5 &&
        measured.chromeHidden,
      JSON.stringify(measured),
    );
    // PDF gerado pelo próprio navegador: o número de páginas bate com a prévia.
    const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString(
      'latin1',
    );
    const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    ok(`PDF (${paper}): 8 páginas, sem página em branco sobrando`, pages === 8, `${pages} páginas`);
    // Tamanho da página do PDF em pontos (1 pt = 25,4 / 72 mm): é o papel que o sistema de
    // impressão recebe; se não for o escolhido, a impressora encolhe as cartas para caber.
    const boxes = [
      ...pdf.matchAll(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/g),
    ].map((m) => [
      (Number(m[3]) - Number(m[1])) * (25.4 / 72),
      (Number(m[4]) - Number(m[2])) * (25.4 / 72),
    ]);
    const [paperW, paperH] = paper === 'a4' ? [210, 297] : [215.9, 279.4];
    ok(
      `PDF (${paper}): páginas no tamanho do papel (${paperW} × ${paperH} mm)`,
      boxes.length > 0 &&
        boxes.every(([bw, bh]) => Math.abs(bw - paperW) <= 0.5 && Math.abs(bh - paperH) <= 0.5),
      [...new Set(boxes.map(([bw, bh]) => `${bw.toFixed(2)} × ${bh.toFixed(2)} mm`))].join(', '),
    );
    await page.emulateMedia({ media: 'screen' });
  }
  ok('desktop: sem erros no console', errors.length === 0, errors.join(' | '));

  // Deck compartilhado: Exportar → Link e código → abrir o link → Exportar → Imprimir proxies.
  await page.goBack();
  await page.locator('.deck-editor').waitFor();
  await editorAction(page, 'Exportar');
  const dialog = page.locator('dialog.modal[open]');
  await dialog.getByRole('tab', { name: 'Link e código' }).click();
  const link = await dialog.locator('.export-link').inputValue();
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await page.goto(link);
  await page.locator('.shared-deck').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.locator('dialog.modal[open]').getByRole('link', { name: 'Imprimir proxies' }).click();
  await page.locator('.print-sheets').waitFor({ timeout: 30000 });
  ok(
    'deck compartilhado: mesma impressão (72 cartas em 8 páginas)',
    /#\/print\/share\//.test(page.url()) && (await summary(page)) === '72 cartas em 8 páginas',
  );
  await page.goto(`${BASE}#/print/share/quebrado`);
  await page.getByText('Este link de deck compartilhado não é válido.').waitFor({ timeout: 30000 });
  ok('link de impressão inválido explica o problema', true);
  await page.goto(`${BASE}#/print/nao-existe`);
  await page.getByText('Deck não encontrado.', { exact: false }).waitFor({ timeout: 30000 });
  ok(
    'deck inexistente: aviso e caminho de volta',
    await page.getByRole('link', { name: 'Voltar ao deck' }).isVisible(),
  );
  await ctx.close();
}

// ---------- Celular ----------
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'celular');
  await openDeck(page, 'Imprimir celular');
  await editorAction(page, 'Imprimir proxies', 'link');
  await page.locator('.print-sheets').waitFor();
  const overflow = await horizontalOverflow(page);
  ok(
    'celular: sem rolagem horizontal',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  ok('celular: prévia das folhas visível', await page.locator('.print-sheet').first().isVisible());
  ok('celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
