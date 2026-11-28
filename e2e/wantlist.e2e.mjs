// Verificação ponta a ponta da seção Wantlist: criar, adicionar pelo editor, pelo
// catálogo e a partir de um deck, versões e observações, exportação (imagem e
// texto), persistência e gerenciamento. Requer `bun run dev`. Uso: bun run e2e:wantlist
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  editorAction,
  horizontalOverflow,
  launchBrowser,
  waitFor,
} from './lib.mjs';

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

const DECK = '# Material Deck\n1 Spirit of Fire\n\n# Main Deck\n4 Slime Eruption\n';

const entryNames = (page) => page.locator('.want-entry__name').allTextContents();

/** Linhas da wantlist aberta: "qtd nome [versão] (observação)", como no texto exportado. */
async function entries(page) {
  return page.locator('.want-entry').evaluateAll((items) =>
    items.map((li) => {
      const name = li.querySelector('.want-entry__name')?.textContent?.trim() ?? '';
      const qty = li.querySelector('.deck-entry__qty')?.textContent?.trim() ?? '';
      const select = li.querySelector('select');
      const version = select?.value ? select.selectedOptions[0]?.textContent?.trim() : 'qualquer';
      const note = li.querySelector('.want-entry__note')?.value ?? '';
      return `${qty} ${name} | ${version}${note ? ` | ${note}` : ''}`;
    }),
  );
}

/** Item da grade cuja carta tem exatamente este nome. */
const gridItem = (page, name) =>
  page
    .locator('.card-grid__item')
    .filter({ has: page.locator('.card-tile__name', { hasText: new RegExp(`^${name}$`) }) });

async function search(page, text) {
  const input = page.getByRole('searchbox', { name: 'Buscar cartas' });
  await input.fill(text);
  await gridItem(page, text).waitFor();
}

async function openCard(page, name) {
  await search(page, name);
  await gridItem(page, name).locator('.card-tile').click();
  const dialog = page.locator('dialog.card-dialog[open]');
  await dialog.waitFor();
  return dialog;
}

async function closeDialog(page) {
  await page.keyboard.press('Escape');
  await waitFor(page, () => !document.querySelector('dialog[open]'));
}

