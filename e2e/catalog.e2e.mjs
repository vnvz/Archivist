// Verificação ponta a ponta do catálogo (Fase 2): imagens reais, desempenho,
// filtros, ordenação, diálogo, estados de carregamento/erro/offline e celular.
// Requer `bun run dev` em execução. Uso: bun run e2e:catalog
import {
  BASE as ROOT,
  SHOTS as OUT,
  collectErrors as watch,
  createReport,
  horizontalOverflow,
  launchBrowser,
  waitFor,
} from './lib.mjs';

const BASE = `${ROOT}#/catalog`;
const report = createReport();
const ok = report.ok;
const browser = await launchBrowser();

// Total de cartas do catálogo servido agora (muda a cada atualização do índice oficial).
const health = await (await fetch(new URL('api/health', ROOT))).json();
const CARDS = health.catalog.cardCount;
const CARDS_LABEL = CARDS.toLocaleString('pt-BR');
if (!Number.isInteger(CARDS) || CARDS < 1000) throw new Error(`catálogo inesperado: ${CARDS}`);

const resultsCount = async (page) => {
  const t = await page.locator('#results-title').textContent();
  return Number(t.replace(/\D/g, ''));
};

// ---------- 1. Desktop, contexto novo (sem cache) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = watch(page, 'desktop');
  const t0 = Date.now();
  await page.goto(BASE);
  const sawLoading = await page
    .getByText('Carregando catálogo…')
    .first()
    .isVisible()
    .catch(() => false);
  await page.locator('#results-title').waitFor({ timeout: 30000 });
  const loadMs = Date.now() - t0;
  const total = await resultsCount(page);
  ok('catálogo completo carregado (sem cache)', total === CARDS, `${total} cartas em ${loadMs} ms`);
  ok('estado de carregamento exibido', sawLoading);
  const status = await page.locator('.catalog-status').textContent();
  ok(
    'status do cabeçalho',
    status.includes(`${CARDS_LABEL} cartas`) && !/offline/.test(status),
    status.trim(),
  );

  // Imagens reais na grade
  const tiles = page.locator('.card-grid > li');
  ok('grade inicial com 60 cartas', (await tiles.count()) === 60, String(await tiles.count()));
  const firstImg = page.locator('.card-grid img.card-image').first();
  await firstImg.evaluate((img) =>
    img.complete && img.naturalWidth > 0
      ? true
      : new Promise((res, rej) => {
          img.addEventListener('load', () => res(true));
          img.addEventListener('error', () => rej(new Error('img error')));
        }),
  );
  const imgInfo = await page.$$eval('.card-grid img.card-image', (imgs) =>
    imgs.slice(0, 12).map((i) => ({ src: i.currentSrc, w: i.naturalWidth, h: i.naturalHeight })),
  );
  await page.waitForTimeout(1500);
  const loaded = await page.$$eval('.card-grid img.card-image', (imgs) =>
    imgs
      .filter((i) => i.getBoundingClientRect().top < innerHeight && i.complete)
      .map((i) => [i.naturalWidth, i.naturalHeight, new URL(i.currentSrc).host]),
  );
  const missing = await page.locator('.card-grid .card-image--missing').count();
  ok(
    'imagens reais de api.gatcg.com na grade',
    loaded.length > 0 &&
      loaded.every(([w, h, host]) => w === 500 && h === 700 && host === 'api.gatcg.com') &&
      missing === 0,
    `${loaded.length} visíveis carregadas, ex. ${imgInfo[0]?.src}; substitutos: ${missing}`,
  );
  await page.screenshot({ path: OUT + 'desktop-grid.png' });

  // Rolagem incremental
  await page.mouse.wheel(0, 20000);
  await waitFor(page, () => document.querySelectorAll('.card-grid > li').length >= 120, null, {
    timeout: 5000,
  }).catch(() => {});
  const afterScroll = await tiles.count();
  ok('rolagem infinita carrega mais', afterScroll >= 120, `${afterScroll} itens após rolar`);
  // Rolagem até o fim de todo o catálogo
  const tScroll = Date.now();
  for (let i = 0; i < 80; i++) {
    const remaining = await page.locator('.card-grid__more').count();
    if (!remaining) break;
    // O botão pode sumir entre a contagem e a rolagem (última página): segue o laço.
    await page
      .locator('.card-grid__more')
      .scrollIntoViewIfNeeded({ timeout: 2000 })
      .catch(() => {});
    await page.waitForTimeout(60);
  }
  const allRendered = await tiles.count();
  ok(
    `todas as ${CARDS_LABEL} cartas alcançáveis por rolagem`,
    allRendered === CARDS,
    `${allRendered} em ${Date.now() - tScroll} ms`,
  );
  const domNodes = await page.evaluate(() => document.getElementsByTagName('*').length);
  console.log(`      nós DOM com tudo renderizado: ${domNodes}`);

  // Busca fluida: tempo entre tecla e atualização de resultados
  await page.evaluate(() => window.scrollTo(0, 0));
  const search = page.getByRole('searchbox', { name: 'Buscar cartas' });
  await search.click();
  const typed = 'slime';
  const tType = Date.now();
  await search.pressSequentially(typed, { delay: 50 });
  await waitFor(page, () => !document.querySelector('.catalog-results[aria-busy="true"]'));
  const typeMs = Date.now() - tType;
  const slimeCount = await resultsCount(page);
  const names = await page.$$eval('.card-tile__name', (n) => n.map((x) => x.textContent));
  // F02: o texto também casa com tipo/classe/subtipo (ex.: subtipo SLIME); na ordem padrão,
  // quem casa pelo nome vem antes.
  const slimeByName = names.filter((n) => /slime/i.test(n)).length;
  ok(
    'busca por nome (e depois por subtipo)',
    slimeCount > 0 && slimeByName > 0 && names.slice(0, slimeByName).every((n) => /slime/i.test(n)),
    `${slimeCount} resultados (${slimeByName} pelo nome); digitação de 5 teclas + filtragem: ${typeMs} ms`,
  );
  // Mede custo de uma busca isolada (main thread)
  const longTasks = await page.evaluate(async () => {
    const tasks = [];
    const obs = new PerformanceObserver((l) =>
      l.getEntries().forEach((e) => tasks.push(Math.round(e.duration))),
    );
    obs.observe({ type: 'longtask', buffered: false });
    const input = document.querySelector('input[type=search]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const v of ['', 'a', 'ar', 'arc', 'arca', 'arcan', 'arcane']) {
      setter.call(input, v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    }
    await new Promise((r) => setTimeout(r, 800));
    obs.disconnect();
    return tasks;
  });
  ok(
    'sem tarefas longas (>200 ms) ao digitar',
    longTasks.every((d) => d < 200),
    `long tasks: [${longTasks.join(', ')}] ms`,
  );
  await search.fill('');

  // Busca no texto
  await search.fill('Divine Relic');
  await waitFor(page, () => !document.querySelector('.catalog-results[aria-busy="true"]'));
  const byName = await resultsCount(page).catch(() => 0);
  await page.getByLabel('Buscar também no texto').check();
  await page.waitForTimeout(300);
  const byText = await resultsCount(page);
  ok(
    'busca também no texto amplia resultados',
    byText > byName,
    `nome: ${byName}, nome+texto: ${byText}`,
  );
  await page.getByLabel('Buscar também no texto').uncheck();
  await search.fill('');

  // Sem resultados
  await search.fill('zzzzqqqxx');
  await page.waitForTimeout(300);
  ok('estado vazio', await page.locator('.empty-state').isVisible());
  await page.getByRole('button', { name: 'Limpar busca e filtros' }).click();
  await page.waitForTimeout(200);
  ok('limpar busca restaura total', (await resultsCount(page)) === CARDS);

  // Filtros combinados
  const filters = page.locator('#catalog-filters');
  await filters
    .getByRole('group', { name: 'Elemento' })
    .getByRole('button', { name: /fire/i })
    .first()
    .click();
  await page.waitForTimeout(200);
  const fire = await resultsCount(page);
  await filters
    .getByRole('group', { name: 'Tipo' })
    .getByRole('button', { name: /^champion$/i })
    .click();
  await page.waitForTimeout(200);
  const fireChampion = await resultsCount(page);
  await filters
    .getByRole('group', { name: 'Tipo' })
    .getByRole('button', { name: /^ally$/i })
    .click();
  await page.waitForTimeout(200);
  const fireChampOrAlly = await resultsCount(page);
  ok(
    'filtros combinam (E entre grupos, OU dentro)',
    fire < CARDS &&
      fireChampion < fire &&
      fireChampOrAlly > fireChampion &&
      fireChampOrAlly <= fire,
    `fire=${fire}, fire∧champion=${fireChampion}, fire∧(champion∨ally)=${fireChampOrAlly}`,
  );
  const toggleText = await page.locator('.filters-toggle').textContent();
  ok('contador de filtros ativos', /\(3\)/.test(toggleText), toggleText);
  await page.getByRole('button', { name: 'Limpar busca e filtros' }).click();
  await page.waitForTimeout(200);

  // Ordenação
  await page.getByRole('combobox', { name: 'Ordenar por' }).selectOption('cost');
  await page.waitForTimeout(300);
  const costAsc = await page.$$eval('.card-tile__name', (n) =>
    n.slice(0, 3).map((x) => x.textContent),
  );
  await page.getByRole('button', { name: /Ordem crescente/ }).click();
  await page.waitForTimeout(300);
  const costDesc = await page.$$eval('.card-tile__name', (n) =>
    n.slice(0, 3).map((x) => x.textContent),
  );
  ok(
    'ordenação por custo e inversão',
    costAsc.join() !== costDesc.join(),
    `asc: ${costAsc.join(' | ')} — desc: ${costDesc.join(' | ')}`,
  );
  await page.getByRole('combobox', { name: 'Ordenar por' }).selectOption('name');
  await page.getByRole('button', { name: /Ordem decrescente/ }).click();

  // Filtro de coleção: a carta aparece com a arte da edição dessa coleção.
  // Aesan Protector (snapshot 2026-11-18): padrão DOA Alter #198 (437wrwhqq1, Uncommon);
  // SP2 #001 (41t70u4bzz, Rare, arte própria).
  const aesanTile = page.locator('.card-grid__item', { hasText: /^Aesan Protector$/ });
  const aesanSrc = () => aesanTile.locator('img').getAttribute('src');
  await search.fill('Aesan Protector');
  await page.waitForTimeout(300);
  ok('sem filtro: arte da edição padrão', (await aesanSrc())?.includes('437wrwhqq1'));
  const setSelect = filters.getByRole('combobox', { name: /Coleção/ });
  await setSelect.selectOption('SP2');
  await page.waitForTimeout(300);
  ok(
    'filtro SP2: arte da edição SP2 na grade',
    (await aesanSrc())?.includes('41t70u4bzz'),
    await aesanSrc(),
  );
  await aesanTile.locator('.card-tile').click();
  const detail = page.locator('dialog.card-dialog');
  await detail.waitFor({ state: 'visible' });
  ok(
    'filtro SP2: detalhe abre na edição SP2',
    (await detail.locator('img').first().getAttribute('src'))?.includes('41t70u4bzz'),
  );
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'hidden' });
  const rarityGroup = filters.getByRole('group', { name: /Raridade/ });
  await rarityGroup.locator('button[title="Uncommon"]').click();
  await page.waitForTimeout(300);
  ok(
    'SP2 + Uncommon: fora (não existe edição SP2 Uncommon)',
    (await aesanTile.count()) === 0 && (await page.locator('.empty-state').isVisible()),
  );
  await rarityGroup.locator('button[title="Uncommon"]').click();
  await rarityGroup.locator('button[title="Rare"]').click();
  await page.waitForTimeout(300);
  ok(
    'SP2 + Rare: dentro, com a arte SP2',
    (await aesanTile.count()) === 1 && (await aesanSrc())?.includes('41t70u4bzz'),
  );
  await page.getByRole('button', { name: 'Limpar busca e filtros' }).click();
  await page.waitForTimeout(200);

  // Diálogo de detalhe: Esc
  await search.fill('Spirit of Fire');
  await page.waitForTimeout(300);
  await page
    .locator('.card-tile', { hasText: /^Spirit of Fire$/ })
    .first()
    .click();
  const dialog = page.locator('dialog.card-dialog');
  await dialog.waitFor({ state: 'visible' });
  const dImg = dialog.locator('img.card-image');
  await dImg.evaluate((img) =>
    img.complete ? true : new Promise((r) => img.addEventListener('load', r)),
  );
  const dImgInfo = await dImg.evaluate((i) => [i.naturalWidth, new URL(i.currentSrc).host]);
  ok(
    'imagem real no detalhe',
    dImgInfo[0] === 500 && dImgInfo[1] === 'api.gatcg.com',
    JSON.stringify(dImgInfo),
  );
  ok(
    'título do detalhe',
    (await dialog.locator('#card-detail-title').textContent()) === 'Spirit of Fire',
  );
  const focusInDialog = await page.evaluate(() =>
    document.querySelector('dialog.card-dialog')?.contains(document.activeElement),
  );
  ok('foco movido para o diálogo', focusInDialog);
  // Desktop: só a coluna de informações rola; a carta (com moldura) fica parada e centralizada.
  const layout = await dialog.evaluate((d) => {
    const info = d.querySelector('.card-detail__info');
    const media = d.querySelector('.card-detail__media').getBoundingClientRect();
    const box = d.getBoundingClientRect();
    return {
      dialogOverflow: getComputedStyle(d).overflowY,
      infoOverflow: getComputedStyle(info).overflowY,
      framed: d.querySelector('.card-frame img.card-image') !== null,
      centerOffset: Math.round((media.top + media.bottom) / 2 - (box.top + box.bottom) / 2),
    };
  });
  ok(
    'detalhe: só as informações rolam, carta emoldurada e centralizada',
    layout.dialogOverflow === 'hidden' &&
      layout.infoOverflow === 'auto' &&
      layout.framed &&
      Math.abs(layout.centerOffset) <= 1,
    JSON.stringify(layout),
  );
  await page.screenshot({ path: OUT + 'desktop-dialog.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  ok('Esc fecha o diálogo', !(await dialog.evaluate((d) => d.open)));
  // Reabrir pelo teclado e fechar clicando fora
  await page
    .locator('.card-tile', { hasText: /^Spirit of Fire$/ })
    .first()
    .focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  ok('abre pelo teclado (Enter)', await dialog.evaluate((d) => d.open));
  await page.mouse.click(5, 5);
  await page.waitForTimeout(200);
  ok('clique fora fecha o diálogo', !(await dialog.evaluate((d) => d.open)));
  // Clique dentro NÃO fecha
  await page
    .locator('.card-tile', { hasText: /^Spirit of Fire$/ })
    .first()
    .click();
  await dialog.locator('.card-detail__types').click();
  await page.waitForTimeout(150);
  ok('clique dentro não fecha', await dialog.evaluate((d) => d.open));
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await page.waitForTimeout(150);
  ok('botão Fechar fecha', !(await dialog.evaluate((d) => d.open)));
  // Reabrir a mesma carta após fechar (estado do React reiniciado)
  await page
    .locator('.card-tile', { hasText: /^Spirit of Fire$/ })
    .first()
    .click();
  await page.waitForTimeout(150);
  ok('reabrir a mesma carta após fechar', await dialog.evaluate((d) => d.open));
  await page.keyboard.press('Escape');

  // Dupla-face
  await search.fill('Beseeched Fatestone');
  await page.waitForTimeout(300);
  await page.locator('.card-tile', { hasText: 'Beseeched Fatestone' }).first().click();
  const backBtn = dialog.getByRole('button', { name: /Ver verso/ });
  const hasBack = await backBtn.isVisible();
  const frontSrc = await dImg.getAttribute('src');
  let backOk = false;
  let backInfo = '';
  if (hasBack) {
    backInfo = await backBtn.textContent();
    await backBtn.click();
    await page.waitForTimeout(100);
    const img = dialog.locator('img.card-image');
    await img.evaluate((i) =>
      i.complete
        ? true
        : new Promise((r, j) => {
            i.addEventListener('load', r);
            i.addEventListener('error', j);
          }),
    );
    const backSrc = await img.getAttribute('src');
    const w = await img.evaluate((i) => i.naturalWidth);
    backOk =
      backSrc !== frontSrc &&
      w > 0 &&
      (await dialog.getByRole('button', { name: 'Ver frente' }).isVisible());
    backInfo += ` → ${backSrc} (${w}px)`;
    await page.screenshot({ path: OUT + 'desktop-dialog-back.png' });
  }
  ok('verso de carta dupla-face', hasBack && backOk, backInfo);
  await page.keyboard.press('Escape');

  ok('sem erros de console/rede (desktop)', errors.length === 0, errors.slice(0, 5).join(' || '));
  // ---------- 4. Modo offline (cache do IndexedDB, servidor fora) ----------
  await page.route('**/api/**', (r) => r.abort('connectionrefused'));
  await page.reload();
  await page.locator('#results-title').waitFor({ timeout: 15000 });
  await waitFor(
    page,
    () => /offline/.test(document.querySelector('.catalog-status')?.textContent ?? ''),
    null,
    { timeout: 15000 },
  ).catch(() => {});
  const offStatus = await page.locator('.catalog-status').textContent();
  ok(
    'modo offline com cache local',
    /offline/.test(offStatus) && (await resultsCount(page)) === CARDS,
    offStatus.trim(),
  );
  await page.screenshot({ path: OUT + 'offline.png' });
  await page.unroute('**/api/**');
  await page.locator('.catalog-status').getByRole('button', { name: 'Tentar novamente' }).click();
  await waitFor(
    page,
    () => !/offline|verificando/.test(document.querySelector('.catalog-status')?.textContent ?? ''),
    null,
    { timeout: 15000 },
  ).catch(() => {});
  const backOnline = await page.locator('.catalog-status').textContent();
  ok('"Tentar novamente" sai do modo offline', !/offline/.test(backOnline), backOnline.trim());

  // Segunda carga com cache: rápida e sem baixar /api/catalog
  const catalogDownloads = [];
  page.on('request', (r) => r.url().endsWith('/api/catalog') && catalogDownloads.push(r.url()));
  const t1 = Date.now();
  await page.reload();
  await page.locator('#results-title').waitFor();
  const cachedMs = Date.now() - t1;
  await page.waitForTimeout(800);
  ok(
    'recarga usa o cache (sem baixar o catálogo de novo)',
    catalogDownloads.length === 0,
    `grade em ${cachedMs} ms`,
  );
  await ctx.close();
}

// ---------- 2. Erro sem cache e sem servidor, depois recuperação ----------
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.route('**/api/**', (r) => r.abort('connectionrefused'));
  await page.goto(BASE);
  await page.getByRole('heading', { name: 'Catálogo indisponível' }).waitFor({ timeout: 15000 });
  const msg = await page.locator('.panel').textContent();
  ok(
    'erro sem cache nem servidor',
    /Não foi possível carregar o catálogo. Confira sua conexão/.test(msg),
    msg.trim(),
  );
  await page.screenshot({ path: OUT + 'error.png' });
  await page.unroute('**/api/**');
  await page.locator('.panel').getByRole('button', { name: 'Tentar novamente' }).click();
  await page.locator('#results-title').waitFor({ timeout: 15000 });
  ok('"Tentar novamente" recupera após erro', (await resultsCount(page)) === CARDS);
  await ctx.close();
}

