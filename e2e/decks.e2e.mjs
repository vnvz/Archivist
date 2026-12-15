// Verificação ponta a ponta dos decks (Fase 3): criar, editar, mover, salvar,
// reabrir, duplicar, renomear, excluir, Pantheon, uso sem catálogo, falha de
// gravação, edição em duas abas e layout no celular.
// Requer `bun run dev` em execução. Uso: bun run e2e:decks
import {
  BASE,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
  SHOTS,
  waitFor,
  zoneCount,
} from './lib.mjs';

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

// ---------- utilitários ----------

/** Lê um deck direto do IndexedDB do app (o que de fato foi gravado). */
const storedDeck = (page, id) =>
  page.evaluate(
    (deckId) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('ga-deckbuilder-user');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('decks').objectStore('decks').get(deckId);
          get.onsuccess = () => {
            open.result.close();
            resolve(get.result ?? null);
          };
        };
      }),
    id,
  );

const count = (deck, zone) => (deck?.zones[zone] ?? []).reduce((s, e) => s + e.quantity, 0);

/** Espera até o deck gravado satisfazer `predicate` (salvamento automático). */
async function waitStored(page, id, predicate, timeout = 5000) {
  const start = Date.now();
  let deck = null;
  while (Date.now() - start < timeout) {
    deck = await storedDeck(page, id);
    if (deck && predicate(deck)) return deck;
    await page.waitForTimeout(100);
  }
  return deck;
}

const deckIdOf = (page) => decodeURIComponent(new URL(page.url()).hash.split('/')[2] ?? '');

async function createDeck(page, name, formatLabel) {
  await page.goto(`${BASE}#/decks`);
  await page.getByRole('button', { name: 'Novo deck' }).click();
  const modal = page.locator('dialog.modal[open]');
  await modal.getByLabel('Nome').fill(name);
  await modal.getByRole('radio', { name: formatLabel }).check();
  await modal.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  return deckIdOf(page);
}

async function searchInEditor(page, text) {
  const search = page.getByRole('searchbox', { name: 'Buscar cartas' });
  await search.fill(text);
  await waitFor(page, () => !document.querySelector('.catalog-results[aria-busy="true"]'));
}

const addButton = (page, card, zoneLabel) =>
  page.getByRole('button', { name: `Adicionar ${card} em ${zoneLabel}`, exact: true }).first();

