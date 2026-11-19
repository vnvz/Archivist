// Verificação ponta a ponta da exportação (imagem, Omnidex e código do deck).
// Requer `bun run dev` em execução. Uso: bun run e2e:export
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  horizontalOverflow,
  editorAction,
  launchBrowser,
  waitFor,
} from './lib.mjs';

const FIXTURE = fileURLToPath(
  new URL('../packages/core/test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
);
const silvie = readFileSync(FIXTURE, 'utf8').replace('Reduce to Ashes', 'Reduce to Ash');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

const zoneCount = async (page, zone) =>
  Number(await page.locator(`#zone-${zone} .deck-zone__count`).textContent());

/** Importa um texto e abre o deck criado no editor. */
async function importDeck(page, text, name) {
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(text);
  await page.locator('.import-summary').waitFor();
  if (name) await page.getByLabel('Nome do deck').fill(name);
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
}

/** Lê largura e altura do cabeçalho de um PNG. */
const pngSize = (buffer) => ({ width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) });

{
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    acceptDownloads: true,
  });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(BASE).origin,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');

  await importDeck(page, silvie, 'Silvie export');
  await page.getByRole('button', { name: 'Exportar' }).click();
  const dialog = page.locator('dialog.modal[open]');
  await dialog.getByRole('heading', { name: 'Exportar deck' }).waitFor();

  // ---------- Imagem ----------
  const presets = {
    'Stories e Reels': [1080, 1920],
    'Post do Instagram': [1080, 1350],
    Quadrado: [1080, 1080],
    'X e Facebook': [1600, 900],
  };
  // O tema da imagem começa no tema do site (aqui, o claro do sistema do navegador).
  ok(
    'tema da imagem segue o do site',
    await dialog.getByRole('radio', { name: 'Claro', exact: true }).isChecked(),
  );
  for (const theme of ['Claro', 'Escuro'])
    for (const [label, [w, h]] of Object.entries(presets)) {
      await dialog.getByRole('radio', { name: theme, exact: true }).check();
      await dialog.getByRole('radio', { name: new RegExp(`^${label}`) }).check();
      const download = dialog.getByRole('button', { name: 'Baixar imagem' });
      await waitFor(
        page,
        () => !document.querySelector('dialog[open] .export-image__preview p'),
        null,
        { timeout: 30000 },
      );
      await download.waitFor();
      const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
      const path = `${SHOTS}export-${theme.toLowerCase()}-${label.replace(/\W+/g, '-').toLowerCase()}.png`;
      await file.saveAs(path);
      const size = pngSize(readFileSync(path));
      ok(
        `imagem ${label} (${theme}): PNG ${w}×${h} baixado`,
        size.width === w && size.height === h && file.suggestedFilename().endsWith('.png'),
        `${size.width}×${size.height} ${file.suggestedFilename()}`,
      );
    }
  const pixels = await dialog.locator('canvas').evaluate((canvas) => {
    const c = canvas.getContext('2d');
    // Amostra no centro da grade: deve ter conteúdo variado (imagens de cartas).
    const data = c.getImageData(canvas.width * 0.6, canvas.height * 0.45, 200, 200).data;
    const colors = new Set();
    for (let i = 0; i < data.length; i += 40)
      colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    return colors.size;
  });
  ok(
    'imagem com as cartas desenhadas (canvas exportável, sem CORS)',
    pixels > 100,
    `${pixels} cores`,
  );
  ok(
    'nenhuma imagem de carta faltando',
    !(await dialog.getByText(/não puderam? ser carregadas/).isVisible()),
  );
  const zonesOffered = await dialog.locator('.export-zones label').allTextContents();
  ok(
    'zonas da imagem: as do deck, marcadas',
    zonesOffered.join('|') === 'Material Deck (12)|Main Deck (60)|Sideboard (9)',
    zonesOffered.join('|'),
  );

  // ---------- Omnidex ----------
  await dialog.getByRole('tab', { name: 'Omnidex' }).click();
  const text = await dialog.locator('.export-text').inputValue();
  ok(
    'texto do Omnidex com as seções oficiais',
    text.startsWith('# Material Deck\n') &&
      text.includes('\n\n# Main Deck\n') &&
      text.includes('\n\n# Sideboard\n') &&
      text.includes('4 Slime Eruption') &&
      !text.includes('# Maybeboard'),
    text.slice(0, 80),
  );
  await dialog.getByRole('button', { name: 'Copiar texto' }).click();
  await dialog
    .getByRole('button', { name: /^(Copiado!|Não foi possível copiar)$/ })
    .waitFor({ timeout: 5000 })
    .catch(() => {});
  const copyState = await dialog.locator('.export-actions .button').first().textContent();
  const clipboard = await page
    .evaluate(() => navigator.clipboard.readText())
    .catch((e) => `erro: ${e}`);
  ok(
    'copiar texto do Omnidex',
    // A área de transferência do Windows converte LF em CRLF.
    copyState === 'Copiado!' && clipboard.replaceAll('\r\n', '\n') === text,
    `${copyState} | ${clipboard.slice(0, 40)}`,
  );
  const [txt] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Baixar .txt' }).click(),
  ]);
  ok('baixar .txt', txt.suggestedFilename() === 'silvie-export.txt', txt.suggestedFilename());

  // ---------- Código do deck ----------
  await dialog.getByRole('tab', { name: 'Link e código' }).click();
  const code = await dialog.locator('.export-code').inputValue();
  ok(
    'código do deck gerado',
    code.startsWith('GADB1;Silvie%20export;STANDARD;'),
    code.slice(0, 40),
  );
  const link = await dialog.locator('.export-link').inputValue();
  ok(
    'link de compartilhamento: deck inteiro no link, tamanho aceito por mensageiros',
    link.startsWith(`${new URL(BASE).origin}/#/share/GADB1;Silvie%2520export;STANDARD;`) &&
      link.length < 2000,
    `${link.length} caracteres`,
  );
  await dialog.getByRole('button', { name: 'Fechar' }).click();

  // Abrir o link em outro navegador (sem os decks de quem compartilhou).
  {
    const other = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const viewer = await other.newPage();
    const viewerErrors = collectErrors(viewer, 'link');
    await viewer.goto(link);
    await viewer.getByRole('heading', { name: 'Silvie export' }).waitFor({ timeout: 30000 });
    await viewer.locator('.validation__status').waitFor();
    ok(
      'link: mostra o deck (nome, zonas e validação) sem salvar nada',
      (await viewer.locator('.shared-deck__label').textContent()) === 'Deck compartilhado' &&
        (await zoneCount(viewer, 'material')) === 12 &&
        (await zoneCount(viewer, 'main')) === 60 &&
        (await zoneCount(viewer, 'sideboard')) === 9 &&
        (await viewer.locator('.validation__status').textContent()) ===
          '✓Deck válido para Standard' &&
        (await viewer.title()) === 'Silvie export · Archivist',
    );
    await viewer.getByRole('button', { name: 'Exportar' }).click();
    const sharedExport = viewer.locator('dialog.modal[open]');
    await sharedExport.getByRole('tab', { name: 'Omnidex' }).click();
    ok(
      'link: "Exportar" abre a exportação sem salvar o deck',
      (await sharedExport.locator('.export-text').first().inputValue()).includes('# Main Deck'),
    );
    await sharedExport.getByRole('button', { name: 'Fechar' }).click();
    await viewer.getByRole('button', { name: 'Salvar uma cópia nos meus decks' }).click();
    await viewer.locator('.deck-editor').waitFor();
    ok(
      'link: "Salvar uma cópia" cria o deck e abre o editor',
      (await zoneCount(viewer, 'main')) === 60 &&
        (await viewer.getByLabel('Nome do deck').inputValue()) === 'Silvie export',
    );
    await viewer.goto(`${BASE}#/share/GADB1;quebrado`);
    await viewer.getByRole('heading', { name: 'Este link não contém um deck válido' }).waitFor();
    ok('link quebrado: explica e oferece Importar', true);
    ok(
      'link: sem erros de console',
      viewerErrors.length === 0,
      viewerErrors.slice(0, 3).join(' || '),
    );
    await other.close();
  }

  // Ida e volta: texto do Omnidex e código geram o mesmo deck.
  await importDeck(page, text, 'Do texto exportado');
  ok(
    'texto exportado reimportado: mesmas zonas',
    (await zoneCount(page, 'material')) === 12 &&
      (await zoneCount(page, 'main')) === 60 &&
      (await zoneCount(page, 'sideboard')) === 9 &&
      (await page.locator('.validation__status').textContent()) === '✓Deck válido para Standard',
  );
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').fill(code);
  await page.locator('.import-summary').waitFor();
  ok(
    'código: nome sugerido vem do código',
    (await page.getByLabel('Nome do deck').getAttribute('placeholder')) === 'Silvie export',
  );
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  ok(
    'código reimportado: mesmo deck e nome',
    (await zoneCount(page, 'material')) === 12 &&
      (await zoneCount(page, 'main')) === 60 &&
      (await zoneCount(page, 'sideboard')) === 9 &&
      (await page.getByLabel('Nome do deck').inputValue()) === 'Silvie export',
  );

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
  await importDeck(page, silvie, 'Silvie mobile');
  await editorAction(page, 'Exportar');
  const dialog = page.locator('dialog.modal[open]');
  await dialog.getByRole('button', { name: 'Baixar imagem' }).waitFor();
  await waitFor(
    page,
    () => !document.querySelector('dialog[open] .export-image__preview p'),
    null,
    {
      timeout: 30000,
    },
  );
  const o = await horizontalOverflow(page);
  const dialogFits = await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth);
  ok(
    'mobile-360: exportação sem rolagem horizontal',
    o.scrollWidth <= o.width && dialogFits,
    `${o.scrollWidth}/${o.width} ${o.offenders.join(', ')}`,
  );
  await page.screenshot({ path: `${SHOTS}mobile-360-export.png`, fullPage: true });
  ok('mobile-360: sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
