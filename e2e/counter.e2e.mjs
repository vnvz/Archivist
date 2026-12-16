// Contador de dano (#/counter): item só no rodapé do celular, toques nos dois lados das duas
// metades (a de cima girada), segurar (+5 repetido), indicador flutuante, anúncio aria-live,
// teclado, menu central, nomes (com filtro), zerar segurando + desfazer, persistência após
// recarregar, saída e acessibilidade (axe). Requer o app em execução. Uso: bun run e2e:counter
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { BASE, SHOTS, collectErrors, createReport, launchBrowser } from './lib.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

// ---------- Celular ----------
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const errors = collectErrors(page, 'counter');

const value = (player) => page.locator(`.counter__half--p${player} .counter__value`).innerText();
const btn = (player, action) =>
  page.getByRole('button', { name: `Jogador ${player}: ${action} dano` });
const center = page.getByRole('button', { name: 'Menu da partida (segure para zerar)' });
const live = page.locator('.counter p[aria-live="polite"]');

/** A troca de tela usa View Transitions; durante a animação (~160 ms) a página não recebe toques. */
const settle = () =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      // As guiadas pela rolagem ficam sempre "rodando", e as sem fim (a órbita do atlas) nunca
      // terminam; só as do relógio com fim contam.
      .every(
        (a) =>
          !(a.timeline instanceof DocumentTimeline) ||
          a.effect?.getComputedTiming().iterations === Infinity ||
          a.playState !== 'running',
      ),
  );