// ---------- 1. Fluxo principal (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');

  // Tela inicial: apresentação do Archivist, com o caminho para os decks.
  await page.goto(BASE);
  await page.getByRole('heading', { name: 'Archivist', level: 2 }).waitFor();
  // Apresentação: quatro grupos com todos os recursos, Champions reais do catálogo
  // no topo e links para as seções.
  await page.locator('.intro-cards__card img').first().waitFor({ timeout: 30000 });
  ok(
    'página inicial apresenta o site',
    (await page.locator('.intro-group').count()) === 4 &&
      (await page.locator('.intro-feature').count()) === 18 &&
      (await page.locator('.intro-cards__card img').count()) === 3 &&
      (await page.title()) === 'Archivist',
  );
  // Números contados do catálogo carregado (nada fixo no código).
  const numbers = await page.locator('.intro-numbers__value').allInnerTexts();
  ok(
    'apresentação mostra os números do catálogo',
    numbers.length === 4 && numbers.every((n) => Number(n.replace(/\D/g, '')) > 0),
    numbers.join(' / '),
  );
  ok('sem decks: sem o hub', (await page.locator('.hub__intro').count()) === 0);
  // O índice fica em abas: o contador está no quarto grupo ("Além do deck").
  await page.getByRole('tab', { name: /Além do deck/ }).click();
  await page.getByRole('link', { name: 'Abrir o contador' }).click();
  await page.waitForURL(/#\/counter$/);
  ok('links do índice levam às seções', true);
  await page.goBack();
  await page.locator('.intro-hero').waitFor();
  await page
    .locator('.intro-hero .home__actions')
    .getByRole('button', { name: 'Novo deck' })
    .click();
  const homeDialog = page.locator('dialog.modal[open]');
  ok(
    '"Novo deck" na página inicial abre o diálogo de criação',
    (await homeDialog.locator('input[type=radio]').count()) > 0,
  );
  await page.keyboard.press('Escape');
  await page.locator('.app-nav').getByRole('link', { name: 'Decks', exact: true }).click();
  await page.getByRole('heading', { name: 'Meus decks' }).waitFor();
  ok('aba Decks leva à lista de decks', page.url().endsWith('#/decks'));
  // O título aparece antes de a lista ser lida do IndexedDB: espera o resultado.
  ok(
    'estado vazio da lista',
    await page
      .getByText('Nenhum deck ainda')
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false,
      ),
  );

  await page.getByRole('button', { name: 'Novo deck' }).click();
  const formats = await page
    .locator('dialog.modal[open] input[type=radio]')
    .evaluateAll((els) => els.map((e) => e.value));
  ok(
    'formatos oferecidos vêm do ruleset oficial',
    formats.join() === 'STANDARD,DRAFT,PANTHEON',
    formats.join(),
  );
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Cancelar' }).click();

  const id = await createDeck(page, '  Silvie   Slime ', 'Standard');
  ok('criar deck abre o editor', id.length > 0, id);
  let stored = await storedDeck(page, id);
  ok(
    'deck criado é gravado (nome normalizado, revisão 1)',
    stored?.name === 'Silvie Slime' && stored?.revision === 1,
    JSON.stringify({ name: stored?.name, revision: stored?.revision }),
  );

  const zoneTitles = await page
    .locator('.deck-zone__title')
    .evaluateAll((els) => els.map((e) => e.firstChild.textContent));
  ok(
    'Standard sem zona Pantheon',
    zoneTitles.join() === 'Material Deck,Main Deck,Sideboard,Tokens,Maybeboard',
    zoneTitles.join(),
  );
  const formatSelect = await page.locator('.editor-header select option').allTextContents();
  ok(
    'troca de formato não oferece Pantheon',
    !formatSelect.some((o) => /Pantheon/.test(o)) && formatSelect.length === 2,
    formatSelect.join(' | '),
  );

  // Adicionar pela grade
  await searchInEditor(page, 'Slime Eruption');
  for (let i = 0; i < 4; i++) await addButton(page, 'Slime Eruption', 'Main Deck').click();
  ok('adicionar pela grade (4×)', (await zoneCount(page, 'main')) === 4);
  const badge = await page
    .locator('.card-grid__item', { hasText: 'Slime Eruption' })
    .first()
    .locator('.card-tile__count')
    .textContent();
  ok('grade mostra cópias no deck', badge === '4', badge);

  // Destino "Deck": a zona vem do ruleset oficial (Champion -> Material)
  ok(
    'destino padrão é "Deck" (automático)',
    (await page.getByRole('radio', { name: 'Deck', exact: true }).getAttribute('aria-checked')) ===
      'true',
  );
  await searchInEditor(page, 'Spirit of Fire');
  await addButton(page, 'Spirit of Fire', 'Material Deck').click();
  ok(
    'Champion vai sozinho para o Material Deck',
    (await zoneCount(page, 'material')) === 1 && (await zoneCount(page, 'main')) === 4,
  );
  const spiritMoves = await page
    .getByRole('combobox', { name: 'Mover Spirit of Fire de Material Deck' })
    .locator('option')
    .allTextContents();
  ok(
    'Champion não pode ser movido para o Main Deck',
    !spiritMoves.some((o) => o.includes('Main Deck')) &&
      spiritMoves.some((o) => o.includes('Sideboard')),
    spiritMoves.join(' | '),
  );

  // Trocar a edição (versão alternativa) da carta no deck
  const spiritTile = page.locator('#zone-material ~ .deck-tiles img[alt="Spirit of Fire"]');
  await spiritTile.waitFor();
  const srcBefore = await spiritTile.getAttribute('src');
  await page.getByRole('button', { name: 'Ver detalhes de Spirit of Fire' }).click();
  const detail = page.locator('dialog.card-dialog[open]');
  await detail.waitFor();
  const editionSelect = detail.locator('select.edition-select');
  const selectedInDeck = async () =>
    (await editionSelect.locator('option:checked').textContent()).endsWith('— no deck');
  ok(
    'detalhe pelo deck: menu de edições começa na edição do deck',
    (await editionSelect.locator('option').count()) > 1 &&
      (await selectedInDeck()) &&
      (await detail.locator('.edition-use').count()) === 0,
  );
  const otherEdition = await editionSelect
    .locator('option:not(:checked)')
    .first()
    .getAttribute('value');
  await editionSelect.selectOption(otherEdition);
  await detail.getByRole('button', { name: 'Usar esta edição em Material Deck' }).click();
  stored = await waitStored(page, id, (d) => d.zones.material[0]?.editionId != null);
  const chosenEdition = stored?.zones.material[0]?.editionId;
  ok('edição escolhida é gravada no deck', typeof chosenEdition === 'string', chosenEdition);
  ok(
    'diálogo confirma a edição em uso',
    (await selectedInDeck()) && (await detail.locator('.edition-use').count()) === 0,
  );
  await page.keyboard.press('Escape');
  const srcAfter = await spiritTile.getAttribute('src');
  ok('imagem da carta no deck muda para a edição escolhida', srcAfter !== srcBefore, srcAfter);
  await page.reload();
  await page.locator('.deck-editor').waitFor();
  await spiritTile.waitFor();
  ok(
    'edição escolhida persiste após recarregar',
    (await spiritTile.getAttribute('src')) === srcAfter,
  );
  await page.getByRole('button', { name: 'Ver detalhes de Spirit of Fire' }).click();
  await detail.waitFor();
  ok(
    'ao reabrir, o detalhe começa na edição do deck',
    (await editionSelect.inputValue()) === chosenEdition && (await selectedInDeck()),
  );
  await page.keyboard.press('Escape');

  await searchInEditor(page, 'Fabled Azurite Fatestone');
  await addButton(page, 'Fabled Azurite Fatestone', 'Material Deck').click();
  ok('Regalia vai sozinha para o Material Deck', (await zoneCount(page, 'material')) === 2);
  await page
    .locator('section[aria-labelledby="zone-material"]')
    .getByRole('button', { name: 'Remover uma cópia de Fabled Azurite Fatestone de Material Deck' })
    .click();

  // Token: vai sozinho para a zona Tokens
  await searchInEditor(page, 'Atmos Shield');
  await addButton(page, 'Atmos Shield', 'Tokens').click();
  ok('token vai sozinho para a zona Tokens', (await zoneCount(page, 'tokens')) === 1);
  const tokenMoves = await page
    .getByRole('combobox', { name: 'Mover Atmos Shield de Tokens' })
    .locator('option')
    .allTextContents();
  ok(
    'token não pode ser movido para Main/Material/Sideboard',
    !tokenMoves.some((o) => /Main Deck|Material Deck|Sideboard/.test(o)) &&
      tokenMoves.some((o) => o.includes('Maybeboard')),
    tokenMoves.join(' | '),
  );
  await page.getByRole('radio', { name: 'Sideboard' }).click();
  const blocked = page.getByRole('img', { name: /^Atmos Shield: Pelas regras oficiais/ }).first();
  ok(
    'com destino Sideboard, o token é bloqueado (regra do validador oficial)',
    (await blocked.isVisible()) && (await zoneCount(page, 'sideboard')) === 0,
  );
  await page
    .locator('section[aria-labelledby="zone-tokens"]')
    .getByRole('button', { name: 'Remover uma cópia de Atmos Shield de Tokens' })
    .click();
  await page.getByRole('radio', { name: 'Deck', exact: true }).click();

  // Deck em imagens oficiais, com quantidade
  await waitFor(page, () =>
    [...document.querySelectorAll('.deck-tiles img.card-image')].every(
      (i) => i.complete && i.naturalWidth > 0,
    ),
  );
  const tiles = await page.$$eval('.deck-tiles .deck-tile', (els) =>
    els.map((el) => ({
      alt: el.querySelector('img')?.alt,
      host: new URL(el.querySelector('img')?.currentSrc ?? 'http://x').host,
      w: el.querySelector('img')?.naturalWidth,
      qty: el.querySelector('.deck-tile__qty')?.textContent,
      copies: el.getAttribute('data-copies'),
    })),
  );
  ok(
    'deck exibido com imagens oficiais e quantidades',
    tiles.length === 2 &&
      tiles.every((t) => t.host === 'api.gatcg.com' && t.w === 500) &&
      tiles.some((t) => t.alt === 'Slime Eruption' && t.qty === '4' && t.copies === '4'),
    JSON.stringify(tiles),
  );

  // Adicionar pelo diálogo de detalhe
  await searchInEditor(page, 'Lost in Thought');
  await page
    .locator('.card-tile', { hasText: /^Lost in Thought$/ })
    .first()
    .click();
  const dialog = page.locator('dialog.card-dialog[open]');
  await dialog.getByRole('button', { name: 'Adicionar em Main Deck' }).click();
  await dialog.getByRole('button', { name: 'Adicionar em Main Deck' }).click();
  const inDialog = await dialog.locator('.card-detail__add .muted').textContent();
  await page.keyboard.press('Escape');
  ok('adicionar pelo diálogo de detalhe', (await zoneCount(page, 'main')) === 6, inDialog);

  // Validação pelo ruleset oficial
  const validation = page.locator('.deck-summary');
  const issuesText = (await validation.locator('.validation__issues').textContent()) ?? '';
  ok(
    'painel de validação: inválido, com regra e cartas',
    (await validation.locator('.validation__status').textContent()) ===
      '✕Deck inválido para Standard' &&
      issuesText.includes('Main Deck tem 6 cartas; deve ter ao menos 60.') &&
      issuesText.includes('Lost in Thought está banida neste formato.') &&
      issuesText.includes(
        'Material Deck precisa de ao menos 1 carta do tipo Champion, da classe Spirit, de nível 0',
      ) === false,
    issuesText.slice(0, 300),
  );
  const bannedTile = page.locator('#zone-main ~ .deck-tiles .deck-tile', { hasText: 'banida' });
  // A imagem só carrega perto da tela (CardImage): traz o cartão à vista antes de ler.
  await bannedTile.scrollIntoViewIfNeeded();
  ok(
    'carta banida marcada no deck',
    (await bannedTile.locator('img').getAttribute('alt')) === 'Lost in Thought',
  );

  // Quantidades
  const main = page.locator('section[aria-labelledby="zone-main"]');
  await main
    .getByRole('button', { name: 'Adicionar uma cópia de Lost in Thought em Main Deck' })
    .click();
  await main
    .getByRole('button', { name: 'Remover uma cópia de Slime Eruption de Main Deck' })
    .click();
  ok('aumentar e diminuir quantidades', (await zoneCount(page, 'main')) === 6);

  // Mover
  await page
    .getByRole('combobox', { name: 'Mover Slime Eruption de Main Deck' })
    .selectOption('sideboard:1');
  ok(
    'mover 1 cópia para o Sideboard',
    (await zoneCount(page, 'main')) === 5 && (await zoneCount(page, 'sideboard')) === 1,
  );
  await page
    .getByRole('combobox', { name: 'Mover Lost in Thought de Main Deck' })
    .selectOption('maybeboard:all');
  ok(
    'mover todas para o Maybeboard',
    (await zoneCount(page, 'main')) === 2 && (await zoneCount(page, 'maybeboard')) === 3,
  );
  await page
    .getByRole('combobox', { name: 'Mover Slime Eruption de Sideboard' })
    .selectOption('main:all');
  ok(
    'mover de volta soma no destino',
    (await zoneCount(page, 'main')) === 3 && (await zoneCount(page, 'sideboard')) === 0,
  );

  // Visualização em lista e remover
  await page.getByRole('radio', { name: 'Lista' }).click();
  ok('alternar para lista', (await page.locator('.deck-entries .deck-entry').count()) === 3);
  await page.getByRole('button', { name: 'Remover Lost in Thought de Maybeboard' }).click();
  ok('remover carta', (await zoneCount(page, 'maybeboard')) === 0);
  await page.getByRole('radio', { name: 'Imagens' }).click();

  // Renomear no cabeçalho e trocar formato
  const nameInput = page.getByLabel('Nome do deck');
  await nameInput.fill('Silvie Slime v2');
  await nameInput.press('Enter');
  await page.locator('.editor-header select').selectOption('DRAFT');

  // Notas
  await page.getByLabel('Notas').fill('Testar contra Lorraine');
  await page.getByLabel('Notas').blur();

  stored = await waitStored(
    page,
    id,
    (d) => d.notes === 'Testar contra Lorraine' && d.format === 'DRAFT',
  );
  ok(
    'salvamento automático grava o estado completo',
    stored?.name === 'Silvie Slime v2' &&
      count(stored, 'main') === 3 &&
      count(stored, 'material') === 1 &&
      stored.format === 'DRAFT',
    `rev ${stored?.revision}, main ${count(stored, 'main')}, material ${count(stored, 'material')}`,
  );
  await page.locator('.save-indicator', { hasText: 'Salvo' }).waitFor();
  ok('indicador mostra "Salvo"', true);
  await page.screenshot({ path: `${SHOTS}deck-editor.png` });

  // Reabrir
  await page.reload();
  await page.locator('.deck-editor').waitFor();
  ok(
    'deck recuperado ao recarregar',
    (await zoneCount(page, 'main')) === 3 &&
      (await zoneCount(page, 'material')) === 1 &&
      (await page.getByLabel('Nome do deck').inputValue()) === 'Silvie Slime v2',
  );
  const entryNames = await page
    .locator('.deck-tiles .card-image')
    .evaluateAll((els) => els.map((e) => e.getAttribute('alt') ?? e.getAttribute('aria-label')));
  ok(
    'imagens do deck após recarregar',
    entryNames.includes('Slime Eruption') && entryNames.includes('Spirit of Fire'),
    entryNames.join(' | '),
  );

  // Editor: duplicar e excluir pelo menu "Mais".
  {
    const originalId = deckIdOf(page);
    const more = () => page.getByRole('button', { name: 'Mais ações do deck' }).click();
    await more();
    await page.locator('.more-menu__panel').getByRole('button', { name: 'Duplicar' }).click();
    await waitFor(page, (id) => !location.hash.includes(encodeURIComponent(id)), originalId);
    await page.locator('.deck-tiles').first().waitFor();
    // A rota muda antes de o editor trocar de deck: espera o nome da cópia aparecer.
    await waitFor(
      page,
      () => document.querySelector('.deck-name-input')?.value === 'Silvie Slime v2 (cópia)',
    );
    const copyId = deckIdOf(page);
    ok(
      'editor: "Duplicar" abre a cópia com as mesmas cartas',
      copyId !== originalId &&
        (await page.getByLabel('Nome do deck').inputValue()) === 'Silvie Slime v2 (cópia)' &&
        (await zoneCount(page, 'main')) === 3 &&
        (await zoneCount(page, 'material')) === 1,
    );
    // Alteração ainda não gravada logo antes de excluir: não pode recriar o deck.
    await page
      .getByRole('button', { name: 'Adicionar uma cópia de Slime Eruption em Main Deck' })
      .first()
      .click({ force: true });
    await more();
    await page.locator('.more-menu__panel').getByRole('button', { name: 'Excluir' }).click();
    // Sem confirmação: volta à lista com o deck já escondido e o aviso com "Desfazer".
    await page.getByRole('heading', { name: 'Meus decks' }).waitFor();
    const deletedToast = page.locator('.edit-toast', { hasText: 'excluído' });
    ok(
      'editor: "Excluir" volta à lista com o deck escondido e o aviso com Desfazer',
      (await deletedToast.isVisible()) &&
        (await deletedToast.getByRole('button', { name: 'Desfazer' }).isVisible()) &&
        (await page.locator('.deck-card').count()) === 1,
    );
    // Fechar o aviso grava a exclusão.
    await deletedToast.getByRole('button', { name: 'Fechar aviso' }).click();
    await page.waitForTimeout(1500); // mais que o atraso do salvamento automático
    ok(
      'editor: fechar o aviso apaga o deck de verdade',
      (await storedDeck(page, copyId)) === null &&
        (await page.locator('.deck-card').count()) === 1 &&
        (await storedDeck(page, originalId)) !== null,
    );
  }

  // Página inicial com decks salvos: o hub (sem a apresentação), com o deck recente.
  await page
    .getByRole('link', { name: /Archivist/ })
    .first()
    .click();
  await page.locator('.hub-card').first().waitFor();
  ok(
    'com decks: a página inicial vira o hub, com o deck recente',
    (await page.locator('.intro-feature').count()) === 0 &&
      (await page.locator('.hub-card', { hasText: 'Silvie Slime v2' }).count()) === 1 &&
      (await page.locator('#hub-wantlists').count()) === 1 &&
      (await page.locator('#hub-tierlists').count()) === 1,
  );
  await page.locator('.hub-card', { hasText: 'Silvie Slime v2' }).locator('a').click();
  await page.waitForURL(/#\/decks\/.+/);
  ok('o cartão do hub abre o deck', true);

  // Lista: duplicar, renomear, excluir
  await page.locator('.app-nav').getByRole('link', { name: 'Decks', exact: true }).click();
  await page.getByRole('heading', { name: 'Meus decks' }).waitFor();
  const card = page.locator('.deck-card', { hasText: 'Silvie Slime v2' });
  const countsText = await card.locator('.zone-counts').textContent();
  ok(
    'lista mostra contagens por zona',
    /Main Deck3/.test(countsText) && /Material Deck1/.test(countsText),
    countsText,
  );
  await card.getByRole('button', { name: 'Duplicar' }).click();
  await page.locator('.deck-card', { hasText: 'Silvie Slime v2 (cópia)' }).waitFor();
  ok('duplicar deck', (await page.locator('.deck-card').count()) === 2);
  const copy = page.locator('.deck-card', { hasText: 'Silvie Slime v2 (cópia)' });
  ok('cópia mantém as cartas', /Main Deck3/.test(await copy.locator('.zone-counts').textContent()));
  await copy.getByRole('button', { name: 'Renomear' }).click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('Cópia renomeada');
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Salvar' }).click();
  await page.locator('.deck-card', { hasText: 'Cópia renomeada' }).waitFor();
  ok('renomear pela lista', true);

  // Favoritos: marcar sobe o deck para o topo, filtra e persiste.
  const original = page.locator('.deck-card', { hasText: 'Silvie Slime v2' });
  const star = original.getByRole('button', { name: 'Favorito: Silvie Slime v2' });
  ok('favorito desmarcado por padrão', (await star.getAttribute('aria-pressed')) === 'false');
  await star.click();
  await waitFor(
    page,
    () =>
      document.querySelector('.deck-card .favorite-toggle')?.getAttribute('aria-pressed') ===
      'true',
  );
  ok(
    'favorito vai para o topo da lista',
    (await page.locator('.deck-card__name').first().textContent()) === 'Silvie Slime v2',
  );
  await page.getByRole('radio', { name: '★ Favoritos (1)' }).click();
  ok('filtro só favoritos', (await page.locator('.deck-card').count()) === 1);
  await page.reload();
  await page.locator('.deck-card').first().waitFor();
  ok(
    'favorito persiste após recarregar',
    (await page
      .getByRole('button', { name: 'Favorito: Silvie Slime v2' })
      .getAttribute('aria-pressed')) === 'true' && (await page.locator('.deck-card').count()) === 2,
  );
  await page.screenshot({ path: `${SHOTS}deck-list.png` });
  const deleteCopy = () =>
    page
      .locator('.deck-card', { hasText: 'Cópia renomeada' })
      .getByRole('button', { name: 'Excluir' })
      .click();
  // Excluir some na hora, com "Desfazer" no aviso.
  await deleteCopy();
  await waitFor(page, () => document.querySelectorAll('.deck-card').length === 1);
  const listToast = page.locator('.edit-toast', { hasText: 'excluído' });
  await listToast.getByRole('button', { name: 'Desfazer' }).click();
  await waitFor(page, () => document.querySelectorAll('.deck-card').length === 2);
  ok('excluir: "Desfazer" traz o deck de volta', (await page.locator('.deck-card').count()) === 2);
  await deleteCopy();
  await waitFor(page, () => document.querySelectorAll('.deck-card').length === 1);
  await listToast.getByRole('button', { name: 'Fechar aviso' }).click();
  // A exclusão é gravada ao fechar o aviso (assíncrona): espera chegar ao banco antes de
  // recarregar, senão o recarregamento pode chegar antes (visto na CI, mais lenta).
  const storedCount = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('ga-deckbuilder-user');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const req = open.result.transaction('decks').objectStore('decks').count();
            req.onsuccess = () => {
              open.result.close();
              resolve(req.result);
            };
          };
        }),
    );
  for (let i = 0; i < 50 && (await storedCount()) !== 1; i++) await page.waitForTimeout(100);
  await page.reload();
  await page.locator('.deck-card').first().waitFor();
  ok(
    'excluir: fechar o aviso apaga de verdade (continua fora após recarregar)',
    (await page.locator('.deck-card').count()) === 1,
  );
  const renameEmpty = page.locator('.deck-card').first();
  await renameEmpty.getByRole('button', { name: 'Renomear' }).click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill('   ');
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Salvar' }).click();
  ok(
    'nome vazio é recusado',
    (await page.locator('dialog.modal[open] .alert').textContent())?.includes('obrigatório') ??
      false,
  );
  await page.keyboard.press('Escape');

  // Pantheon
  const pid = await createDeck(page, 'Boons', 'Pantheon');
  const pZones = await page
    .locator('.deck-zone__title')
    .evaluateAll((els) => els.map((e) => e.firstChild.textContent));
  ok('deck Pantheon tem a zona Pantheon', pZones.includes('Pantheon'), pZones.join());
  ok(
    'formato Pantheon não pode ser trocado',
    await page.locator('.editor-header select').isDisabled(),
  );
  await searchInEditor(page, 'Lesser Boon of Agni');
  await addButton(page, 'Lesser Boon of Agni', 'Pantheon').click();
  ok('Boon vai sozinho para a zona Pantheon', (await zoneCount(page, 'pantheon')) === 1);
  await waitStored(page, pid, (d) => count(d, 'pantheon') === 1);

  // Sem catálogo: decks continuam utilizáveis com nameSnapshot
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.deleteDatabase('ga-deckbuilder-cache');
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      }),
  );
  await page.route('**/api/**', (r) => r.abort('connectionrefused'));
  await page.goto(`${BASE}#/decks/${encodeURIComponent(id)}`);
  await page.reload();
  await page.locator('.deck-editor').waitFor();
  await page.getByText('Catálogo indisponível').first().waitFor({ timeout: 15000 });
  const offlineText = await page.locator('.deck-view').textContent();
  ok(
    'sem catálogo: nomes pelo nameSnapshot',
    offlineText.includes('Slime Eruption') && offlineText.includes('Spirit of Fire'),
  );
  ok(
    'sem catálogo: aviso de adição indisponível',
    await page.getByText('Sem o catálogo não é possível adicionar cartas').isVisible(),
  );
  await page
    .locator('section[aria-labelledby="zone-main"]')
    .getByRole('button', { name: /^Adicionar uma cópia de Slime Eruption/ })
    .click();
  stored = await waitStored(page, id, (d) => count(d, 'main') === 4);
  ok('sem catálogo: edição e salvamento funcionam', count(stored, 'main') === 4);
  const formatsOffline = await page.locator('.editor-header select option').count();
  ok('sem catálogo: formatos de reserva disponíveis', formatsOffline === 2, String(formatsOffline));
  await page.screenshot({ path: `${SHOTS}deck-offline.png` });
  await page.unroute('**/api/**');
  await page.reload();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });

  // Deck antigo com Champion no Main (salvo antes da regra): marcado e corrigível
  await page.evaluate(
    (deckId) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('ga-deckbuilder-user');
        open.onsuccess = () => {
          const tx = open.result.transaction('decks', 'readwrite');
          const store = tx.objectStore('decks');
          const get = store.get(deckId);
          get.onsuccess = () => {
            const deck = get.result;
            deck.zones.main.push({
              cardId: 'LMyKyVC2O9',
              quantity: 1,
              nameSnapshot: 'Spirit of Fire',
              editionId: null,
            });
            store.put(deck);
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    id,
  );
  await page.reload();
  await page.locator('.deck-tiles').first().waitFor();
  const misplaced = page
    .locator('section[aria-labelledby="zone-main"] .deck-tile', { hasText: 'zona incorreta' })
    .first();
  await misplaced.waitFor({ timeout: 15000 }).catch(() => {});
  ok('carta em zona proibida é marcada', await misplaced.isVisible());
  await page.screenshot({ path: `${SHOTS}deck-misplaced.png` });
  await page
    .locator('section[aria-labelledby="zone-main"]')
    .getByRole('button', { name: 'Remover uma cópia de Spirit of Fire de Main Deck' })
    .click();
  stored = await waitStored(page, id, (d) => d.zones.main.length === 1);
  ok('e pode ser corrigida', stored.zones.main.length === 1 && count(stored, 'main') === 4);

  // Falha de gravação: alterações mantidas, nova tentativa, aviso ao fechar
  await page.evaluate(() => {
    window.__put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('cota simulada', 'QuotaExceededError');
    };
  });
  await page
    .locator('section[aria-labelledby="zone-main"]')
    .getByRole('button', { name: /^Adicionar uma cópia de Slime Eruption/ })
    .click();
  await page.locator('.save-indicator', { hasText: 'Não foi possível salvar' }).waitFor();
  const failText = await page.locator('.save-indicator').textContent();
  ok(
    'falha de gravação é exibida',
    /armazenamento do navegador esgotado/.test(failText),
    failText.slice(0, 120),
  );
  let beforeUnload = false;
  page.once('dialog', async (d) => {
    beforeUnload = d.type() === 'beforeunload';
    await d.dismiss();
  });
  await page.close({ runBeforeUnload: true }).catch(() => {});
  await page.waitForTimeout(500);
  ok('aviso ao fechar com alterações não salvas', beforeUnload);

  const page2 = await ctx.newPage();
  const errors2 = collectErrors(page2, 'desktop-2');
  await page2.goto(`${BASE}#/decks/${encodeURIComponent(id)}`);
  await page2.locator('.deck-editor').waitFor();
  await page2.evaluate(() => {
    window.__put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('cota simulada', 'QuotaExceededError');
    };
  });
  await page2
    .locator('section[aria-labelledby="zone-main"]')
    .getByRole('button', { name: /^Adicionar uma cópia de Slime Eruption/ })
    .click();
  await page2.locator('.save-indicator', { hasText: 'Não foi possível salvar' }).waitFor();
  await page2.evaluate(() => {
    IDBObjectStore.prototype.put = window.__put;
  });
  await page2.getByRole('button', { name: 'Tentar agora' }).click();
  stored = await waitStored(page2, id, (d) => count(d, 'main') === 5);
  ok('após a falha, "Tentar agora" grava as alterações mantidas', count(stored, 'main') === 5);

  // Duas abas: atualização automática e conflito
  const tabB = await ctx.newPage();
  const errorsB = collectErrors(tabB, 'aba-B');
  await tabB.goto(`${BASE}#/decks/${encodeURIComponent(id)}`);
  await tabB.locator('.deck-editor').waitFor();
  await page2
    .locator('section[aria-labelledby="zone-main"]')
    .getByRole('button', { name: /^Remover uma cópia de Slime Eruption/ })
    .click();
  await waitStored(page2, id, (d) => count(d, 'main') === 4);
  await waitFor(
    tabB,
    () => document.querySelector('#zone-main .deck-zone__count')?.textContent === '4',
    null,
    { timeout: 5000 },
  ).catch(() => {});
  ok('outra aba sem alterações atualiza sozinha', (await zoneCount(tabB, 'main')) === 4);

  // Conflito: B tem alteração pendente (gravação falhando) enquanto A grava.
  await tabB.evaluate(() => {
    window.__put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('cota simulada', 'QuotaExceededError');
    };
  });
  await tabB
    .locator('section[aria-labelledby="zone-main"]')
    .getByRole('button', { name: /^Adicionar uma cópia de Slime Eruption/ })
    .click();
  await tabB.locator('.save-indicator', { hasText: 'Não foi possível salvar' }).waitFor();
  await page2
    .locator('section[aria-labelledby="zone-material"]')
    .getByRole('button', { name: /^Adicionar uma cópia de Spirit of Fire/ })
    .click();
  await waitStored(page2, id, (d) => count(d, 'material') === 2);
  await tabB.evaluate(() => {
    IDBObjectStore.prototype.put = window.__put;
  });
  await tabB.getByRole('button', { name: 'Tentar agora' }).click();
  await tabB
    .locator('.save-indicator', { hasText: 'outra aba' })
    .waitFor({ timeout: 5000 })
    .catch(() => {});
  const conflictText = await tabB.locator('.save-indicator').textContent();
  ok(
    'conflito entre abas é detectado, sem sobrescrever',
    /outra aba/.test(conflictText) && count(await storedDeck(tabB, id), 'material') === 2,
    conflictText.slice(0, 100),
  );
  await tabB.screenshot({ path: `${SHOTS}deck-conflict.png` });
  await tabB.getByRole('button', { name: 'manter as alterações desta aba' }).click();
  stored = await waitStored(tabB, id, (d) => count(d, 'main') === 5);
  ok(
    '"manter as alterações desta aba" grava por cima',
    count(stored, 'main') === 5 && count(stored, 'material') === 1,
    `main ${count(stored, 'main')}, material ${count(stored, 'material')}`,
  );
  await waitFor(
    page2,
    () => document.querySelector('#zone-main .deck-zone__count')?.textContent === '5',
    null,
    { timeout: 5000 },
  ).catch(() => {});
  ok('a outra aba recebe a versão gravada', (await zoneCount(page2, 'main')) === 5);

  const relevant = [...errors, ...errors2, ...errorsB].filter(
    (e) => !/api\/catalog|ERR_CONNECTION_REFUSED|ERR_FAILED/.test(e),
  );
  ok('sem erros inesperados de console', relevant.length === 0, relevant.slice(0, 4).join(' || '));
  await ctx.close();
}

