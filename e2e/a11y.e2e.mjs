// Auditoria automática de acessibilidade (Fase 8) com axe-core, regras WCAG 2.1
// A/AA, nas telas e diálogos principais, nos temas claro e escuro.
// Requer o app em execução (`bun run dev` ou `bun run start`). Uso: bun run e2e:a11y
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { BASE, createReport, editorAction, launchBrowser, waitFor } from './lib.mjs';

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

/** Roda o axe na página (ou num seletor) e devolve as violações resumidas. */
async function audit(page, context = 'document') {
  // `page.evaluate` não é bloqueado pela CSP do build de produção.
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
  // Espera as animações de abertura (diálogos, menus) terminarem: no meio do fade a
  // opacidade parcial faria o axe medir um contraste menor que o real.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        // Só as do relógio: as guiadas pela rolagem (cabeçalho, planisfério) não terminam sozinhas.
        .filter(
          (a) =>
            a.timeline instanceof DocumentTimeline &&
            a.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  return page.evaluate(async (ctx) => {
    const target = ctx === 'document' ? document : document.querySelector(ctx);
    const result = await window.axe.run(target, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes
        .slice(0, 4)
        .map((n) => `${n.target.join(' ')} — ${n.failureSummary?.split('\n')[1] ?? ''}`),
      count: v.nodes.length,
    }));
  }, context);
}

function check(name, violations) {
  const detail = violations
    .map(
      (v) =>
        `\n    [${v.impact}] ${v.id} (${v.count}): ${v.help}\n      ${v.nodes.join('\n      ')}`,
    )
    .join('');
  ok(`${name}: sem violações WCAG A/AA`, violations.length === 0, detail);
}

for (const scheme of ['dark', 'light']) {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    colorScheme: scheme,
  });
  const page = await ctx.newPage();
  const tag = `[${scheme === 'dark' ? 'escuro' : 'claro'}]`;

  // Apresentação (nada salvo ainda neste contexto).
  await page.goto(BASE);
  await page.locator('.intro-cards__card img').first().waitFor({ timeout: 30000 });
  check(`${tag} página inicial (apresentação)`, await audit(page));

  // Atalhos de teclado: "?" abre a lista (desktop), Esc fecha.
  await page.keyboard.press('Shift+Slash');
  await page.locator('dialog.modal[open] .shortcuts-table').waitFor();
  check(`${tag} atalhos de teclado`, await audit(page));
  await page.keyboard.press('Escape');
  await page.locator('dialog.modal[open]').waitFor({ state: 'detached' });

  // Importação com prévia.
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(SILVIE);
  await page.locator('.import-summary').waitFor();
  await page.waitForTimeout(300);
  check(`${tag} importação com prévia`, await audit(page));
  await page.getByLabel('Nome do deck').fill('Deck acessível');
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();

  // Editor: imagens, validação e estatísticas abertas.
  await page.locator('.deck-summary__item--stats').click();
  await page.waitForTimeout(400);
  check(`${tag} editor (imagens, estatísticas)`, await audit(page));
  await page.getByRole('radio', { name: 'Lista' }).click();
  check(`${tag} editor (lista)`, await audit(page, '.editor-deck'));
  await page.locator('.catalog-collapse').click();
  check(`${tag} editor (catálogo recolhido)`, await audit(page, '.editor-layout'));
  await page.locator('.catalog-collapse').click();

  // Diálogos do editor.
  await editorAction(page, 'Versões');
  await page
    .locator('dialog.modal[open]')
    .getByRole('button', { name: 'Salvar versão atual' })
    .click();
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Comparar' }).click();
  check(`${tag} diálogo de versões`, await audit(page, 'dialog[open]'));
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.locator('dialog.modal[open] .export-image__options').waitFor();
  await page.waitForTimeout(1500);
  check(`${tag} exportar (imagem)`, await audit(page, 'dialog[open]'));
  await page.locator('dialog.modal[open]').getByRole('tab', { name: 'Omnidex' }).click();
  check(`${tag} exportar (Omnidex)`, await audit(page, 'dialog[open]'));
  await page.locator('dialog.modal[open]').getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('radio', { name: 'Imagens' }).click();
  await page
    .getByRole('button', { name: /Ver detalhes de Slime Eruption/ })
    .first()
    .click();
  await page.locator('dialog.card-dialog[open]').waitFor();
  check(`${tag} detalhes da carta (com edições)`, await audit(page, 'dialog[open]'));
  await page.keyboard.press('Escape');

  // Lista de decks organizada e diálogo Organizar.
  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-card').first().waitFor();
  await page.getByRole('button', { name: 'Pasta e tags' }).first().click();
  const dialog = page.locator('dialog.modal[open]');
  await dialog.getByLabel('Pasta').fill('Torneios');
  await dialog.getByLabel('Tags').fill('Slime, Aggro');
  check(`${tag} diálogo Organizar`, await audit(page, 'dialog[open]'));
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await page.locator('.deck-filters').waitFor();
  check(`${tag} lista de decks (filtros, pasta, tags)`, await audit(page));

  // Página inicial: hub com os decks recentes, já que há decks.
  await page.goto(`${BASE}#/`);
  await page.locator('.hub-card').first().waitFor();
  check(`${tag} página inicial`, await audit(page));

  // Catálogo com filtros abertos.
  await page.goto(`${BASE}#/catalog`);
  await page.locator('.card-grid > li').first().waitFor({ timeout: 30000 });
  const filters = page.getByRole('button', { name: /^Filtros/ });
  if (await filters.count()) await filters.first().click();
  await page.waitForTimeout(300);
  check(`${tag} catálogo (filtros abertos)`, await audit(page));

  // Wantlist: detalhe da carta com o formulário, lista e editor.
  await page.getByRole('searchbox', { name: 'Buscar cartas' }).fill('Slime Eruption');
  await page.locator('.card-tile', { hasText: 'Slime Eruption' }).first().click();
  const card = page.locator('dialog.card-dialog[open]');
  // No catálogo o formulário começa recolhido (ação secundária, depois do texto da carta).
  await card.locator('.want-add-section > summary').click();
  await card.locator('.want-add').waitFor();
  check(
    `${tag} detalhe da carta com "Adicionar a uma wantlist"`,
    await audit(page, 'dialog[open]'),
  );
  await card.locator('.want-add').getByLabel('Observação (opcional)').fill('Foil');
  await card.getByRole('button', { name: 'Adicionar à wantlist' }).click();
  await card.getByRole('link', { name: 'Abrir wantlist' }).click();
  await page.locator('.want-entry').first().waitFor();
  await page.locator('.card-grid > li').first().waitFor({ timeout: 30000 });
  check(`${tag} editor de wantlist`, await audit(page));
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.locator('dialog.modal[open] canvas').waitFor();
  check(`${tag} exportar wantlist`, await audit(page, 'dialog[open]'));
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}#/wants`);
  await page.locator('.deck-card').first().waitFor();
  check(`${tag} lista de wantlists`, await audit(page));

  await ctx.close();
}