async function hold(locator, ms) {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

await page.goto(`${BASE}#/decks`);
await page.locator('.deck-list').waitFor({ timeout: 30000 });
await page.evaluate(() => localStorage.removeItem('ga-damage-counter-v1'));
const navItem = page.locator('.app-nav').getByRole('link', { name: 'Contador' });
ok('celular: item "Contador" no rodapé', await navItem.isVisible());
await navItem.click();
await page.locator('.counter').waitFor();
await settle();
ok('abre #/counter em tela cheia', new URL(page.url()).hash === '#/counter');
ok('começa em 0 × 0', (await value(1)) === '0' && (await value(2)) === '0');
ok(
  'nomes padrão nas duas metades',
  (await page.locator('.counter__half--p1 .counter__name').innerText()) === 'Jogador 1' &&
    (await page.locator('.counter__half--p2 .counter__name').innerText()) === 'Jogador 2',
);

// Orientação: "aumentar" fica à direita de quem joga; na metade girada, à esquerda da tela.
const mid = 390 / 2;
const xCenter = async (locator) => {
  const box = await locator.boundingBox();
  return box.x + box.width / 2;
};
ok(
  'jogador 1 (baixo): aumentar à direita, diminuir à esquerda da tela',
  (await xCenter(btn(1, 'aumentar'))) > mid && (await xCenter(btn(1, 'diminuir'))) < mid,
);
ok(
  'jogador 2 (cima, girado): aumentar à esquerda, diminuir à direita da tela',
  (await xCenter(btn(2, 'aumentar'))) < mid && (await xCenter(btn(2, 'diminuir'))) > mid,
);
const rotation = await page
  .locator('.counter__half--p2')
  .evaluate((el) => getComputedStyle(el).transform);
ok('metade de cima girada 180°', /matrix\(-1, .*-1, 0, 0\)/.test(rotation), rotation);

// Toques (pela posição na tela, como um dedo).
const tapAt = async (x, y) => {
  await page.mouse.click(x, y);
  await page.waitForTimeout(60);
};
await tapAt(390 - 40, 844 * 0.75); // baixo, direita da tela
ok('toque na direita da metade de baixo: +1', (await value(1)) === '1');
ok(
  'indicador flutuante "+1"',
  (await page.locator('.counter__half--p1 .counter__float').first().innerText()) === '+1',
);
ok('valor anunciado (aria-live)', (await live.innerText()) === 'Jogador 1: 1 de dano');
await tapAt(40, 844 * 0.25); // cima, esquerda da tela = direita do oponente
ok('toque na esquerda da tela na metade de cima: +1 para o jogador 2', (await value(2)) === '1');
await tapAt(390 - 40, 844 * 0.25); // cima, direita da tela = esquerda do oponente
ok('toque na direita da tela na metade de cima: −1 para o jogador 2', (await value(2)) === '0');
await tapAt(390 - 40, 844 * 0.25);
ok('não passa de 0', (await value(2)) === '0');
await tapAt(40, 844 * 0.75);
ok('toque na esquerda da metade de baixo: −1', (await value(1)) === '0');

// Segurar: +5 em 0,5 s e a cada 0,4 s (1,4 s → 3 repetições), sem o +1 do toque.
await hold(btn(1, 'aumentar'), 1400);
ok('segurar 1,4 s em aumentar: +15 (3 × 5)', (await value(1)) === '15', await value(1));
await hold(btn(1, 'diminuir'), 600);
ok('segurar 0,6 s em diminuir: −5', (await value(1)) === '10', await value(1));
ok(
  'indicador flutuante "−5"',
  (await page.locator('.counter__half--p1 .counter__float').allInnerTexts()).includes('−5'),
);

// Teclado.
await btn(1, 'aumentar').focus();
await page.keyboard.press('Enter');
await page.keyboard.press('Space');
ok('teclado: Enter e Espaço somam 1', (await value(1)) === '12', await value(1));

// Menu central (toque) e nomes.
await center.click();
const dialog = page.locator('dialog.modal[open]');
await dialog.getByRole('heading', { name: 'Partida' }).waitFor();
ok(
  'toque no centro: menu com Zerar, Editar nomes e Sair',
  (await dialog.getByRole('button', { name: 'Zerar partida' }).isVisible()) &&
    (await dialog.getByRole('button', { name: 'Editar nomes' }).isVisible()) &&
    (await dialog.getByRole('button', { name: 'Sair' }).isVisible()),
);
const menuViolations = await audit('dialog.modal[open]');
ok('menu sem violações WCAG A/AA', menuViolations.length === 0, menuViolations.join(' | '));
await dialog.getByRole('button', { name: 'Editar nomes' }).click();
await dialog.getByLabel('Jogador 1').fill('porra');
ok(
  'nome recusado pelo filtro: aviso e não salva',
  await dialog.getByText('O nome do jogador contém uma palavra').isVisible(),
);
await dialog.getByRole('button', { name: 'Salvar' }).click();
ok('…e o diálogo continua aberto', await dialog.isVisible());
await dialog.getByLabel('Jogador 1').fill('Ana');
await dialog.getByLabel('Jogador 2').fill('Bia');
await dialog.getByRole('button', { name: 'Salvar' }).click();
await page.waitForTimeout(150);
ok(
  'nomes editados nas duas metades',
  (await page.locator('.counter__half--p1 .counter__name').innerText()) === 'Ana' &&
    (await page.locator('.counter__half--p2 .counter__name').innerText()) === 'Bia',
);
ok(
  'rótulos acessíveis usam o nome',
  await page.getByRole('button', { name: 'Ana: aumentar dano' }).isVisible(),
);

// Segurar o centro: zera direto e oferece Desfazer.
await tapAt(40, 844 * 0.25); // Bia = 1
await hold(center, 700);
ok('segurar o centro: zera os dois', (await value(1)) === '0' && (await value(2)) === '0');
const undoButton = page.locator('.counter__undo').getByRole('button', { name: 'Desfazer' });
ok('…e mostra Desfazer', await undoButton.isVisible());
ok('o menu não abre ao segurar', (await page.locator('dialog.modal[open]').count()) === 0);
await undoButton.click();
ok('Desfazer restaura 12 × 1', (await value(1)) === '12' && (await value(2)) === '1');

const counterViolations = await audit('.counter');
ok(
  'contador sem violações WCAG A/AA',
  counterViolations.length === 0,
  counterViolations.join(' | '),
);
await page.screenshot({ path: `${SHOTS}counter-mobile.png` });

// Persistência.
await page.reload();
await page.locator('.counter').waitFor();
await settle();
ok(
  'recarregar mantém valores e nomes',
  (await value(1)) === '12' &&
    (await value(2)) === '1' &&
    (await page.locator('.counter__half--p1 .counter__name').innerText()) === 'Ana',
);

// Zerar pelo menu (com Desfazer) e Sair (volta para a tela anterior).
await page.goto(`${BASE}#/decks`);
await page.locator('.deck-list').waitFor();
await navItem.click();
await page.locator('.counter').waitFor();
await settle();
await center.click();
await dialog.getByRole('button', { name: 'Zerar partida' }).click();
ok(
  'Zerar partida pelo menu: zera e oferece Desfazer',
  (await value(1)) === '0' && (await undoButton.isVisible()),
);
await center.click();
await dialog.getByRole('button', { name: 'Sair' }).click();
await page.locator('.deck-list').waitFor();
ok('Sair volta para a tela anterior (#/decks)', new URL(page.url()).hash === '#/decks');
ok(
  'fora do contador, a página rola normalmente',
  !(await page.evaluate(() => document.documentElement.classList.contains('counter-open'))),
);
ok(
  'sem erros de console ou de rede (celular)',
  errors.length === 0,
  errors.slice(0, 5).join(' | '),
);

// ---------- Toque de verdade (eventos de toque, como num celular) ----------
// Com toque, o navegador dispara um `click` depois que o dedo sobe. Antes da correção de
// 2026-11-19, o menu abria no `pointerup` e esse `click` caía em "Zerar partida" (no centro
// do menu): um toque zerava a partida. Os testes acima usam o mouse e não pegavam isso.
const touchCtx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
const touch = await touchCtx.newPage();
const touchErrors = collectErrors(touch, 'counter-touch');
await touch.goto(`${BASE}#/counter`);
await touch.locator('.counter').waitFor({ timeout: 30000 });
await touch.evaluate(() =>
  localStorage.setItem(
    'ga-damage-counter-v1',
    JSON.stringify({ version: 1, damage: [7, 3], names: ['', ''] }),
  ),
);
await touch.reload();
await touch.locator('.counter').waitFor();
await touch.waitForTimeout(300);
const touchValues = () => touch.locator('.counter__value').allInnerTexts();
const centerBox = await touch
  .getByRole('button', { name: 'Menu da partida (segure para zerar)' })
  .boundingBox();
const cx = centerBox.x + centerBox.width / 2;
const cy = centerBox.y + centerBox.height / 2;

await touch.touchscreen.tap(cx, cy);
await touch.waitForTimeout(300);
ok(
  'toque no centro (touch): abre o menu e NÃO zera',
  (await touch.locator('dialog.modal[open]').count()) === 1 &&
    (await touchValues()).join() === '3,7' &&
    (await touch.locator('.counter__undo').count()) === 0,
  `menu=${await touch.locator('dialog.modal[open]').count()} valores=${await touchValues()}`,
);
// Tela cheia de verdade no celular (2.2.1): o primeiro toque pede a Fullscreen API, que
// esconde a barra do navegador e a de status do sistema.
const fullscreenOn = () =>
  touch.evaluate(() => document.fullscreenElement === document.documentElement);
ok('toque (touch): entra em tela cheia de verdade', await fullscreenOn());
await touch.keyboard.press('Escape');
await touch.waitForTimeout(200);

await touch.touchscreen.tap(390 - 40, 844 * 0.75);
await touch.waitForTimeout(150);
ok('toque na direita de baixo (touch): +1 uma vez só', (await touchValues()).join() === '3,8');
await touch.touchscreen.tap(40, 844 * 0.25);
await touch.waitForTimeout(150);
ok(
  'toque na esquerda de cima (touch): +1 para o jogador 2',
  (await touchValues()).join() === '4,8',
);

// Segurar com o dedo (eventos de toque crus via CDP): zera e não abre o menu.
const cdp = await touchCtx.newCDPSession(touch);
const point = [{ x: cx, y: cy }];
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
await touch.waitForTimeout(700);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await touch.waitForTimeout(300);
ok(
  'segurar o centro (touch): zera, mostra Desfazer e não abre o menu',
  (await touchValues()).join() === '0,0' &&
    (await touch.locator('.counter__undo').count()) === 1 &&
    (await touch.locator('dialog.modal[open]').count()) === 0,
  `valores=${await touchValues()} menu=${await touch.locator('dialog.modal[open]').count()}`,
);
await touch.touchscreen.tap(cx, cy);
await touch.waitForTimeout(300);
ok(
  'depois de segurar, o próximo toque no centro abre o menu',
  (await touch.locator('dialog.modal[open]').count()) === 1,
);
ok(
  'botão do meio é o selo ✧ do site',
  (await touch.locator('.counter__center svg.sparkle').count()) === 1,
);
// Mostrador: número em Cinzel e índice da escala andando um traço (12°) por ponto de dano.
{
  await touch.keyboard.press('Escape');
  await touch.waitForTimeout(200);
  for (let i = 0; i < 3; i++) await touch.touchscreen.tap(390 - 40, 844 * 0.75);
  await touch.waitForTimeout(150);
  const dial = await touch.evaluate(() =>
    [...document.querySelectorAll('.counter__half')].map((half) => ({
      value: Number(half.querySelector('.counter__value').textContent),
      font: getComputedStyle(half.querySelector('.counter__value')).fontFamily,
      ticks: half.querySelectorAll('.counter__tick').length,
      index: half.querySelector('.counter__index').style.transform,
    })),
  );
  ok(
    'mostrador: número em Cinzel, 30 traços e índice a 12° por ponto de dano',
    dial.some((d) => d.value > 0) &&
      dial.every(
        (d) =>
          d.font.includes('Cinzel') && d.ticks === 30 && d.index === `rotate(${d.value * 12}deg)`,
      ),
    JSON.stringify(dial),
  );
}
// Página oculta (troca de app, tela bloqueada) e a tela cheia cai: continua no contador, e o
// próximo toque volta para a tela cheia.
await touch.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
  return document.exitFullscreen();
});
await touch.waitForTimeout(500);
await touch.evaluate(() => {
  delete document.visibilityState;
  document.dispatchEvent(new Event('visibilitychange'));
});
ok(
  'tela cheia cai com a página oculta: continua no contador',
  new URL(touch.url()).hash === '#/counter',
);
await touch.touchscreen.tap(390 - 40, 844 * 0.75);
await touch.waitForTimeout(300);
ok('…e o próximo toque volta à tela cheia', await fullscreenOn());
// Sair da tela cheia pelo sistema com a página visível (o "voltar" do Android, que em tela
// cheia só sai dela): um único "voltar" sai do contador. Aberto direto: vai para a inicial.
await touch.evaluate(() => document.exitFullscreen());
await touch.waitForFunction(() => location.hash === '#/', null, { timeout: 5000 });
ok('sair da tela cheia pelo sistema (touch): sai do contador de uma vez', true);
// Sair pelo menu sai também da tela cheia.
await touch.goto(`${BASE}#/counter`);
await touch.locator('.counter').waitFor();
await touch.waitForTimeout(300);
await touch.touchscreen.tap(cx, cy);
await touch.waitForTimeout(300);
ok('reaberto, o toque entra em tela cheia de novo', await fullscreenOn());
await touch.locator('dialog.modal[open]').getByRole('button', { name: 'Sair' }).tap();
await touch.waitForFunction(() => !location.hash.startsWith('#/counter'));
await touch.waitForTimeout(400);
ok(
  'Sair do contador pelo menu (touch): sai da tela cheia',
  await touch.evaluate(() => document.fullscreenElement === null),
);
ok('sem erros de console ou de rede (touch)', touchErrors.length === 0, touchErrors.join(' | '));
await touchCtx.close();