// ---------- 2. Celular ----------
for (const vp of [
  { width: 360, height: 740, name: 'mobile-360' },
  { width: 768, height: 1024, name: 'tablet-768' },
]) {
  const ctx = await browser.newContext({
    viewport: vp,
    isMobile: vp.width < 700,
    hasTouch: vp.width < 700,
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, vp.name);
  const id = await createDeck(
    page,
    'Um nome de deck bem comprido para testar quebras de linha',
    'Standard',
  );
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  let o = await horizontalOverflow(page);
  ok(
    `${vp.name}: editor (busca) sem rolagem horizontal`,
    o.scrollWidth <= o.width,
    `${o.scrollWidth}/${o.width} ${o.offenders.join(', ')}`,
  );
  ok(
    `${vp.name}: abas Buscar/Deck visíveis`,
    await page.getByRole('tab', { name: /Deck/ }).isVisible(),
  );
  await searchInEditor(page, 'Slime Eruption');
  await addButton(page, 'Slime Eruption', 'Main Deck').click();
  await page.screenshot({ path: `${SHOTS}${vp.name}-editor-search.png` });
  await page.getByRole('tab', { name: /Deck/ }).click();
  ok(
    `${vp.name}: aba Deck mostra a lista`,
    (await page.locator('#zone-main .deck-zone__count').isVisible()) &&
      (await zoneCount(page, 'main')) === 1,
  );
  const controls = await page
    .locator('.deck-tile .deck-tile__controls')
    .first()
    .evaluate((el) => ({
      opacity: getComputedStyle(el).opacity,
      position: getComputedStyle(el).position,
    }));
  ok(
    `${vp.name}: controles da carta visíveis sem passar o cursor`,
    vp.width >= 700 ? true : controls.opacity === '1' && controls.position === 'static',
    JSON.stringify(controls),
  );
  o = await horizontalOverflow(page);
  ok(
    `${vp.name}: editor (deck) sem rolagem horizontal`,
    o.scrollWidth <= o.width,
    `${o.scrollWidth}/${o.width} ${o.offenders.join(', ')}`,
  );
  await page.screenshot({ path: `${SHOTS}${vp.name}-editor-deck.png` });
  await waitStored(page, id, (d) => count(d, 'main') === 1);
  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-card').first().waitFor();
  o = await horizontalOverflow(page);
  ok(
    `${vp.name}: lista sem rolagem horizontal`,
    o.scrollWidth <= o.width,
    `${o.scrollWidth}/${o.width} ${o.offenders.join(', ')}`,
  );
  await page.getByRole('button', { name: 'Novo deck' }).click();
  o = await horizontalOverflow(page);
  ok(`${vp.name}: modal sem rolagem horizontal`, o.scrollWidth <= o.width);
  await page.screenshot({ path: `${SHOTS}${vp.name}-new-deck.png` });
  ok(`${vp.name}: sem erros de console`, errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