// ---------- Teclado ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/catalog`);
  await page.locator('.card-grid > li').first().waitFor({ timeout: 30000 });
  await page.keyboard.press('Tab');
  const skip = await page.evaluate(() => ({
    text: document.activeElement?.textContent,
    visible: document.activeElement?.getBoundingClientRect().top >= 0,
  }));
  ok(
    'primeiro Tab: link "Pular para o conteúdo" visível',
    skip.text === 'Pular para o conteúdo' && skip.visible,
  );
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  ok(
    'pular para o conteúdo: foco no conteúdo e a rota não muda',
    page.url().endsWith('#/catalog') &&
      (await page.evaluate(() => document.activeElement?.id)) === 'main',
    page.url(),
  );
  await page.keyboard.press('Tab');
  const focusStyle = await page.evaluate(() => {
    const el = document.activeElement;
    const style = el ? getComputedStyle(el) : null;
    return {
      tag: el?.tagName,
      outline: style ? `${style.outlineStyle} ${style.outlineWidth}` : '',
    };
  });
  ok(
    'foco visível no próximo controle',
    focusStyle.tag !== 'BODY' && !focusStyle.outline.startsWith('none'),
    JSON.stringify(focusStyle),
  );
  await ctx.close();
}

// ---------- Menu de tema: Sistema, Claro, Escuro, Nightframe (preto puro) e Automático ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    colorScheme: 'dark',
  });
  const page = await ctx.newPage();
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dataTheme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const barColor = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content),
    );
  const toggle = page.locator('.theme-toggle');
  const choose = async (name) => {
    await toggle.click();
    await page.locator('.theme-menu__panel').getByRole('button', { name }).click();
    // Espera as transições de cor (0,15 s) terminarem antes de medir contraste.
    await page.waitForTimeout(400);
  };
  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-list').waitFor({ timeout: 30000 });
  const darkBg = await background();
  const systemBars = await barColor();
  ok(
    'tema: sem escolha salva segue o sistema (escuro; desktop não usa o Nightframe)',
    (await dataTheme()) === undefined &&
      darkBg === 'rgb(16, 19, 27)' &&
      (await toggle.getAttribute('aria-label')) === 'Tema: Sistema',
    darkBg,
  );
  // Botão redondo de 40 px com ícone de 20 px (regra compartilhada com o de atalhos).
  const toggleBox = await toggle.boundingBox();
  const iconBox = await toggle.locator('svg').boundingBox();
  ok(
    'tema: botão de 40 px com ícone de 20 px',
    Math.round(toggleBox.width) === 40 &&
      Math.round(toggleBox.height) === 40 &&
      Math.round(iconBox.width) === 20,
    `${toggleBox.width}x${toggleBox.height}, ícone ${iconBox.width}`,
  );
  await toggle.click();
  await page.waitForTimeout(300);
  const items = await page
    .locator('.theme-menu__panel button')
    .evaluateAll((buttons) =>
      buttons.map(
        (b) =>
          `${b.querySelector('.theme-menu__text').textContent}:${b.getAttribute('aria-pressed')}`,
      ),
    );
  ok(
    'menu de tema: cinco opções com nome, a atual marcada',
    items.join(',') === 'Sistema:true,Claro:false,Escuro:false,Nightframe:false,Automático:false',
    items.join(','),
  );
  check('[menu de tema aberto] lista de decks', await audit(page));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  ok(
    'menu de tema: Esc fecha e devolve o foco ao botão',
    (await page.locator('.theme-menu__panel').isHidden()) &&
      (await toggle.evaluate((el) => el === document.activeElement)),
  );
  // Troca de tema animada: revelação circular curta, que termina e se desfaz sozinha.
  const revealRunning = () =>
    page.evaluate(() => document.getAnimations().some((a) => a.animationName === 'theme-reveal'));
  await toggle.click();
  await page
    .locator('.theme-menu__panel')
    .getByRole('button', { name: /^Nightframe/ })
    .click();
  // A animação começa um quadro depois do clique (a View Transition é assíncrona).
  // `waitFor` (lib.mjs) e não `page.waitForFunction`, que a CSP do build de produção bloqueia.
  const animating = await waitFor(
    page,
    () => document.getAnimations().some((a) => a.animationName === 'theme-reveal'),
    null,
    { timeout: 500 },
  )
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(600);
  ok(
    'troca de tema animada (revelação a partir do botão) e encerrada em menos de 0,6 s',
    animating &&
      !(await revealRunning()) &&
      (await page.evaluate(() => !('themeSwitch' in document.documentElement.dataset))),
  );
  await choose(/^Escuro/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toggle.click();
  await page
    .locator('.theme-menu__panel')
    .getByRole('button', { name: /^Claro/ })
    .click();
  await page.waitForTimeout(100);
  ok(
    '"reduzir movimento": troca de tema sem animação',
    !(await revealRunning()) && (await dataTheme()) === 'light',
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await choose(/^Nightframe/);
  ok(
    'tema: Nightframe pelo menu (fundo #000000, barra do navegador preta)',
    (await dataTheme()) === 'midnight' &&
      (await background()) === 'rgb(0, 0, 0)' &&
      (await barColor()).every((c) => c === '#000000') &&
      (await toggle.getAttribute('aria-label')) === 'Tema: Nightframe',
    `${await background()} ${await barColor()}`,
  );
  check('[Nightframe pelo menu] lista de decks', await audit(page));
  await page.goto(`${BASE}#/catalog`);
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  await page.waitForTimeout(300);
  check('[Nightframe pelo menu] catálogo', await audit(page));
  await page.reload();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  ok(
    'tema: Nightframe mantido ao recarregar (aplicado antes do app, barra preta)',
    (await dataTheme()) === 'midnight' &&
      (await background()) === 'rgb(0, 0, 0)' &&
      (await barColor()).every((c) => c === '#000000'),
  );
  // Automático: claro das 7h às 19h; à noite, escuro (desktop não usa o Nightframe).
  await choose(/^Automático/);
  const byHour = () =>
    page.evaluate(() => {
      const hour = new Date().getHours();
      return hour >= 7 && hour < 19 ? 'light' : 'dark';
    });
  ok(
    'tema: Automático aplica o tema certo para a hora atual',
    (await dataTheme()) === (await byHour()) &&
      (await toggle.getAttribute('aria-label')) === 'Tema: Automático',
    `${await dataTheme()} (esperado ${await byHour()})`,
  );
  await page.reload();
  await page.locator('.card-grid').waitFor({ timeout: 30000 });
  ok(
    'tema: Automático mantido ao recarregar (aplicado antes do app)',
    (await dataTheme()) === (await byHour()) &&
      (await toggle.getAttribute('aria-label')) === 'Tema: Automático',
  );
  await choose(/^Claro/);
  const lightBg = await background();
  ok(
    'tema: Claro pelo menu',
    (await dataTheme()) === 'light' && lightBg !== darkBg && lightBg !== 'rgb(0, 0, 0)',
    lightBg,
  );
  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-list').waitFor({ timeout: 30000 });
  await page.waitForTimeout(300);
  check('[claro pelo menu, sistema escuro] lista de decks', await audit(page));
  await page.reload();
  await page.locator('.deck-list').waitFor({ timeout: 30000 });
  ok(
    'tema: escolha mantida ao recarregar (aplicada antes do app)',
    (await dataTheme()) === 'light' &&
      (await background()) === lightBg &&
      (await toggle.getAttribute('aria-label')) === 'Tema: Claro',
  );
  await choose(/^Escuro/);
  ok('tema: Escuro pelo menu', (await background()) === darkBg);
  await choose(/^Sistema/);
  ok(
    'tema: Sistema apaga a escolha e devolve as cores da barra do navegador',
    (await dataTheme()) === undefined &&
      (await background()) === darkBg &&
      (await barColor()).join() === systemBars.join() &&
      (await page.evaluate(() => localStorage.getItem('ga-theme'))) === null,
    `${await barColor()}`,
  );
  await ctx.close();
}

// ---------- Nightframe como escuro padrão no celular ----------
for (const device of [
  { name: 'celular em pé', viewport: { width: 390, height: 844 }, touch: true, midnight: true },
  { name: 'celular deitado', viewport: { width: 844, height: 390 }, touch: true, midnight: true },
  { name: 'tablet', viewport: { width: 820, height: 1180 }, touch: true, midnight: false },
  {
    name: 'janela estreita no desktop',
    viewport: { width: 390, height: 844 },
    touch: false,
    midnight: false,
  },
]) {
  const ctx = await browser.newContext({
    viewport: device.viewport,
    colorScheme: 'dark',
    hasTouch: device.touch,
    isMobile: device.touch,
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/decks`);
  await page.locator('.deck-list').waitFor({ timeout: 30000 });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(
    `tema padrão (sistema escuro), ${device.name}: ${device.midnight ? 'Nightframe' : 'escuro'}`,
    device.midnight ? bg === 'rgb(0, 0, 0)' : bg === 'rgb(16, 19, 27)',
    bg,
  );
  if (device.name === 'celular em pé') {
    check('[Nightframe padrão, celular] lista de decks', await audit(page));
    // Menu de tema no celular: abre inteiro dentro da tela.
    await page.locator('.theme-toggle').click();
    await page.waitForTimeout(300);
    const box = await page.locator('.theme-menu__panel').boundingBox();
    ok(
      'menu de tema no celular cabe na tela',
      box !== null && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844,
      JSON.stringify(box),
    );
    check('[menu de tema aberto, celular] lista de decks', await audit(page));
    await page.keyboard.press('Escape');
    // Sistema claro no celular: tema claro (o Nightframe só substitui o escuro).
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(400);
    ok(
      'celular com o sistema claro: tema claro',
      (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) !==
        'rgb(0, 0, 0)',
    );
  }
  await ctx.close();
}

// ---------- Celular (Fase 11): cabeçalho enxuto, menu "Mais" e aviso de desfazer ----------
for (const colorScheme of ['light', 'dark']) {
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
    colorScheme,
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(SILVIE);
  await page.locator('.import-summary').waitFor();
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  await page.locator('.card-tile__add').first().waitFor({ timeout: 30000 });
  await page.locator('button.card-tile__add').first().click();
  await page.locator('.edit-toast').waitFor();
  await page.getByRole('button', { name: 'Mais ações do deck' }).click();
  await page.waitForTimeout(400);
  check(`[${colorScheme}, 360 px] editor com menu "Mais" e aviso`, await audit(page));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