// ---------- Cores dos jogadores e vidro nos três temas ----------
// Cada jogador tem uma tinta (azul e vermelha, como na rubricação) que pinta o céu atrás do número,
// sobre o fundo do tema (no Nightframe, o resto continua preto puro). Número numa placa de
// vidro (blur real), botão do meio em lente de vidro. Contraste conferido pelo axe.
{
  const themed = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const theme of ['light', 'dark', 'midnight']) {
    await themed.goto(`${BASE}#/decks`);
    await themed.evaluate((t) => localStorage.setItem('ga-theme', t), theme);
    await themed.goto(`${BASE}#/counter`);
    await themed.reload();
    await themed.locator('.counter').waitFor({ timeout: 30000 });
    await themed.waitForTimeout(300);
    const look = await themed.evaluate(() => {
      const half = (p) => document.querySelector(`.counter__half--${p}`);
      // Cor do jogador (--player) resolvida para rgb por um elemento de teste.
      const rgb = (p) => {
        const probe = document.createElement('span');
        probe.style.color = getComputedStyle(half(p)).getPropertyValue('--player');
        document.body.append(probe);
        const value = (getComputedStyle(probe).color.match(/[\d.]+/g) ?? []).map(Number);
        probe.remove();
        return value.slice(0, 3);
      };
      return {
        p1: rgb('p1'),
        p2: rgb('p2'),
        smoke: ['p1', 'p2'].map((p) => getComputedStyle(half(p), '::before').backgroundImage),
        background: getComputedStyle(half('p1')).backgroundColor,
        plateBlur: getComputedStyle(document.querySelector('.counter__plate')).backdropFilter,
        centerBlur: getComputedStyle(document.querySelector('.counter__center')).backdropFilter,
      };
    });
    const distance = Math.hypot(...look.p1.map((v, i) => v - look.p2[i]));
    ok(
      `${theme}: céu com a tinta de cada jogador, bem diferentes entre si`,
      distance >= 100 &&
        look.smoke.every((s) => s.includes('radial-gradient')) &&
        look.smoke[0] !== look.smoke[1],
      `distância RGB ${Math.round(distance)}`,
    );
    if (theme === 'midnight') {
      ok('midnight: fundo das metades continua preto puro', look.background === 'rgb(0, 0, 0)');
    }
    ok(
      `${theme}: placa do número e botão do meio em vidro (blur real)`,
      look.plateBlur.includes('blur') && look.centerBlur.includes('blur'),
      `${look.plateBlur} | ${look.centerBlur}`,
    );
    if (!(await themed.evaluate('typeof window.axe !== "undefined"'))) await themed.evaluate(AXE);
    const violations = await themed.evaluate(async () => {
      const result = await window.axe.run(document.querySelector('.counter'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      });
      return result.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`);
    });
    ok(
      `${theme}: contador sem violações WCAG A/AA`,
      violations.length === 0,
      violations.join(' | '),
    );
  }
  await themed.close();
}

// ---------- Prancha de atlas atrás do mostrador ----------
// Anéis e órbita inclinada na tinta do jogador; a órbita gira devagar (4 min por volta) e
// para com "reduzir movimento".
for (const reducedMotion of ['no-preference', 'reduce']) {
  const sky = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion });
  await sky.goto(`${BASE}#/counter`);
  await sky.locator('.counter').waitFor({ timeout: 30000 });
  const atlas = await sky.evaluate(() =>
    [...document.querySelectorAll('.counter__half')].map((half) => {
      const orbit = half.querySelector('.counter__atlas--orbit');
      return {
        layers: half.querySelectorAll('.counter__atlas').length,
        planets: orbit.querySelectorAll('circle[fill="currentColor"]').length,
        animation: getComputedStyle(orbit).animationName,
        duration: getComputedStyle(orbit).animationDuration,
      };
    }),
  );
  const moving = reducedMotion === 'no-preference';
  ok(
    `atlas (${reducedMotion}): anéis e órbita com dois planetas; órbita ${moving ? 'gira em 240 s' : 'parada'}`,
    atlas.every(
      (a) =>
        a.layers === 2 &&
        a.planets === 2 &&
        (moving
          ? a.animation === 'counter-orbit' && a.duration === '240s'
          : a.animation === 'none'),
    ),
    JSON.stringify(atlas),
  );
  await sky.close();
}

// ---------- Celular deitado ----------
// A metade fica baixa demais para o disco caber acima e abaixo do selo: os mostradores
// deslizam em diagonal e nada encosta no selo, nas lentes − e + nem nas bordas da tela.
for (const [width, height] of [
  [844, 390],
  [667, 375],
]) {
  const flat = await browser.newPage({ viewport: { width, height } });
  await flat.goto(`${BASE}#/counter`);
  await flat.locator('.counter').waitFor({ timeout: 30000 });
  const boxes = await flat.evaluate(() => {
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    return {
      plates: [...document.querySelectorAll('.counter__plate')].map(rect),
      glyphs: [...document.querySelectorAll('.counter__glyph')].map(rect),
      center: rect(document.querySelector('.counter__center')),
    };
  });
  const apart = (a, b) =>
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  ok(
    `${width}×${height}: mostradores não encostam no selo, nas lentes nem nas bordas`,
    boxes.plates.every(
      (plate) =>
        apart(plate, boxes.center) &&
        boxes.glyphs.every((glyph) => apart(plate, glyph)) &&
        plate.top >= 0 &&
        plate.bottom <= height,
    ),
    JSON.stringify(boxes),
  );
  await flat.close();
}

// ---------- Desktop ----------
const desk = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const deskErrors = collectErrors(desk, 'counter-desktop');
await desk.goto(`${BASE}#/decks`);
await desk.locator('.deck-list').waitFor({ timeout: 30000 });
ok(
  'desktop: item "Contador" não aparece na navegação',
  !(await desk.locator('.app-nav').getByRole('link', { name: 'Contador' }).isVisible()),
);
// Aberto direto pela URL (link ou favorito), numa aba nova: sem tela anterior no app.
const direct = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const directErrors = collectErrors(direct, 'counter-direct');
await direct.goto(`${BASE}#/counter`);
await direct.locator('.counter').waitFor({ timeout: 30000 });
ok('desktop: a rota abre pela URL', await direct.locator('.counter__value').first().isVisible());
await direct.getByRole('button', { name: 'Menu da partida (segure para zerar)' }).click();
ok(
  'desktop (mouse): clicar não põe a página em tela cheia',
  await direct.evaluate(() => document.fullscreenElement === null),
);
await direct.locator('dialog.modal[open]').getByRole('button', { name: 'Sair' }).click();
await direct.waitForFunction(() => location.hash === '#/');
ok('Sair sem tela anterior no app: vai para a página inicial (não sai do site)', true);
ok(
  'sem erros de console ou de rede (desktop)',
  deskErrors.length === 0 && directErrors.length === 0,
  [...deskErrors, ...directErrors].join(' | '),
);

await browser.close();
process.exit(report.finish());

async function audit(selector) {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
  // Como em a11y.e2e.mjs: espera as animações de abertura terminarem; no meio do fade a
  // opacidade parcial faz o axe medir um contraste menor que o real (falha intermitente).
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
  return page.evaluate(async (sel) => {
    const result = await window.axe.run(document.querySelector(sel), {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`);
  }, selector);
}
