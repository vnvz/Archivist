// Conforto de uso (Fase 11): desfazer/refazer no editor, aviso após adicionar/remover,
// cabeçalho enxuto no celular, atalhos de teclado, título da aba e primeiros passos.
// Requer o app em execução. Uso: bun run e2e:comfort
import {
  BASE,
  collectErrors,
  createReport,
  editorAction,
  horizontalOverflow,
  launchBrowser,
  SHOTS,
  zoneCount,
} from './lib.mjs';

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

// ---------- Desktop: Exportar em destaque; as demais ações do deck no menu "Mais" ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  await importDeck(page, DECK, 'Desktop sem menu');
  const desktopMenu = await page
    .locator('main .more-menu__panel :is(a, button)') // painel fechado: getByRole ignoraria
    .evaluateAll((els) => els.map((e) => e.textContent));
  ok(
    'desktop: menu "Mais" com Importar, Versões, Para a wantlist, Imprimir proxies, Duplicar e Excluir',
    desktopMenu.join('|') === 'Importar|Versões|Para a wantlist|Imprimir proxies|Duplicar|Excluir',
    desktopMenu.join('|'),
  );
  ok(
    'desktop: Exportar à vista e em destaque (botão principal)',
    await page.locator('.editor-header__export').isVisible(),
  );
  ok(
    'desktop: Versões fica no menu',
    !(await page.getByRole('button', { name: 'Versões' }).isVisible()),
  );
  await page.locator('.catalog-status--ok').waitFor({ timeout: 30000 });
  ok(
    'desktop: status do catálogo em dia mostra só o ponto (texto no balão)',
    ((await page.locator('.catalog-status__full').boundingBox())?.width ?? 0) <= 1 &&
      ((await page.locator('.catalog-status').getAttribute('title')) ?? '').includes(
        'atualizado em',
      ),
  );
  await ctx.close();
}

