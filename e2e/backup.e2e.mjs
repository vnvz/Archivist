// Verificação ponta a ponta do backup completo (2026-12-05): baixar tudo de um navegador,
// restaurar em outro (prévia, nada sobrescrito, restaurar duas vezes não muda nada), os
// arquivos que não são backup e o bloqueio no endereço antigo (archivist-ga.vercel.app),
// servido pelo servidor local por interceptação de rede (o app vê o hostname real).
// Requer `bun run dev` em execução. Uso: bun run e2e:backup
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE, SHOTS, collectErrors, createReport, launchBrowser } from './lib.mjs';

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();
const dir = mkdtempSync(join(tmpdir(), 'archivist-backup-e2e-'));
const OLD = 'https://archivist-ga.vercel.app';
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

/** axe (WCAG 2.1 A/AA) na página, depois das animações de abertura. */
async function audit(page) {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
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
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
  });
}

async function createDeck(page, name) {
  await page.goto(`${BASE}#/decks`);
  await page.getByRole('button', { name: 'Novo deck' }).click();
  const modal = page.locator('dialog.modal[open]');
  await modal.getByLabel('Nome').fill(name);
  await modal.getByRole('radio', { name: 'Standard' }).check();
  await modal.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
}

async function createWantlist(page, name) {
  await page.goto(`${BASE}#/wants`);
  await page.getByRole('button', { name: 'Nova wantlist' }).first().click();
  await page.locator('dialog.modal[open]').getByLabel('Nome').fill(name);
  await page.getByRole('button', { name: 'Criar wantlist' }).click();
  await page.locator('.want-entries, .empty-deck').first().waitFor();
}

async function chooseFile(page, path) {
  await page.locator('.backup-panel input[type="file"]').setInputFiles(path);
}

// Torneio com foto gravado direto no banco do navegador (mesmo formato do app; o registro é
// o "torneio real" dos casos do banco). A foto tem os 256 valores de byte, para conferir que
// a ida e volta em base64 não altera nada.
const TOURNAMENT = {
  schemaVersion: 2,
  id: 'tour-backup',
  name: 'Torneio do backup',
  date: '2026-11-20',
  location: '',
  format: 'STANDARD',
  deck: null,
  list: {
    kind: 'photo',
    photoId: 'foto-backup',
    mime: 'image/webp',
    width: 16,
    height: 16,
    bytes: 256,
    savedAt: '2026-11-29T12:00:00.000Z',
  },
  placement: '',
  playerCount: null,
  notes: '',
  rounds: [
    {
      id: 'r1',
      label: '',
      stage: 'swiss',
      opponentName: '',
      opponentChampion: { cardId: 'GKEpAulogu', name: 'Silvie, Loved by All' },
      opponentDeckName: '',
      matchType: 'bo3',
      games: { wins: 2, losses: 0, draws: 0 },
      firstGameStart: null,
      result: 'win',
      comment: '',
    },
  ],
  finished: false,
  createdAt: '2026-11-29T12:00:00.000Z',
  updatedAt: '2026-11-29T12:00:00.000Z',
  revision: 1,
};
const PHOTO_BYTES = Array.from({ length: 256 }, (_, i) => i);

