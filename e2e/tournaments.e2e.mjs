// Log de torneios (spec 09; redesign de 2026-11-28): criar torneio; rodadas pela folha em duas
// etapas (tipo e dados): vitória, derrota com placar incoerente, bye, no show; Champion do
// catálogo pelo carrossel; dado; estatísticas; persistência; finalizar e reabrir; exportação sem
// nomes de oponentes por padrão; foto da lista; excluir com desfazer; celular (barra de abas,
// botão "+", alvos de toque) e axe.
// Requer `bun run dev` em execução. Uso: bun run e2e:tournaments
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  BASE,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
  waitFor,
} from './lib.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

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

const dialog = (page) => page.locator('dialog.modal[open]');
const roundCards = (page) => page.locator('.round-card');

async function createTournament(page, name) {
  await page.goto(`${BASE}#/tournaments`);
  await page.getByRole('button', { name: 'Novo torneio' }).first().click();
  await dialog(page).getByLabel('Nome do torneio').fill(name);
  await dialog(page).getByRole('button', { name: 'Criar torneio' }).click();
  await page.locator('.tournament-editor').waitFor({ timeout: 30000 });
}

/** Abre a folha de rodada nova e escolhe o tipo (Normal, Playoff, Bye, No show). */
async function openNewRound(page, kind = 'Normal') {
  await page.getByRole('button', { name: 'Adicionar rodada' }).click();
  await dialog(page).locator('.round-kind').waitFor();
  await dialog(page)
    .getByRole('button', { name: new RegExp(`^${kind}`) })
    .click();
  await dialog(page).locator('.round-form').waitFor();
  return dialog(page);
}

async function openScore(form) {
  const details = form.locator('.round-form__more');
  if (!(await details.evaluate((d) => d.open))) await details.locator('summary').click();
}

async function save(page, form, count) {
  await form.getByRole('button', { name: 'Salvar rodada' }).click();
  await waitFor(page, (n) => document.querySelectorAll('.round-card').length === n, count);
}