// ---------- Celular: cabeçalho enxuto e menu "Mais" ----------
for (const width of [360, 390]) {
  const ctx = await browser.newContext({
    viewport: { width, height: 760 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const errors = collectErrors(page, `celular ${width}`);
  await page.goto(BASE);
  await page.locator('.catalog-status--ok').waitFor({ timeout: 30000 });
  const header = await page.locator('.app-header').boundingBox();
  ok(`${width}: cabeçalho em até 120 px de altura`, header.height <= 120, `${header.height} px`);
  // Catálogo em dia: só o ponto verde no celular (resumo no title), para a navegação caber.
  ok(
    `${width}: status em dia mostra o ponto, com o resumo no title`,
    (await page.locator('.catalog-status .dot--ok').isVisible()) &&
      !(await page.locator('.catalog-status__short').isVisible()) &&
      /atualizado em/.test(
        (await page.locator('.catalog-status__short').getAttribute('title')) ?? '',
      ),
  );
  // Navegação: barra de abas fixa no rodapé (cápsula), com os cinco links lado a lado e à vista
  // (Decks, Catálogo, Wantlists, Torneios e o Contador, que só aparece no celular). Tierlists
  // fica fora da barra do celular (Torneios ocupa o lugar; decisão de 2026-11-27).
  const tabBar = await page.locator('.app-nav').evaluate((nav) => {
    const r = nav.getBoundingClientRect();
    const visible = [...nav.querySelectorAll('.app-nav__link')].filter(
      (a) => getComputedStyle(a).display !== 'none',
    );
    const links = visible.map((a) => a.getBoundingClientRect());
    return {
      position: getComputedStyle(nav).position,
      gapToBottom: Math.round(innerHeight - r.bottom),
      inside: r.left >= 0 && r.right <= innerWidth,
      links: links.length,
      sideBySide: links.every((l, i) => i === 0 || l.left >= links[i - 1].right - 1),
      icons: visible.filter((a) => a.querySelector('.app-nav__icon svg')).length,
      names: visible.map((a) => a.textContent.trim()),
    };
  });
  ok(
    `${width}: navegação em barra de abas no rodapé`,
    tabBar.position === 'fixed' &&
      tabBar.gapToBottom >= 0 &&
      tabBar.gapToBottom <= 32 &&
      tabBar.inside &&
      tabBar.links === 5 &&
      tabBar.sideBySide &&
      tabBar.icons === 5 &&
      tabBar.names.some((n) => n.includes('Torneios')) &&
      !tabBar.names.some((n) => n.includes('Tierlists')),
    JSON.stringify(tabBar),
  );
  ok(
    `${width}: texto completo do status continua para o leitor de tela`,
    (await page.locator('.catalog-status__full').textContent())?.includes('atualizado em') ?? false,
  );
  const o = await horizontalOverflow(page);
  ok(`${width}: lista sem rolagem horizontal`, o.scrollWidth <= o.width, o.offenders.join(', '));

  await importDeck(page, DECK, `Celular ${width}`);
  const toggle = page.getByRole('button', { name: 'Mais ações do deck' });
  ok(
    `${width}: Versões fica no menu (não à vista)`,
    !(await page.getByRole('button', { name: 'Versões' }).isVisible()),
  );
  ok(`${width}: menu começa fechado`, (await toggle.getAttribute('aria-expanded')) === 'false');
  const format = await page
    .locator('.editor-header select')
    .evaluate((s) => s.selectedOptions[0].text);
  ok(`${width}: formato mostra só o nome`, format === 'Standard', format);
  const bar = await page.locator('.editor-header').boundingBox();
  ok(`${width}: barra do editor em até 3 linhas (≤ 160 px)`, bar.height <= 160, `${bar.height} px`);
  const o2 = await horizontalOverflow(page);
  ok(
    `${width}: editor sem rolagem horizontal`,
    o2.scrollWidth <= o2.width,
    o2.offenders.join(', '),
  );

  await toggle.click();
  const panel = page.locator('main .more-menu__panel');
  // O menu fecha com uma animação curta (80 ms): espera ele sumir, sem exigir que seja instantâneo.
  const closes = () =>
    panel.waitFor({ state: 'hidden', timeout: 1000 }).then(
      () => true,
      () => false,
    );
  ok(`${width}: menu abre`, (await toggle.getAttribute('aria-expanded')) === 'true');
  ok(
    `${width}: menu tem Exportar, Importar, Versões, Duplicar e Excluir`,
    (await panel.getByRole('link', { name: 'Importar' }).isVisible()) &&
      (await panel.getByRole('button', { name: 'Versões' }).isVisible()) &&
      (await panel.getByRole('button', { name: 'Exportar' }).isVisible()) &&
      (await panel.getByRole('button', { name: 'Duplicar' }).isVisible()) &&
      (await panel.getByRole('button', { name: 'Excluir' }).isVisible()),
  );
  await page.screenshot({ path: `${SHOTS}comfort-${width}-menu.png` });
  const o3 = await horizontalOverflow(page);
  ok(
    `${width}: menu aberto sem rolagem horizontal`,
    o3.scrollWidth <= o3.width,
    o3.offenders.join(', '),
  );
  await page.keyboard.press('Escape');
  ok(`${width}: Esc fecha o menu`, await closes());
  ok(
    `${width}: foco volta para o botão do menu`,
    await toggle.evaluate((b) => b === document.activeElement),
  );
  await toggle.click();
  await page.locator('.editor-tabs').click({ position: { x: 5, y: 5 } });
  ok(`${width}: clique fora fecha o menu`, await closes());
  await editorAction(page, 'Versões');
  const dialog = page.locator('dialog.modal[open]');
  await dialog.waitFor({ timeout: 3000 }).catch(() => {});
  ok(
    `${width}: escolher Versões abre o diálogo e fecha o menu`,
    (await dialog.count()) === 1 && (await closes()),
  );
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await page.screenshot({ path: `${SHOTS}comfort-${width}-editor.png` });
  ok(`${width}: sem erros de console`, errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

// ---------- Título da aba e atalhos de teclado ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'atalhos');
  const APP = 'Archivist';
  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-list').waitFor({ timeout: 30000 });
  ok('título: lista de decks', (await page.title()) === `Meus decks · ${APP}`, await page.title());
  await page.goto(`${BASE}#/catalog`);
  const search = page.getByRole('searchbox');
  await search.waitFor({ timeout: 30000 });
  ok('título: catálogo', (await page.title()) === `Catálogo · ${APP}`, await page.title());

  // "/" foca a busca; a dica some com o foco; Esc limpa.
  const hint = page.locator('.search-shortcut');
  ok('dica do atalho "/" à vista no campo vazio', await hint.isVisible());
  await page.locator('.results-header').click();
  await page.keyboard.press('/');
  ok('"/" foca a busca', await search.evaluate((e) => e === document.activeElement));
  ok('"/" não é digitado na busca', (await search.inputValue()) === '');
  ok('dica some com o campo focado', await hint.isHidden());
  await page.keyboard.type('slime');
  await page.locator('.card-tile').first().waitFor();
  await page.keyboard.press('Escape');
  ok('Esc limpa a busca', (await search.inputValue()) === '');
  await page.keyboard.type('a/b');
  ok('"/" dentro da busca é digitado normalmente', (await search.inputValue()) === 'a/b');
  await page.keyboard.press('Escape');

  // Com um diálogo aberto, "/" não mexe na busca.
  await page.locator('.card-tile').first().click();
  await page.locator('dialog[open]').waitFor();
  await page.keyboard.press('/');
  ok(
    'com diálogo aberto, "/" não foca a busca',
    !(await search.evaluate((e) => e === document.activeElement)),
  );
  await page.keyboard.press('Escape');

  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor();
  ok(
    'título: importação',
    (await page.title()) === `Importar decklist · ${APP}`,
    await page.title(),
  );
  await importDeck(page, DECK, 'Título do deck');
  ok(
    'título: editor mostra o nome do deck',
    (await page.title()) === `Título do deck · ${APP}`,
    await page.title(),
  );
  const name = page.getByLabel('Nome do deck');
  await name.fill('Nome novo');
  await name.press('Enter');
  await page.waitForTimeout(200);
  ok(
    'título acompanha a troca de nome',
    (await page.title()) === `Nome novo · ${APP}`,
    await page.title(),
  );

  // No editor, "/" também leva à busca de cartas.
  await page.locator('.deck-zone__title').first().click();
  await page.keyboard.press('/');
  ok(
    'editor: "/" foca a busca de cartas',
    await page.getByRole('searchbox').evaluate((e) => e === document.activeElement),
  );
  await page.locator('a', { hasText: 'Meus decks' }).first().click();
  await page.locator('.deck-list').waitFor();
  ok(
    'título volta ao sair do editor',
    (await page.title()) === `Meus decks · ${APP}`,
    await page.title(),
  );
  ok('atalhos: sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

// ---------- Primeiros passos ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'primeiros passos');
  await page.goto(`${BASE}#/decks`);
  const welcome = page.locator('.welcome');
  await welcome.waitFor({ timeout: 30000 });
  ok(
    'lista vazia: boas-vindas com título',
    (await welcome.getByRole('heading').textContent())?.startsWith('Nenhum deck ainda') ?? false,
  );
  await welcome.getByRole('link', { name: /Importar decklist/ }).click();
  ok('boas-vindas: "Importar decklist" abre a importação', page.url().endsWith('#/import'));
  await page.goBack();
  await welcome.getByRole('link', { name: 'Ver o catálogo de cartas' }).click();
  ok('boas-vindas: link leva ao catálogo', page.url().endsWith('#/catalog'));
  await page.goBack();
  await welcome.getByRole('button', { name: /Começar do zero/ }).click();
  const dialog = page.locator('dialog.modal[open]');
  await dialog.waitFor();
  ok(
    'novo deck: campo de nome sugere "Deck sem nome"',
    (await dialog.getByLabel('Nome').getAttribute('placeholder')) === 'Deck sem nome',
  );
  await dialog.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  ok(
    'novo deck sem nome é criado como "Deck sem nome"',
    (await page.getByLabel('Nome do deck').inputValue()) === 'Deck sem nome',
  );

  // Editor vazio: explica como começar; some com a primeira carta.
  const empty = page.locator('.empty-deck');
  ok('deck vazio: explica como adicionar cartas', await empty.isVisible());
  ok(
    'deck vazio: aviso vem antes da validação',
    await page.evaluate(() => {
      const e = document.querySelector('.empty-deck');
      const v = document.querySelector('.editor-deck .deck-summary');
      return !!e && !!v && !!(e.compareDocumentPosition(v) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  );

  // Dica de "Deck": no balão do (i), escondida por padrão.
  const hint = page.locator('.deck-toolbar__help');
  const bubble = hint.locator('.points-tip__bubble');
  ok('dica das zonas começa escondida', !(await bubble.isVisible()));
  await hint.getByRole('button', { name: 'Para onde vai cada carta?' }).click();
  ok(
    'dica das zonas abre ao clicar',
    (await bubble.isVisible()) && /Material Deck/.test(await bubble.innerText()),
  );

  await page.locator('button.card-tile__add').first().click({ timeout: 30000 });
  await empty.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  ok('deck vazio: aviso some ao adicionar a primeira carta', (await empty.count()) === 0);
  await page.locator('a', { hasText: 'Meus decks' }).first().click();
  await page.locator('.deck-card').first().waitFor();
  ok('com decks, a lista não mostra as boas-vindas', (await welcome.count()) === 0);
  ok(
    'primeiros passos: sem erros de console',
    errors.length === 0,
    errors.slice(0, 3).join(' || '),
  );
  await ctx.close();
}

// Celular: no deck vazio, o botão "Buscar cartas" leva à aba de busca.
{
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/decks`);
  await page.locator('.welcome').waitFor({ timeout: 30000 });
  const o = await horizontalOverflow(page);
  ok('360: boas-vindas sem rolagem horizontal', o.scrollWidth <= o.width, o.offenders.join(', '));
  await page.getByRole('button', { name: /Começar do zero/ }).click();
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  await page.getByRole('tab', { name: /^Deck/ }).click();
  await page.locator('.empty-deck').getByRole('button', { name: 'Buscar cartas' }).click();
  ok(
    '360: "Buscar cartas" no deck vazio abre a aba de busca',
    (await page.getByRole('tab', { name: 'Buscar cartas' }).getAttribute('aria-selected')) ===
      'true',
  );
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