/** Grava o torneio e a foto no banco do navegador (funções normais: vale também sob a CSP). */
const seedTournament = (page) =>
  page.evaluate(
    ([tournament, bytes]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('ga-deckbuilder-user');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['tournaments', 'tournamentPhotos'], 'readwrite');
          tx.objectStore('tournaments').put(tournament);
          tx.objectStore('tournamentPhotos').put({
            photoId: 'foto-backup',
            blob: new Blob([new Uint8Array(bytes)], { type: 'image/webp' }),
            mime: 'image/webp',
            uploadedFor: [],
            deleteFor: [],
          });
          tx.oncomplete = () => {
            db.close();
            resolve(true);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [TOURNAMENT, PHOTO_BYTES],
  );

/** Bytes da foto restaurada (`null` se não está no navegador). */
const readPhoto = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('ga-deckbuilder-user');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const get = db
            .transaction('tournamentPhotos')
            .objectStore('tournamentPhotos')
            .get('foto-backup');
          get.onsuccess = async () => {
            const blob = get.result?.blob;
            db.close();
            resolve(blob ? Array.from(new Uint8Array(await blob.arrayBuffer())) : null);
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );

const statusText = (page) => page.locator('.backup-panel').nth(1).innerText();

let backupPath = '';

// ---------- 1. Baixar tudo de um navegador com dados ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'origem');
  await createDeck(page, 'Deck do backup');
  await createWantlist(page, 'Wantlist do backup');
  await seedTournament(page);

  await page.goto(`${BASE}#/backup`);
  await page.getByRole('heading', { name: 'Backup', level: 2 }).waitFor();
  ok('título da aba', (await page.title()).startsWith('Backup'), await page.title());
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar backup completo' }).click(),
  ]);
  ok(
    'nome do arquivo',
    /^archivist-backup-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()),
    download.suggestedFilename(),
  );
  backupPath = join(dir, download.suggestedFilename());
  await download.saveAs(backupPath);
  const file = JSON.parse(readFileSync(backupPath, 'utf8'));
  ok('formato e versão', file.format === 'archivist-backup' && file.version === 1);
  ok(
    'deck e wantlist no arquivo',
    file.records.deck.length === 1 &&
      file.records.deck[0].name === 'Deck do backup' &&
      file.records.wantlist.length === 1 &&
      file.records.wantlist[0].name === 'Wantlist do backup',
  );
  ok(
    'torneio e a foto citada no arquivo',
    file.records.tournament.length === 1 &&
      file.photos.length === 1 &&
      file.photos[0].photoId === 'foto-backup',
  );
  await page.getByText('Backup baixado: 1 deck, 1 wantlist, 1 torneio e 1 foto.').waitFor();
  ok('resumo do que foi baixado', true);
  ok('sem erros no console (origem)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- 2. Restaurar num navegador vazio ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'destino');
  await page.goto(`${BASE}#/import`);
  await page.getByRole('link', { name: 'Restaurar um backup completo' }).click();
  await page.getByRole('heading', { name: 'Backup', level: 2 }).waitFor();
  ok('link da importação abre o backup', page.url().endsWith('#/backup'));

  await chooseFile(page, backupPath);
  await page.getByText('Vai entrar: 1 deck, 1 wantlist, 1 torneio e 1 foto.').waitFor();
  ok('prévia antes de gravar', true);
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click();
  await page.getByText('Restaurado: 1 deck, 1 wantlist, 1 torneio e 1 foto.').waitFor();
  ok('restauração concluída', true);
  const photo = await readPhoto(page);
  ok(
    'foto restaurada byte a byte',
    Array.isArray(photo) && photo.length === 256 && photo.every((b, i) => b === PHOTO_BYTES[i]),
  );

  await page.getByRole('link', { name: 'Ir para Meus decks' }).click();
  await page.getByText('Deck do backup').first().waitFor();
  ok('deck aparece em Meus decks', true);
  await page.goto(`${BASE}#/wants`);
  await page.getByText('Wantlist do backup').first().waitFor();
  ok('wantlist aparece em Wantlists', true);
  await page.goto(`${BASE}#/tournaments`);
  await page.getByText('Torneio do backup').first().waitFor();
  ok('torneio aparece em Torneios', true);

  // Restaurar o mesmo arquivo de novo: nada muda, nada é sobrescrito.
  await page.goto(`${BASE}#/backup`);
  await chooseFile(page, backupPath);
  await page.getByText('Tudo o que está neste arquivo já está neste navegador.').waitFor();
  ok(
    'segunda restauração não tem o que gravar',
    (await page.getByRole('button', { name: 'Restaurar', exact: true }).count()) === 0,
  );
  ok('avisa o que já existe', (await statusText(page)).includes('3 itens já estão aqui'));

  // Backup antigo, só de decks (texto): aponta para a importação de decklist.
  const deckBackup = join(dir, 'decks.txt');
  writeFileSync(deckBackup, 'GADB1;Teste;STANDARD;DGKEpAulogu4\n');
  await chooseFile(page, deckBackup);
  await page.getByText('Este é um backup só de decks.', { exact: false }).waitFor();
  ok('backup só de decks indica a importação', true);

  const other = join(dir, 'outro.json');
  writeFileSync(other, '{"format":"outra-coisa"}');
  await chooseFile(page, other);
  await page.getByText('Este arquivo não é um backup do Archivist.').waitFor();
  ok('JSON qualquer é recusado', true);

  const newer = join(dir, 'novo.json');
  writeFileSync(newer, '{"format":"archivist-backup","version":99}');
  await chooseFile(page, newer);
  await page.getByText('versão mais nova do site', { exact: false }).waitFor();
  ok('backup de versão mais nova é recusado', true);

  ok('sem erros no console (destino)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- 3. Bloqueio no endereço antigo ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const local = BASE.replace(/\/$/, '');
  await ctx.route(`${OLD}/**`, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${local}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
  const page = await ctx.newPage();
  await page.goto(`${OLD}/#/decks`);
  const blocker = page.locator('dialog.moved-blocker');
  await blocker.waitFor();
  ok('bloqueio aparece no endereço antigo', await blocker.evaluate((d) => d.open));
  ok('é modal (resto da página inerte)', await blocker.evaluate((d) => d.matches(':modal')));
  // Várias vezes seguidas: o Chrome só deixa cancelar o primeiro Esc sem interação no meio
  // (o segundo fechava o bloqueio; achado pelo usuário em 2026-12-05).
  let openAfterEsc = true;
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    openAfterEsc &&= await blocker.evaluate((d) => d.open && d.matches(':modal'));
  }
  ok('Esc não fecha, nem apertado várias vezes', openAfterEsc);
  // Rede de segurança para navegadores sem `closedby`: se fechar, reabre modal.
  const reopened = await blocker.evaluate(async (d) => {
    d.removeAttribute('closedby');
    d.close();
    await new Promise((r) => setTimeout(r, 50));
    const result = d.open && d.matches(':modal');
    d.setAttribute('closedby', 'none');
    return result;
  });
  ok('se fechar por outro caminho, reabre', reopened);
  ok(
    'link leva à restauração no novo endereço',
    (await blocker
      .getByRole('link', { name: 'Ir para archivist.moe e restaurar' })
      .getAttribute('href')) === 'https://archivist.moe/#/backup',
  );
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    blocker.getByRole('button', { name: 'Baixar backup completo' }).click(),
  ]);
  const path = join(dir, 'antigo.json');
  await download.saveAs(path);
  ok(
    'backup baixado pelo bloqueio é válido',
    JSON.parse(readFileSync(path, 'utf8')).format === 'archivist-backup',
  );
  const done = blocker.getByText('Backup baixado. Agora restaure em archivist.moe.');
  await done.waitFor();
  ok('confirma o download', true);
  const gap =
    (await done.boundingBox()).y -
    (await blocker
      .locator('.moved-blocker__actions')
      .evaluate((e) => e.getBoundingClientRect().bottom));
  ok('confirmação afastada dos botões', gap >= 8, `${Math.round(gap)} px`);
  await page.screenshot({ path: `${SHOTS}moved-blocker.png` });
  const violations = await audit(page);
  ok('axe no bloqueio', violations.length === 0, violations.join(' | '));
  await ctx.close();
}

// ---------- 4. axe na tela de backup, nos três temas, com a prévia aberta ----------
for (const theme of ['light', 'dark', 'midnight']) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await ctx.addInitScript((t) => {
    try {
      localStorage.setItem('ga-theme', t);
    } catch {
      // about:blank
    }
  }, theme);
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/backup`);
  await chooseFile(page, backupPath);
  await page.getByRole('button', { name: 'Restaurar', exact: true }).waitFor();
  const violations = await audit(page);
  ok(`[${theme}] axe na tela de backup`, violations.length === 0, violations.join(' | '));
  await ctx.close();
}

// ---------- 5. No endereço novo não há bloqueio ----------
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}#/decks`);
  await page.getByRole('heading', { name: 'Meus decks' }).waitFor();
  ok(
    'sem bloqueio fora do endereço antigo',
    (await page.locator('dialog.moved-blocker').count()) === 0,
  );
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