// ---------- Desktop ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1000 } });
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());
  const errors = collectErrors(page, 'desktop');
  await page.goto(`${BASE}#/tournaments`);
  await page.getByText('Nenhum torneio ainda').waitFor({ timeout: 30000 });
  ok('lista vazia explica como começar', true);
  ok(
    'item "Torneios" na navegação',
    (await page.locator('.app-nav a[aria-current="page"]').textContent()).includes('Torneios'),
  );
  const listViolations = await audit(page, 'main');
  ok('axe: lista vazia', listViolations.length === 0, listViolations.join(' | '));

  await createTournament(page, 'Liga da loja');
  ok(
    'criar abre o torneio (título no topo)',
    (await page.locator('.tournament-top__name').textContent()) === 'Liga da loja',
  );

  // Etapa 1 da folha: o tipo da rodada.
  await page.getByRole('button', { name: 'Adicionar rodada' }).click();
  await dialog(page).locator('.round-kind').waitFor();
  ok(
    'folha da rodada: escolher o tipo (Normal, Playoff, Bye, No show)',
    (await dialog(page).locator('.round-kind__option').count()) === 4,
  );
  const kindViolations = await audit(page, 'dialog[open]');
  ok('axe: escolha do tipo', kindViolations.length === 0, kindViolations.join(' | '));
  await dialog(page)
    .getByRole('button', { name: /^Normal/ })
    .click();

  // Rodada 1: vitória 2-1-0, Champion do carrossel, ganhou o dado, nome do oponente.
  let form = dialog(page);
  await form.locator('.round-form').waitFor();
  ok(
    'rodada nova: vitória e Bo3 por padrão',
    (await form.getByRole('radio', { name: 'Vitória' }).getAttribute('aria-checked')) === 'true' &&
      (await form
        .locator('.round-form__more [role="radio"]', { hasText: 'Bo3' })
        .getAttribute('aria-checked')) === 'true',
  );
  await waitFor(page, () => document.querySelectorAll('.champion-picker__option').length > 0);
  const firstChampion = form.locator('.champion-picker__option').first();
  const champion = (await firstChampion.locator('.champion-picker__name').textContent()) ?? '';
  await firstChampion.click();
  ok(
    'Champion pelo carrossel (com arte), sem aviso de "digitado"',
    (await firstChampion.getAttribute('aria-pressed')) === 'true' &&
      (await form.locator('.champion-picker__option img').count()) > 0 &&
      (await form.getByText(/\(digitado\)/).count()) === 0,
    champion,
  );
  await form.getByRole('radio', { name: 'Ganhei' }).click();
  await openScore(form);
  await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).click();
  await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).click();
  await form.getByRole('button', { name: 'Jogos perdidos: mais um' }).click();
  await form.getByLabel('Nome do oponente (opcional)').fill('Bruno Teste');
  const formViolations = await audit(page, 'dialog[open]');
  ok('axe: formulário de rodada', formViolations.length === 0, formViolations.join(' | '));
  await save(page, form, 1);
  const first = await roundCards(page).first().innerText();
  ok(
    'rodada 1: Champion, oponente, placar e selos (dado, 1º, V)',
    first.includes(champion) &&
      first.includes('Bruno Teste') &&
      first.includes('2-1-0') &&
      first.includes('Ganhou o dado') &&
      first.includes('1º') &&
      first.includes('Vitória'),
    first.replace(/\s+/g, ' '),
  );

  // Rodada 2: derrota com placar 2-0 → só avisa; Champion digitado.
  form = await openNewRound(page);
  await form.getByRole('radio', { name: 'Derrota' }).click();
  await openScore(form);
  await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).click();
  await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).click();
  ok(
    'placar incoerente com o resultado: aviso, sem corrigir',
    (await form.getByText(/O placar não bate com o resultado/).count()) === 1 &&
      (await form.getByRole('radio', { name: 'Derrota' }).getAttribute('aria-checked')) === 'true',
  );
  await form.getByLabel('Champion do oponente').fill('Campeão inventado');
  ok(
    'Champion sem correspondência: usa o nome digitado',
    (await form.getByText('Usar “Campeão inventado” (digitado)').count()) === 1,
  );
  await form.getByRole('radio', { name: 'Perdi' }).click();
  await save(page, form, 2);

  // Trocar o tipo antes de salvar: bye esconde o oponente; voltar devolve o que estava.
  form = await openNewRound(page);
  await form.getByLabel('Nome do oponente (opcional)').fill('Ninguém');
  await form.getByRole('button', { name: /Trocar o tipo/ }).click();
  await form.getByRole('button', { name: /^Bye/ }).click();
  ok(
    'bye: sem oponente, placar nem dado',
    (await form.getByLabel('Nome do oponente (opcional)').count()) === 0 &&
      (await form.getByText('Ganhou o dado?').count()) === 0,
  );
  await form.getByRole('button', { name: /Trocar o tipo/ }).click();
  await form.getByRole('button', { name: /^Normal/ }).click();
  ok(
    'voltar do bye antes de salvar devolve o que estava preenchido',
    (await form.getByLabel('Nome do oponente (opcional)').inputValue()) === 'Ninguém',
  );
  await form.getByRole('button', { name: /Trocar o tipo/ }).click();
  await form.getByRole('button', { name: /^Bye/ }).click();
  await save(page, form, 3);

  // Rodada 4: no show, guardando o nome do oponente.
  form = await openNewRound(page, 'No show');
  ok(
    'no show: oponente fica, sem dado nem resultado',
    (await form.getByLabel('Nome do oponente (opcional)').count()) === 1 &&
      (await form.getByRole('radio', { name: 'Derrota' }).count()) === 0,
  );
  await form.getByLabel('Nome do oponente (opcional)').fill('Carla');
  await save(page, form, 4);

  // Bo1: no máximo 1 jogo.
  form = await openNewRound(page);
  await openScore(form);
  await form.getByRole('radio', { name: 'Bo1' }).click();
  await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).click();
  ok(
    'Bo1: o placar para em 1 jogo',
    !(await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).isEnabled()),
  );
  await form.getByRole('button', { name: 'Cancelar' }).click();
  ok('cancelar não grava a rodada', (await roundCards(page).count()) === 4);

  // Topo: retrospecto com bye e no show.
  const hero = await page.locator('.tournament-hero').innerText();
  ok(
    'topo: retrospecto 3-1, com 1 bye e 1 no show',
    hero.includes('3-1') && hero.includes('3-1-0, com 1 bye e 1 no show'),
    hero.replace(/\s+/g, ' '),
  );
  await page.locator('.tournament-stats-details > summary').click();
  const stats = await page.locator('.tournament-stats-details').innerText();
  ok(
    'estatísticas: % com a fórmula e o dado',
    stats.includes('75% · 4 partidas') &&
      stats.includes('Vitórias ÷ partidas') &&
      stats.includes('50% · 2 partidas'),
    stats.replace(/\s+/g, ' ').slice(0, 400),
  );

  // Foto da lista: gerada no navegador, preparada e guardada só aqui (sem conta).
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1500;
    c.height = 2400;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    g.font = '64px sans-serif';
    for (let i = 0; i < 30; i++) g.fillText(`4x Carta ${i}`, 80, 120 + i * 72);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('.list-used__upload input[type=file]').setInputFiles({
    name: 'lista.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  const photo = page.getByRole('img', { name: 'Foto da lista usada' });
  await photo.waitFor({ timeout: 15000 });
  const dims = await photo.evaluate((img) => ({ w: img.naturalWidth, h: img.naturalHeight }));
  ok(
    'foto: redimensionada para no máximo 2000 px, guardada neste navegador',
    Math.max(dims.w, dims.h) <= 2000 &&
      (await page.getByText('Salva só neste navegador (sem conta).').count()) === 1,
    JSON.stringify(dims),
  );

  // Persistência.
  await page.waitForTimeout(1500);
  await page.reload();
  await page.locator('.tournament-editor').waitFor({ timeout: 30000 });
  ok(
    'recarregar mantém rodadas e foto',
    (await roundCards(page).count()) === 4 &&
      (await page.getByRole('img', { name: 'Foto da lista usada' }).count()) === 1,
  );
  const editorViolations = await audit(page, 'main');
  ok('axe: torneio', editorViolations.length === 0, editorViolations.join(' | '));

  // Finalizar: só leitura até reabrir.
  await page.getByRole('button', { name: 'Mais ações do torneio' }).click();
  await page.getByRole('button', { name: 'Finalizar torneio' }).click();
  ok(
    'finalizado: sem "Adicionar rodada" e rodadas sem edição',
    (await page.getByRole('button', { name: 'Adicionar rodada' }).count()) === 0 &&
      (await page.locator('button.round-card__main').count()) === 0 &&
      (await page.getByRole('button', { name: /Finalizado\. Reabra para editar/ }).count()) === 1,
  );
  await page.waitForTimeout(1500);
  await page.reload();
  await page.locator('.tournament-editor').waitFor({ timeout: 30000 });
  ok(
    'finalizado continua após recarregar',
    (await page.getByRole('button', { name: 'Adicionar rodada' }).count()) === 0,
  );
  const finishedViolations = await audit(page, 'main');
  ok('axe: torneio finalizado', finishedViolations.length === 0, finishedViolations.join(' | '));
  await page.getByRole('button', { name: /Finalizado\. Reabra para editar/ }).click();
  ok(
    'reabrir volta a permitir edição',
    (await page.getByRole('button', { name: 'Adicionar rodada' }).count()) === 1,
  );

  // Exportação: abre na imagem; nomes dos oponentes fora por padrão.
  await page.locator('.tournament-bar').getByRole('button', { name: 'Exportar' }).click();
  const exp = dialog(page);
  const sizeNote = exp.locator('.tournament-image .muted.small', { hasText: 'px, PNG' });
  await sizeNote.waitFor({ timeout: 20000 });
  const firstSize = await sizeNote.innerText();
  ok(
    'imagem: gerada em 2160 px de largura, chaves no padrão',
    firstSize.startsWith('2160×') &&
      (await exp.getByRole('switch', { name: 'Nome do torneio' }).isChecked()) &&
      (await exp.getByRole('switch', { name: 'Comentários das rodadas' }).isChecked()) &&
      !(await exp.getByRole('switch', { name: 'Nomes dos oponentes' }).isChecked()) &&
      (await exp.getByRole('switch', { name: 'Decklist' }).isDisabled()),
    firstSize,
  );
  const [pngDownload] = await Promise.all([
    page.waitForEvent('download'),
    exp.getByRole('button', { name: 'Baixar imagem' }).click(),
  ]);
  const pngBytes = readFileSync(await pngDownload.path());
  ok(
    'imagem: baixa um PNG com o nome do torneio',
    pngBytes.subarray(1, 4).toString() === 'PNG' &&
      pngDownload.suggestedFilename().endsWith('.png'),
    pngDownload.suggestedFilename(),
  );
  await exp.getByRole('switch', { name: 'Nome do torneio' }).uncheck();
  await exp.getByText('Gerando imagem…').waitFor({ state: 'detached', timeout: 20000 });
  ok(
    'imagem: desligar uma chave refaz a prévia sem erro',
    !(await exp.getByRole('switch', { name: 'Nome do torneio' }).isChecked()) &&
      (await exp.locator('.alert--error').count()) === 0 &&
      (await sizeNote.isVisible()),
  );
  const imageViolations = await audit(page, 'dialog[open]');
  ok('axe: exportar imagem', imageViolations.length === 0, imageViolations.join(' | '));
  await exp.getByRole('tab', { name: 'Texto e CSV' }).click();
  const names = exp.getByLabel('Incluir nomes dos oponentes');
  ok('exportar: "Incluir nomes dos oponentes" desmarcado', !(await names.isChecked()));
  const text = await exp.locator('textarea').inputValue();
  ok(
    'texto sem o nome do oponente; com retrospecto',
    !text.includes('Bruno') && text.includes('3-1-0, com 1 bye e 1 no show'),
    text.slice(0, 200),
  );
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exp.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
  const csv = readFileSync(await download.path(), 'utf8');
  ok(
    'CSV: BOM, uma linha por rodada, sem nomes de oponentes',
    csv.startsWith('﻿') &&
      csv.trimEnd().split('\r\n').length === 5 &&
      !csv.includes('Bruno') &&
      csv.includes('no show'),
    download.suggestedFilename(),
  );
  await names.check();
  ok(
    'marcar inclui os nomes',
    (await exp.locator('textarea').inputValue()).includes('Bruno Teste'),
  );
  const exportViolations = await audit(page, 'dialog[open]');
  ok('axe: exportação', exportViolations.length === 0, exportViolations.join(' | '));
  await exp.getByRole('button', { name: 'Fechar' }).last().click();

  // Lista: cartão com retrospecto; excluir (menu do cartão) com desfazer.
  await page.getByRole('link', { name: 'Torneios' }).first().click();
  await page.locator('.tournament-card').waitFor();
  const card = await page.locator('.tournament-card').innerText();
  ok('cartão mostra o retrospecto', card.includes('3-1') && card.includes('1 no show'), card);
  await page.locator('.tournament-stats-panel > summary').click();
  const listStats = await page.locator('.tournament-stats-panel').innerText();
  ok('estatísticas gerais na lista', listStats.includes('75% · 4 partidas'));
  const cardViolations = await audit(page, 'main');
  ok('axe: lista com cartões', cardViolations.length === 0, cardViolations.join(' | '));
  await page
    .locator('.tournament-card')
    .getByRole('button', { name: 'Mais ações do torneio' })
    .click();
  await page.locator('.tournament-card').getByRole('button', { name: 'Excluir' }).click();
  await page.locator('.deletion-toast-region').getByRole('button', { name: 'Desfazer' }).click();
  ok('excluir tem desfazer', (await page.locator('.tournament-card').count()) === 1);

  ok('desktop: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- Celular ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'celular');
  await page.goto(`${BASE}#/tournaments`);
  await page.getByText('Nenhum torneio ainda').waitFor({ timeout: 30000 });
  const tabs = await page
    .locator('.app-nav .app-nav__link')
    .evaluateAll((links) =>
      links.filter((a) => getComputedStyle(a).display !== 'none').map((a) => a.textContent.trim()),
    );
  ok(
    'celular: barra com 5 abas, Torneios no lugar de Tierlists',
    tabs.length === 5 &&
      tabs.some((t) => t.includes('Torneios')) &&
      !tabs.some((t) => t.includes('Tierlists')),
    tabs.join(', '),
  );
  await createTournament(page, 'Celular');
  await page.getByRole('link', { name: 'Torneios' }).first().click();
  await page.locator('.tournament-card').waitFor();
  const fab = await page
    .locator('.tournament-list__new')
    .evaluate((b) => ({ position: getComputedStyle(b).position, w: b.offsetWidth }));
  ok('celular: "Novo torneio" é o botão flutuante "+"', fab.position === 'fixed' && fab.w >= 56);
  await page.locator('.tournament-card__name').click();
  await page.locator('.tournament-editor').waitFor();
  await page.getByRole('button', { name: 'Adicionar rodada' }).tap();
  await dialog(page).locator('.round-kind').waitFor();
  await page.waitForTimeout(400);
  const sheet = await dialog(page).evaluate((d) => {
    const r = d.getBoundingClientRect();
    return { bottom: Math.round(innerHeight - r.bottom), width: Math.round(r.width) };
  });
  ok(
    'celular: a rodada abre numa folha presa ao rodapé',
    sheet.bottom <= 1 && sheet.width >= 389,
    JSON.stringify(sheet),
  );
  await dialog(page)
    .getByRole('button', { name: /^Normal/ })
    .tap();
  const form = dialog(page);
  await form.locator('.round-form').waitFor();
  const small = await form
    .locator('.round-choice__option, .round-form__kind, .champion-picker__option')
    .evaluateAll(
      // Tamanho de layout (a animação de abertura move o conteúdo).
      (els) =>
        els.filter((el) => el.offsetWidth > 0 && (el.offsetWidth < 44 || el.offsetHeight < 44))
          .length,
    );
  ok('celular: alvos de toque com pelo menos 44 px', small === 0, `${small} menores`);
  await form.getByRole('radio', { name: 'Derrota' }).tap();
  await form.getByRole('button', { name: 'Salvar rodada' }).tap();
  await waitFor(page, () => document.querySelectorAll('.round-card').length === 1);
  ok('celular: registrar rodada pelo toque', true);
  const overflow = await horizontalOverflow(page);
  ok(
    'celular: sem rolagem horizontal',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  const bar = await page.locator('.tournament-bar').evaluate((b) => {
    const nav = document.querySelector('.app-nav').getBoundingClientRect();
    return Math.round(nav.top - b.getBoundingClientRect().bottom);
  });
  ok('celular: barra do torneio acima da barra de abas', bar >= 0, `${bar}px`);
  const violations = await audit(page, 'main');
  ok('axe: torneio no celular', violations.length === 0, violations.join(' | '));
  ok('celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
