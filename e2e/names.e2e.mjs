// Filtro de palavrões nos nomes (core/moderation): aviso ao digitar (aria-live), gravação
// barrada ao criar e renomear, nomes antigos que continuam carregando, exportação pedindo
// para renomear, link compartilhado com nome recusado e importação que troca o nome sem
// descartar o deck. Requer o app em execução. Uso: bun run e2e:names
import { BASE, collectErrors, createReport, editorAction, launchBrowser } from './lib.mjs';

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = collectErrors(page, 'names');
const dialog = page.locator('dialog.modal[open]');
const DECK_MESSAGE = 'O nome do deck contém uma palavra que não é permitida';

const deckIdOf = () => decodeURIComponent(new URL(page.url()).hash.split('/')[2] ?? '');

// ---------- Criar: aviso imediato e gravação barrada ----------
await page.goto(`${BASE}#/decks`);
await page.locator('.deck-list').waitFor({ timeout: 30000 });
await page.getByRole('button', { name: 'Novo deck' }).first().click();
const nameInput = dialog.getByLabel('Nome');
await nameInput.fill('P.0.r.r.a');
const live = dialog.locator('.field__error[aria-live="polite"]');
ok(
  'ao digitar: aviso específico, sem repetir o termo, em região aria-live',
  (await live.innerText()).includes(DECK_MESSAGE) &&
    !(await live.innerText()).toLowerCase().includes('porra'),
);
ok('campo marcado como inválido', (await nameInput.getAttribute('aria-invalid')) === 'true');
await dialog.getByRole('button', { name: 'Criar deck' }).click();
await dialog.getByRole('alert').waitFor();
ok(
  'criar com nome recusado: erro e nenhum deck criado',
  (await dialog.getByRole('alert').innerText()).includes(DECK_MESSAGE) &&
    !new URL(page.url()).hash.startsWith('#/decks/'),
);
await nameInput.fill('Scunthorpe Assassin');
ok('nome legítimo que contém um termo: sem aviso', (await live.innerText()) === '');
await dialog.getByRole('button', { name: 'Criar deck' }).click();
await page.locator('.deck-editor').waitFor({ timeout: 30000 });
const deckId = deckIdOf();
ok('nome legítimo: deck criado', deckId !== '');

// ---------- Renomear no editor ----------
const editorName = page.locator('.deck-name-input');
await editorName.fill('merdaaa');
const editorLive = page.locator('.editor-header .field__error');
ok('editor: aviso ao digitar', (await editorLive.innerText()).includes(DECK_MESSAGE));
await editorName.press('Enter');
await page.waitForTimeout(800);
await page.reload();
await page.locator('.deck-editor').waitFor();
ok(
  'editor: nome recusado não é gravado',
  (await page.locator('.deck-name-input').inputValue()) === 'Scunthorpe Assassin',
);

// ---------- Deck antigo (gravado antes do filtro) ----------
await page.evaluate(async (id) => {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('ga-deckbuilder-user');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const store = (mode) => db.transaction('decks', mode).objectStore('decks');
  const deck = await new Promise((resolve) => {
    const get = store('readonly').get(id);
    get.onsuccess = () => resolve(get.result);
  });
  await new Promise((resolve) => {
    const put = store('readwrite').put({ ...deck, name: 'Porra Aggro' });
    put.onsuccess = () => resolve(null);
  });
  db.close();
}, deckId);
await page.goto(`${BASE}#/decks`);
await page.locator('.deck-list').waitFor();
ok(
  'lista: deck antigo continua aparecendo',
  await page.getByText('Porra Aggro').first().isVisible(),
);
await page.goto(`${BASE}#/decks/${encodeURIComponent(deckId)}`);
await page.locator('.deck-editor').waitFor();
ok(
  'editor: deck antigo abre, sem aviso enquanto o nome não muda',
  (await page.locator('.deck-name-input').inputValue()) === 'Porra Aggro' &&
    (await page.locator('.editor-header .field__error').innerText()) === '',
);
await editorAction(page, 'Exportar');
await dialog.getByRole('alert').waitFor();
ok(
  'exportar/compartilhar com nome antigo recusado: pede para renomear',
  (await dialog.getByRole('alert').innerText()).includes('não pode ser compartilhado') &&
    (await dialog.locator('.export-tabs').count()) === 0,
);
await dialog.getByRole('button', { name: 'Renomear' }).click();
await page.waitForFunction(() => document.activeElement?.classList.contains('deck-name-input'));
ok('"Renomear" leva o foco ao nome do deck', true);
await page.locator('.deck-name-input').fill('Silvie Slime');
await page.locator('.deck-name-input').press('Enter');
await page.waitForTimeout(500);
await editorAction(page, 'Exportar');
// O diálogo Exportar carrega sob demanda: espera as abas aparecerem (até 5 s).
ok(
  'renomeado: exportação liberada',
  await dialog
    .locator('.export-tabs')
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false),
);
await page.keyboard.press('Escape');

// ---------- Link compartilhado montado à mão ----------
// Código GADB1 com uma carta real (Slime Eruption) e um nome que o app não aceitaria.
const badCode = 'GADB1;Caralho;STANDARD;Mm3zkl7lpvn4';
await page.goto(`${BASE}#/share/${encodeURIComponent(badCode)}`);
await page.locator('.shared-deck').waitFor({ timeout: 30000 });
const heading = await page.locator('.shared-deck h2').innerText();
ok(
  'link com nome recusado: exibido como "Deck compartilhado"',
  heading === 'Deck compartilhado' && !(await page.locator('body').innerText()).includes('Caralho'),
  heading,
);

// ---------- Importar código com nome recusado ----------
await page.goto(`${BASE}#/import`);
await page.locator('.import-textarea').fill(badCode);
const importNote = page.locator('.field__error', { hasText: 'Deck importado' });
await importNote.waitFor();
ok('importação: nome recusado sinalizado na prévia, com o nome que vai entrar', true);
await page
  .getByRole('button', { name: /Criar deck|Importar/ })
  .first()
  .click();
await page.locator('.deck-editor').waitFor({ timeout: 30000 });
ok(
  'importação: deck salvo com as cartas e o nome padrão',
  (await page.locator('.deck-name-input').inputValue()) === 'Deck importado',
);

ok('sem erros de console ou de rede', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
process.exit(report.finish());
