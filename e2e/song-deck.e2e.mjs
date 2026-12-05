// Verificação ponta a ponta do Song Deck (2026-12-05): a zona aparece com a
// Casella, Volant Songstress (Lv.1) no Material Deck, recebe as Songs pelo
// "Adicionar ao deck", fica gravada (esquema 6) e a validação acusa Songs sem a
// Casella. Requer `bun run dev` em execução. Uso: bun run e2e:song-deck
import { BASE, collectErrors, createReport, launchBrowser, waitFor, zoneCount } from './lib.mjs';

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

const CASELLA = 'Casella, Volant Songstress';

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
  await page.getByRole('searchbox', { name: 'Buscar cartas' }).fill(text);
  await waitFor(page, () => !document.querySelector('.catalog-results[aria-busy="true"]'));
}

const addButton = (page, card, zoneLabel) =>
  page.getByRole('button', { name: `Adicionar ${card} em ${zoneLabel}`, exact: true }).first();

const songZone = (page) => page.locator('#zone-song');

{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page, 'desktop');

  // Standard sem Casella: sem Song Deck.
  await createDeck(page, 'Sem Casella', 'Standard');
  await page.locator('#zone-main').waitFor();
  ok('Standard sem Casella: Song Deck escondido', (await songZone(page).count()) === 0);

  // Draft: a Casella Lv.1 libera a zona.
  const id = await createDeck(page, 'Casella Songs', 'Draft');
  ok('Draft novo: Song Deck escondido', (await songZone(page).count()) === 0);
  await searchInEditor(page, CASELLA);
  await addButton(page, CASELLA, 'Material Deck').click();
  await songZone(page)
    .waitFor({ timeout: 5000 })
    .catch(() => {});
  ok('Casella no Material libera o Song Deck', (await songZone(page).count()) === 1);
  ok('título da zona', ((await songZone(page).textContent()) ?? '').includes('Song Deck'));

  // "Adicionar ao deck" leva a Song para o Song Deck.
  await searchInEditor(page, 'Chromatic');
  await addButton(page, 'Chromatic', 'Song Deck').click();
  await searchInEditor(page, 'Re:Spark');
  await addButton(page, 'Re:Spark', 'Song Deck').click();
  ok('Songs entram no Song Deck', (await zoneCount(page, 'song')) === 2);
  ok('Main Deck continua vazio', (await zoneCount(page, 'main')) === 0);

  const stored = await waitStored(page, id, (d) => (d.zones.song ?? []).length === 2);
  ok(
    'gravado no esquema 6, com a zona song',
    stored?.schemaVersion === 6 &&
      stored.zones.song.map((e) => e.nameSnapshot).join('|') === 'Chromatic|Re:Spark',
    JSON.stringify(stored?.zones.song),
  );

  const issues = () =>
    page
      .locator('.deck-summary .validation__issues')
      .textContent()
      .catch(() => '');
  const lockedMessage = `Song Deck só pode ser usado com ${CASELLA} no Material Deck.`;
  // Com a Casella: a lista de erros (Main e Spirit faltando) não cita a zona trancada.
  await page.locator('.deck-summary__item--validation').click();
  await page.locator('.deck-summary .validation__issues').waitFor();
  const withCasella = await issues();
  ok(
    'com a Casella, sem erro de zona trancada',
    withCasella.length > 0 && !withCasella.includes(lockedMessage),
    withCasella,
  );

  // Sem a Casella: a zona continua visível (com as cartas) e a validação acusa.
  await page
    .getByRole('button', { name: `Remover uma cópia de ${CASELLA} de Material Deck`, exact: true })
    .first()
    .click();
  await waitStored(page, id, (d) => d.zones.material.length === 0);
  ok(
    'sem a Casella, o Song Deck com cartas continua visível',
    (await songZone(page).count()) === 1,
  );
  await waitFor(
    page,
    (msg) =>
      document.querySelector('.deck-summary .validation__issues')?.textContent?.includes(msg),
    lockedMessage,
  ).catch(() => {});
  ok(
    'validação acusa Songs sem a Casella',
    (await issues()).includes(lockedMessage),
    await issues(),
  );

  // Reabrir: a zona volta igual.
  await page.reload();
  await page.locator('.deck-editor').waitFor();
  ok('reabrir mantém as Songs', (await zoneCount(page, 'song')) === 2);

  ok('sem erros no console', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
process.exit(report.finish());