// ---------- 3. Servidor sincronizando (503) → nova tentativa automática ----------
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  let n = 0;
  await page.route('**/api/catalog/meta', (r) => {
    n += 1;
    if (n <= 2)
      return r.fulfill({
        status: 503,
        body: '{"error":"syncing"}',
        contentType: 'application/json',
      });
    return r.continue();
  });
  const t0 = Date.now();
  await page.goto(BASE);
  await page.getByText(/Nova tentativa automática/).waitFor({ timeout: 10000 });
  const waitMsg = await page.locator('.panel').textContent();
  await page.screenshot({ path: OUT + 'syncing.png' });
  await page.locator('#results-title').waitFor({ timeout: 30000 });
  ok(
    'nova tentativa automática durante a sincronização',
    n === 3 && (await resultsCount(page)) === CARDS,
    `${n} chamadas a /meta, carregou em ${Date.now() - t0} ms; msg: "${waitMsg.trim().slice(0, 90)}…"`,
  );
  await ctx.close();
}

// ---------- 5. Celular ----------
for (const vp of [
  { width: 360, height: 740, name: 'mobile-360' },
  { width: 390, height: 844, name: 'mobile-390' },
  { width: 768, height: 1024, name: 'tablet-768' },
]) {
  const ctx = await browser.newContext({
    viewport: vp,
    isMobile: vp.width < 700,
    hasTouch: vp.width < 700,
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  const errors = watch(page, vp.name);
  await page.goto(BASE);
  await page.locator('#results-title').waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);
  const overflow = async () => {
    const o = await horizontalOverflow(page);
    return { scrollW: o.scrollWidth, w: o.width, offenders: o.offenders };
  };
  let o = await overflow();
  ok(
    `${vp.name}: sem rolagem horizontal (grade)`,
    o.scrollW <= o.w,
    `${o.scrollW}/${o.w} ${o.offenders.join(', ')}`,
  );
  await page.screenshot({ path: OUT + `${vp.name}-grid.png` });
  const toggle = page.locator('.filters-toggle');
  if (await toggle.isVisible()) {
    await toggle.click();
    await page.waitForTimeout(200);
    const filtersVisible = await page.locator('#catalog-filters').isVisible();
    o = await overflow();
    ok(
      `${vp.name}: filtros abrem sem rolagem horizontal`,
      filtersVisible && o.scrollW <= o.w,
      `${o.scrollW}/${o.w} ${o.offenders.join(', ')}`,
    );
    await page.screenshot({ path: OUT + `${vp.name}-filters.png`, fullPage: false });
    await toggle.click();
  }
  await page.locator('.card-tile').first().click();
  await page.waitForTimeout(400);
  const dlg = await page.evaluate(() => {
    const d = document.querySelector('dialog.card-dialog');
    const r = d.getBoundingClientRect();
    return {
      open: d.open,
      left: r.left,
      right: r.right,
      w: document.documentElement.clientWidth,
      sw: d.scrollWidth,
      cw: d.clientWidth,
    };
  });
  ok(
    `${vp.name}: diálogo cabe na tela`,
    dlg.open && dlg.left >= 0 && dlg.right <= dlg.w && dlg.sw <= dlg.cw,
    JSON.stringify(dlg),
  );
  await page.screenshot({ path: OUT + `${vp.name}-dialog.png` });
  ok(`${vp.name}: sem erros de console/rede`, errors.length === 0, errors.slice(0, 3).join(' || '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