{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');

  // ---------- Seção vazia e criação ----------
  await page.goto(`${BASE}#/wants`);
  await page.getByRole('heading', { name: 'Nenhuma wantlist ainda' }).waitFor();
  ok(
    'navegação: "Wantlists" no cabeçalho, marcada como atual',
    (await page.locator('.app-nav__link[aria-current="page"]').textContent()) === 'Wantlists',
  );
  ok('título da aba', (await page.title()).startsWith('Wantlists ·'), await page.title());
  await page.getByRole('button', { name: 'Nova wantlist' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('Trocas');
  await page.getByRole('button', { name: 'Criar wantlist' }).click();
  await page.locator('.want-entries, .empty-deck').first().waitFor();
  ok('criar abre o editor', page.url().includes('#/wants/'));
  ok('wantlist vazia orienta', (await page.locator('.empty-deck').count()) === 1);
  const wantUrl = page.url();

  // ---------- "+" na busca: qualquer versão ----------
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  await search(page, 'Slime Eruption');
  const plus = gridItem(page, 'Slime Eruption').getByRole('button', {
    name: 'Adicionar Slime Eruption em Trocas',
  });
  await plus.click();
  await plus.click();
  await page.locator('.want-entry').first().waitFor();
  ok(
    '"+" adiciona como qualquer versão e soma',
    (await entries(page)).join(';') === '2 Slime Eruption | qualquer',
    (await entries(page)).join(';'),
  );

  // ---------- Desfazer/refazer (botões e Ctrl+Z / Ctrl+Shift+Z) ----------
  await page.getByRole('button', { name: 'Desfazer' }).click();
  ok('desfazer volta uma cópia', (await entries(page)).join(';') === '1 Slime Eruption | qualquer');
  await page.locator('body').click({ position: { x: 5, y: 5 } }); // foco fora de campos de texto
  await page.keyboard.press('Control+Z');
  await page.locator('.want-entry').first().waitFor({ state: 'detached' });
  ok('Ctrl+Z desfaz até a wantlist vazia', (await entries(page)).length === 0);
  await page.keyboard.press('Control+Shift+Z');
  await page.getByRole('button', { name: 'Refazer' }).click();
  ok(
    'refazer (atalho e botão) restaura as duas cópias',
    (await entries(page)).join(';') === '2 Slime Eruption | qualquer',
    (await entries(page)).join(';'),
  );
  ok('nada mais a refazer', await page.getByRole('button', { name: 'Refazer' }).isDisabled());
  const gridCount = await gridItem(page, 'Slime Eruption')
    .locator('.card-tile__count')
    .textContent();
  const tabs = await page.locator('.editor-tab').allTextContents();
  ok(
    'contagem na grade e na aba',
    gridCount === '2' && tabs.includes('Wantlist (2)'),
    `${gridCount} / ${tabs.join('|')}`,
  );

  // ---------- Detalhe da carta: versão específica, quantidade e observação ----------
  const dialog = await openCard(page, 'Spirit of Fire');
  ok(
    'detalhe: formulário da wantlist aberta (sem o "Adicionar" comum)',
    (await dialog.locator('.want-add-section[open] summary').textContent()) ===
      'Adicionar a esta wantlist' && (await dialog.locator('.card-detail__add').count()) === 0,
  );
  const alcEdition = await dialog
    .locator('select.edition-select option', { hasText: /^ALC #/ })
    .first()
    .getAttribute('value');
  await dialog.locator('select.edition-select').selectOption(alcEdition);
  await dialog.getByLabel('Só esta versão (ALC #001)').check();
  await dialog.getByLabel('Quantidade').fill('2');
  await dialog.getByLabel('Observação (opcional)').fill('  Foil  ');
  await dialog.getByRole('button', { name: 'Adicionar a esta wantlist' }).click();
  await dialog.getByText('2× Spirit of Fire adicionada(s) a “Trocas”.').waitFor();
  // Mesma carta, qualquer versão: entrada separada.
  await dialog.getByLabel('Qualquer versão').check();
  await dialog.getByLabel('Quantidade').fill('1');
  await dialog.getByLabel('Observação (opcional)').fill('');
  await dialog.getByRole('button', { name: 'Adicionar a esta wantlist' }).click();
  await closeDialog(page);
  await waitFor(page, () => document.querySelectorAll('.want-entry').length === 3);
  ok(
    'versão específica e qualquer versão ficam separadas; observação normalizada',
    (await entries(page)).join(';') ===
      '1 Spirit of Fire | qualquer;2 Spirit of Fire | Alchemical Revolution (ALC) #001 · Common (C) | Foil;2 Slime Eruption | qualquer',
    (await entries(page)).join(';'),
  );

  // ---------- Editar na lista ----------
  const slime = page.locator('.want-entry', { hasText: 'Slime Eruption' });
  await slime.getByRole('button', { name: 'Adicionar uma cópia de Slime Eruption' }).click();
  await slime.getByLabel('Observação de Slime Eruption').fill('NM');
  await slime.getByLabel('Observação de Slime Eruption').press('Enter');
  // Trocar "qualquer versão" de Spirit para ALC junta com a entrada ALC existente.
  const spiritAny = page.locator('.want-entry', { hasText: 'Spirit of Fire' }).first();
  const alc = await spiritAny
    .getByLabel('Versão de Spirit of Fire')
    .locator('option', { hasText: '(ALC)' })
    .getAttribute('value');
  await spiritAny.getByLabel('Versão de Spirit of Fire').selectOption(alc);
  await waitFor(page, () => document.querySelectorAll('.want-entry').length === 2);
  ok(
    'quantidade, observação e troca de versão (junta entradas)',
    (await entries(page)).join(';') ===
      '3 Spirit of Fire | Alchemical Revolution (ALC) #001 · Common (C) | Foil;3 Slime Eruption | qualquer | NM',
    (await entries(page)).join(';'),
  );

  // ---------- Persistência ----------
  await page.waitForTimeout(800); // salvamento automático (400 ms)
  await page.reload();
  await page.locator('.want-entry').first().waitFor();
  ok(
    'recarregar mantém tudo',
    (await entries(page)).join(';') ===
      '3 Spirit of Fire | Alchemical Revolution (ALC) #001 · Common (C) | Foil;3 Slime Eruption | qualquer | NM',
    (await entries(page)).join(';'),
  );

  // ---------- Exportação ----------
  await page.getByRole('button', { name: 'Exportar' }).click();
  const exportDialog = page.locator('dialog.modal[open]');
  await exportDialog.getByRole('heading', { name: 'Exportar wantlist' }).waitFor();
  await waitFor(page, () => !document.querySelector('dialog[open] .export-image__preview p'));
  const download = exportDialog.getByRole('button', { name: 'Baixar imagem' });
  ok('imagem gerada (botão de baixar liberado)', await download.isEnabled());
  const canvasInfo = await page.evaluate(() => {
    const canvas = document.querySelector('dialog[open] canvas');
    return canvas ? { w: canvas.width, h: canvas.height, data: canvas.toDataURL().length } : null;
  });
  ok(
    'imagem real 2160×2700 (padrão Instagram em 2×)',
    canvasInfo?.w === 2160 && canvasInfo?.h === 2700 && canvasInfo.data > 50000,
    JSON.stringify({ ...canvasInfo, data: canvasInfo?.data }),
  );
  ok(
    'sem aviso de imagem faltando',
    (await exportDialog.getByText('não puderam ser carregadas').count()) === 0 &&
      (await exportDialog.getByText('não pôde ser carregada').count()) === 0,
  );
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
  ok('baixa PNG com o nome da wantlist', file.suggestedFilename() === 'trocas-4x5.png');
  // PNG completo para conferência visual (inclui o painel de raridade).
  await file.saveAs(`${SHOTS}wantlist-image-4x5.png`);
  await exportDialog
    .locator('.export-image__preview')
    .screenshot({ path: `${SHOTS}wantlist-image.png` });
  await exportDialog.getByRole('tab', { name: 'Texto' }).click();
  const text = await exportDialog.locator('textarea').inputValue();
  ok(
    'texto: nome, versão entre colchetes e observação',
    // F04: Material Deck primeiro, depois Main Deck.
    text ===
      'Trocas\n\n# Material Deck\n3 Spirit of Fire [ALC #001] (Foil)\n\n# Main Deck\n3 Slime Eruption (NM)\n',
    JSON.stringify(text),
  );

  // ---------- Filtro de coleção (vale para as duas abas) ----------
  const setSelect = exportDialog.getByLabel('Coleção');
  const setOptions = await setSelect.locator('option').allTextContents();
  // Slime Eruption (qualquer versão): ReC-SLM e P24. Spirit of Fire fixado em ALC: só ALC
  // (as outras coleções do Spirit, como DTR, não entram). Da mais recente à mais antiga.
  ok(
    'filtro: só coleções que atendem alguma carta, da mais recente à mais antiga',
    setOptions.join('|') ===
      'Todas as coleções|Re:Collection Slime Sovereign (ReC-SLM)|Alchemical Revolution (ALC)|Promotional 2024 (P24)',
    setOptions.join('|'),
  );
  await setSelect.selectOption({ label: 'Promotional 2024 (P24)' });
  ok(
    'texto filtrado: cabeçalho com a coleção, mesmas linhas',
    (await exportDialog.locator('textarea').inputValue()) ===
      'Trocas · P24\n\n# Main Deck\n3 Slime Eruption (NM)\n',
    JSON.stringify(await exportDialog.locator('textarea').inputValue()),
  );
  await setSelect.selectOption({ label: 'Alchemical Revolution (ALC)' });
  ok(
    'versão fixada só aparece na coleção dela',
    (await exportDialog.locator('textarea').inputValue()) ===
      'Trocas · ALC\n\n# Material Deck\n3 Spirit of Fire [ALC #001] (Foil)\n',
    JSON.stringify(await exportDialog.locator('textarea').inputValue()),
  );
  // Imagem com P24: a arte do Slime Eruption vem da edição P24 (não da padrão, ReC-SLM).
  const imageRequests = [];
  const onRequest = (request) => imageRequests.push(request.url());
  page.on('request', onRequest);
  await setSelect.selectOption({ label: 'Promotional 2024 (P24)' });
  await exportDialog.getByRole('tab', { name: 'Imagem' }).click();
  ok('filtro continua ao trocar de aba', (await setSelect.inputValue()) !== '');
  await waitFor(page, () => !document.querySelector('dialog[open] .export-image__preview p'));
  page.off('request', onRequest);
  const p24Path = await page.evaluate(async () => {
    const response = await fetch('/api/catalog');
    const snapshot = await response.json();
    const card = snapshot.cards.find((c) => c.name === 'Slime Eruption');
    return card.editions.find((e) => e.set.prefix === 'P24')?.imagePath ?? null;
  });
  ok(
    'imagem filtrada usa a arte da coleção escolhida',
    p24Path !== null && imageRequests.some((url) => url.endsWith(p24Path)),
    `${p24Path} em ${imageRequests.length} requisições`,
  );
  const [filtered] = await Promise.all([
    page.waitForEvent('download'),
    exportDialog.getByRole('button', { name: 'Baixar imagem' }).click(),
  ]);
  ok('PNG filtrado leva a coleção no nome', filtered.suggestedFilename() === 'trocas-p24-4x5.png');
  await exportDialog
    .locator('.export-image__preview')
    .screenshot({ path: `${SHOTS}wantlist-image-p24.png` });

  // Estado vazio: a coleção escolhida deixa de atender a lista (carta removida).
  await setSelect.selectOption({ label: 'Re:Collection Slime Sovereign (ReC-SLM)' });
  await exportDialog.getByRole('button', { name: 'Fechar' }).last().click();
  await page.getByRole('button', { name: 'Remover Slime Eruption da wantlist' }).click();
  await waitFor(page, () => document.querySelectorAll('.want-entry').length === 1);
  await page.getByRole('button', { name: 'Exportar' }).click();
  await exportDialog.getByRole('heading', { name: 'Exportar wantlist' }).waitFor();
  ok(
    'filtro sem cartas: estado vazio, sem gerar imagem',
    (await exportDialog
      .getByText(
        'Nenhuma carta desta wantlist pode ser atendida com Re:Collection Slime Sovereign (ReC-SLM).',
      )
      .isVisible()) && (await exportDialog.locator('canvas').count()) === 0,
  );
  await exportDialog.getByRole('tab', { name: 'Texto' }).click();
  ok(
    'filtro sem cartas: estado vazio também no texto',
    (await exportDialog.locator('textarea').count()) === 0 &&
      (await exportDialog.locator('.empty-state').isVisible()),
  );
  await setSelect.selectOption({ label: 'Todas as coleções' });
  ok(
    '"Todas as coleções" volta ao comportamento original',
    (await exportDialog.locator('textarea').inputValue()) ===
      'Trocas\n\n# Material Deck\n3 Spirit of Fire [ALC #001] (Foil)\n',
  );
  await exportDialog.getByRole('button', { name: 'Fechar' }).last().click();
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await waitFor(page, () => document.querySelectorAll('.want-entry').length === 2);

  // ---------- Pelo catálogo ----------
  await page.goto(`${BASE}#/catalog`);
  const catalogDialog = await openCard(page, 'Lost in Thought');
  // A wantlist é ação secundária no detalhe da carta: começa recolhida, depois do texto.
  ok(
    'catálogo: formulário da wantlist começa recolhido',
    (await catalogDialog.locator('.want-add-section').count()) === 1 &&
      (await catalogDialog.locator('.want-add-section[open]').count()) === 0,
  );
  await catalogDialog.getByText('Adicionar a uma wantlist').click();
  ok(
    'catálogo: formulário aberto e começa na última wantlist usada',
    (await catalogDialog.locator('.want-add-section[open]').count()) === 1 &&
      (await catalogDialog.getByLabel('Wantlist', { exact: true }).inputValue()) ===
        decodeURIComponent(wantUrl.split('#/wants/')[1]),
  );
  await catalogDialog.getByRole('button', { name: 'Adicionar à wantlist' }).click();
  await catalogDialog.getByText('1× Lost in Thought adicionada(s) a “Trocas”.').waitFor();
  // Nova wantlist direto do catálogo.
  await catalogDialog
    .getByLabel('Wantlist', { exact: true })
    .selectOption({ label: '+ Nova wantlist…' });
  await catalogDialog.getByLabel('Nome da nova wantlist').fill('Promos');
  await catalogDialog.getByRole('button', { name: 'Adicionar à wantlist' }).click();
  await catalogDialog.getByText('adicionada(s) a “Promos”').waitFor();
  ok(
    'depois de criar, o seletor fica na nova wantlist',
    (await catalogDialog
      .getByLabel('Wantlist', { exact: true })
      .locator('option:checked')
      .textContent()) === 'Promos (1)',
  );
  await catalogDialog.getByRole('link', { name: 'Abrir wantlist' }).click();
  await page.locator('.want-entry').first().waitFor();
  ok(
    '"Abrir wantlist" leva à nova lista',
    (await entryNames(page)).join(';') === 'Lost in Thought',
  );

  // ---------- A partir de um deck ----------
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').fill(DECK);
  await page.locator('.import-summary').waitFor();
  await page.getByLabel('Nome do deck').fill('Slimes');
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  await editorAction(page, 'Para a wantlist');
  const send = page.locator('dialog.modal[open]');
  await send.getByLabel('Wantlist', { exact: true }).selectOption({ label: 'Trocas (7)' });
  ok(
    'zonas: Material e Main marcadas',
    (await send.getByLabel('Material Deck (1)').isChecked()) &&
      (await send.getByLabel('Main Deck (4)').isChecked()),
  );
  await send.getByRole('button', { name: 'Enviar 5 cartas' }).click();
  await send.getByText('“Trocas” atualizada: 2 itens adicionados ou aumentados.').waitFor();
  await send.getByRole('button', { name: 'Enviar 5 cartas' }).click();
  await send.getByText('“Trocas” já tinha todas as cartas nessas quantidades.').waitFor();
  ok('reenviar o mesmo deck não dobra', true);
  await send.getByRole('link', { name: 'Abrir wantlist' }).click();
  await page.locator('.want-entry').first().waitFor();
  ok(
    'deck enviado: maior quantidade por carta, qualquer versão',
    (await entries(page)).join(';') ===
      '1 Spirit of Fire | qualquer;3 Spirit of Fire | Alchemical Revolution (ALC) #001 · Common (C) | Foil;1 Lost in Thought | qualquer;4 Slime Eruption | qualquer | NM',
    (await entries(page)).join(';'),
  );

  // ---------- Detalhe da carta no editor de deck ----------
  await page.goBack();
  await page.locator('.deck-editor').waitFor();
  await page.getByRole('button', { name: 'Ver detalhes de Slime Eruption' }).first().click();
  const deckDialog = page.locator('dialog.card-dialog[open]');
  ok(
    'editor de deck: "Adicionar a uma wantlist" recolhido abaixo do "Adicionar"',
    (await deckDialog.locator('.card-detail__add').count()) === 1 &&
      (await deckDialog.locator('.want-add-section:not([open])').count()) === 1,
  );
  await closeDialog(page);

  // ---------- Lista: renomear, duplicar, excluir ----------
  await page.goto(`${BASE}#/wants`);
  await page.locator('.deck-card').first().waitFor();
  const card = page.locator('.deck-card', { hasText: 'Trocas' });
  ok(
    'cartão com contagens',
    (await card.textContent()).includes('9 cartas · 4 itens'),
    await card.textContent(),
  );
  await card.getByRole('button', { name: 'Renomear' }).click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('Trocas 2026');
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Salvar' }).click();
  await page.locator('.deck-card', { hasText: 'Trocas 2026' }).waitFor();
  await page
    .locator('.deck-card', { hasText: 'Trocas 2026' })
    .getByRole('button', { name: 'Duplicar' })
    .click();
  await page.locator('.deck-card', { hasText: 'Trocas 2026 (cópia)' }).waitFor();
  await page
    .locator('.deck-card', { hasText: 'Promos' })
    .getByRole('button', { name: 'Excluir' })
    .click();
  // Sem confirmação: some na hora; fechar o aviso grava a exclusão.
  await page
    .locator('.edit-toast', { hasText: 'excluída' })
    .getByRole('button', { name: 'Fechar aviso' })
    .click();
  await waitFor(page, () => !document.body.textContent.includes('Promos'));
  ok(
    'renomear, duplicar e excluir',
    (await page.locator('.deck-card__name').allTextContents()).sort().join('|') ===
      'Trocas 2026|Trocas 2026 (cópia)',
    (await page.locator('.deck-card__name').allTextContents()).join('|'),
  );
  await page.screenshot({ path: `${SHOTS}wantlist-list.png`, fullPage: true });

  ok('desktop: sem erros de console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- Celular ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'celular');
  await page.goto(`${BASE}#/wants`);
  await page.getByRole('button', { name: 'Nova wantlist' }).first().click();
  await page.getByRole('button', { name: 'Criar wantlist' }).click();
  await page.locator('.empty-deck').waitFor({ state: 'attached' });
  ok(
    'sem nome: "Minhas wants"',
    (await page.locator('.deck-name-input').inputValue()) === 'Minhas wants',
  );
  await page.getByRole('tab', { name: 'Buscar cartas' }).click();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  await search(page, 'Slime Eruption');
  await page.getByRole('button', { name: 'Adicionar Slime Eruption em Minhas wants' }).click();
  await page.getByRole('tab', { name: 'Wantlist (1)' }).click();
  await page.locator('.want-entry').waitFor();
  const overflow = await horizontalOverflow(page);
  ok(
    '360: editor sem rolagem horizontal',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  await page.screenshot({ path: `${SHOTS}wantlist-phone.png`, fullPage: true });
  ok('celular: sem erros de console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
