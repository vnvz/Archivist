// Log de torneios (spec 09): criar torneio, rodadas (vitória, derrota com placar incoerente,
// bye que limpa campos), Champion do catálogo, dado, estatísticas, persistência, exportação
// sem nomes de oponentes por padrão, foto da lista (só neste navegador), excluir com desfazer,
// celular (barra de abas, alvos de toque) e axe.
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

async function createTournament(page, name) {
  await page.goto(`${BASE}#/tournaments`);
  await page.getByRole('button', { name: 'Novo torneio' }).first().click();
  await dialog(page).getByLabel('Nome do torneio').fill(name);
  await dialog(page).getByRole('button', { name: 'Criar torneio' }).click();
  await page.locator('.tournament-editor').waitFor({ timeout: 30000 });
}

async function openNewRound(page) {
  await page.getByRole('button', { name: 'Adicionar rodada' }).click();
  await dialog(page).locator('.round-form').waitFor();
  return dialog(page);
}

const roundRows = (page) => page.locator('.round-row');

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
    'criar abre o editor',
    (await page.locator('.deck-name-input').inputValue()) === 'Liga da loja',
  );

  // Rodada 1: vitória 2-1-0, Champion do catálogo, ganhou o dado, nome do oponente.
  let form = await openNewRound(page);
  ok(
    'rodada nova: vitória e Bo3 por padrão',
    (await form.getByRole('radio', { name: 'Vitória' }).getAttribute('aria-checked')) === 'true' &&
      (await form.getByRole('radio', { name: 'Bo3' }).getAttribute('aria-checked')) === 'true',
  );
  await waitFor(page, () => document.querySelectorAll('datalist option').length > 0);
  const champion = await page.evaluate(
    () => document.querySelector('dialog[open] datalist option')?.getAttribute('value') ?? '',
  );
  await form.getByLabel('Champion do oponente').fill(champion);
  ok(
    'Champion do catálogo reconhecido (sem aviso de "digitado")',
    champion.length > 0 && (await form.getByText(/\(digitado\)/).count()) === 0,
    champion,
  );
  await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).click();
  await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).click();
  await form.getByRole('button', { name: 'Jogos perdidos: mais um' }).click();
  ok(
    'Bo3: ninguém passa de 2 jogos (aviso)',
    (await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).isEnabled()) &&
      (await form.getByText('Num Bo3 ninguém ganha mais de 2 jogos.').count()) === 0,
  );
  await form.getByRole('radio', { name: 'Sim' }).click();
  await form.getByLabel('Nome do oponente (opcional)').fill('Bruno Teste');
  const formViolations = await audit(page, 'dialog[open]');
  ok('axe: formulário de rodada', formViolations.length === 0, formViolations.join(' | '));
  await form.getByRole('button', { name: 'Salvar rodada' }).click();
  await waitFor(page, () => document.querySelectorAll('.round-row').length === 1);
  ok(
    'rodada 1 na lista: vitória, placar e dado',
    /Rodada 1.*Vitória.*2-1-0.*ganhou o dado/s.test(await roundRows(page).first().innerText()),
    await roundRows(page).first().innerText(),
  );

  // Rodada 2: derrota com placar 2-0 → só avisa.
  form = await openNewRound(page);
  await form.getByRole('radio', { name: 'Derrota' }).click();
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
  await form.getByRole('radio', { name: 'Não', exact: true }).click();
  await form.getByRole('button', { name: 'Salvar rodada' }).click();
  await waitFor(page, () => document.querySelectorAll('.round-row').length === 2);

  // Rodada 3: preenche e muda para bye → campos limpos (avisado).
  form = await openNewRound(page);
  await form.getByLabel('Nome do oponente (opcional)').fill('Ninguém');
  await form.getByRole('radio', { name: 'Bye' }).click();
  ok(
    'bye: avisa que limpou e esconde oponente/placar/dado',
    (await form.locator('[aria-live="polite"]').first().textContent()).includes('Mudou para bye') &&
      (await form.getByLabel('Nome do oponente (opcional)').count()) === 0,
  );
  await form.getByRole('radio', { name: 'Vitória' }).click();
  ok(
    'voltar do bye antes de salvar devolve o que estava preenchido',
    (await form.getByLabel('Nome do oponente (opcional)').inputValue()) === 'Ninguém',
  );
  await form.getByRole('radio', { name: 'Bye' }).click();
  await form.getByRole('button', { name: 'Salvar rodada' }).click();
  await waitFor(page, () => document.querySelectorAll('.round-row').length === 3);

  // Bo1: no máximo 1 jogo.
  form = await openNewRound(page);
  await form.getByRole('radio', { name: 'Bo1' }).click();
  await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).click();
  ok(
    'Bo1: o placar para em 1 jogo',
    !(await form.getByRole('button', { name: 'Jogos ganhos: mais um' }).isEnabled()),
  );
  await form.getByRole('button', { name: 'Cancelar' }).click();
  ok('cancelar não grava a rodada', (await roundRows(page).count()) === 3);

  // Estatísticas: 2 vitórias (1 é bye), 1 derrota.
  const stats = await page.locator('.tournament-editor__stats').innerText();
  ok(
    'estatísticas: retrospecto com bye, % com a fórmula e o dado',
    stats.includes('2-1-0, com 1 bye') &&
      stats.includes('67% · 3 partidas') &&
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
    (await roundRows(page).count()) === 3 &&
      (await page.getByRole('img', { name: 'Foto da lista usada' }).count()) === 1,
  );
  const editorViolations = await audit(page, 'main');
  ok('axe: editor do torneio', editorViolations.length === 0, editorViolations.join(' | '));

  // Visualizar: sem controles de edição.
  await page.getByRole('radio', { name: 'Visualizar' }).click();
  ok(
    'Visualizar esconde "Adicionar rodada"',
    (await page.getByRole('button', { name: 'Adicionar rodada' }).count()) === 0,
  );
  await page.getByRole('radio', { name: 'Editar' }).click();

  // Exportação: nomes dos oponentes fora por padrão.
  await page.getByRole('button', { name: 'Exportar' }).click();
  const exp = dialog(page);
  const names = exp.getByLabel('Incluir nomes dos oponentes');
  ok('exportar: "Incluir nomes dos oponentes" desmarcado', !(await names.isChecked()));
  const text = await exp.locator('textarea').inputValue();
  ok(
    'texto sem o nome do oponente; com retrospecto',
    !text.includes('Bruno') && text.includes('2-1-0, com 1 bye'),
    text.slice(0, 200),
  );
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exp.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
  const csv = readFileSync(await download.path(), 'utf8');
  ok(
    'CSV: BOM, uma linha por rodada, sem nomes de oponentes',
    csv.startsWith('﻿') && csv.trimEnd().split('\r\n').length === 4 && !csv.includes('Bruno'),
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

  // Lista: cartão com retrospecto; excluir com desfazer.
  await page.getByRole('link', { name: 'Torneios' }).first().click();
  await page.locator('.tournament-card').waitFor();
  ok(
    'cartão mostra o retrospecto',
    (await page.locator('.tournament-card').innerText()).includes('2-1-0, com 1 bye'),
  );
  const listStats = await page.locator('.tournament-stats-panel').innerText();
  ok('estatísticas gerais na lista', listStats.includes('67% · 3 partidas'));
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
  const form = await openNewRound(page);
  const small = await form.locator('.segmented__item, .tournament-stepper__button').evaluateAll(
    (els) =>
      // Tamanho de layout (a animação de abertura do diálogo escala o conteúdo).
      els.filter((el) => el.offsetWidth > 0 && (el.offsetWidth < 44 || el.offsetHeight < 44))
        .length,
  );
  ok('celular: alvos de toque com pelo menos 44 px', small === 0, `${small} menores`);
  await form.getByRole('radio', { name: 'Derrota' }).tap();
  await form.getByRole('button', { name: 'Salvar rodada' }).tap();
  await waitFor(page, () => document.querySelectorAll('.round-row').length === 1);
  ok('celular: registrar rodada pelo toque', true);
  const overflow = await horizontalOverflow(page);
  ok(
    'celular: sem rolagem horizontal',
    overflow.scrollWidth <= overflow.width,
    JSON.stringify(overflow),
  );
  const violations = await audit(page, 'main');
  ok('axe: editor no celular', violations.length === 0, violations.join(' | '));
  ok('celular: sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
