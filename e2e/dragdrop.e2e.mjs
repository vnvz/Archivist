// Verificação ponta a ponta do arrastar e soltar no editor de deck.
// Requer `bun run dev` em execução. Uso: bun run e2e:dragdrop
import { BASE, collectErrors, createReport, launchBrowser, zoneCount } from './lib.mjs';

const report = createReport();
const { ok } = report;
const browser = await launchBrowser();

const DECK =
  '# Material Deck\n1 Spirit of Fire\n\n# Main Deck\n4 Slime Eruption\n3 Baby Gray Slime\n';

const zone = (page, id) => page.locator(`section.deck-zone[aria-labelledby="zone-${id}"]`);
// Contagem de cartas da zona (no Sideboard em pontos, lida do balão: F05).
const count = (page, id) => zoneCount(page, id);
const tile = (page, id, name) => zone(page, id).locator(`.deck-tile:has(img[alt="${name}"])`);

/** Arrasta com o mouse em passos, para poder inspecionar a zona antes de soltar. */
async function dragTo(page, source, target, { beforeDrop, shift = false } = {}) {
  await source.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const from = await source.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 3);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 3 + 10, { steps: 4 });

  const to = await target.boundingBox();
  const x = to.x + to.width / 2;
  const y = to.y + Math.min(to.height / 2, 40);
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.move(x + 2, y + 2);
  const seen = beforeDrop ? await beforeDrop() : null;
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
  return seen;
}

const ctx = await browser.newContext({ viewport: { width: 1366, height: 2000 } });
const page = await ctx.newPage();
const errors = collectErrors(page, 'desktop');

await page.goto(`${BASE}#/import`);
await page.locator('.import-textarea').waitFor({ timeout: 30000 });
await page.locator('.import-textarea').fill(DECK);
await page.locator('.import-summary').waitFor();
await page.getByLabel('Nome do deck').fill('Arrastar');
await page.getByRole('button', { name: 'Criar deck' }).click();
await page.locator('.deck-editor').waitFor();
await zone(page, 'main').locator('.deck-tile').first().waitFor();

// As imagens carregando mudam o layout: espera estabilizar antes de medir posições.
await page.waitForLoadState('networkidle');
ok(
  'dica de arrastar no balão de ajuda (com mouse)',
  (await page.locator('.deck-toolbar__help-drag').count()) === 1,
);

// ---------- Main → Material: bloqueado ----------
{
  const seen = await dragTo(page, tile(page, 'main', 'Slime Eruption'), zone(page, 'material'), {
    beforeDrop: async () => ({
      drop: await zone(page, 'material').getAttribute('data-drop'),
      note: await zone(page, 'material')
        .locator('.deck-zone__drop-note')
        .textContent({ timeout: 2000 })
        .catch(() => null),
      zones: await page
        .locator('section.deck-zone')
        .evaluateAll((s) =>
          s.map((e) => e.getAttribute('data-drop') + ':' + e.hasAttribute('data-over')),
        ),
      sideboard: await zone(page, 'sideboard').getAttribute('data-drop'),
    }),
  });
  ok('Main → Material marcado como bloqueado', seen.drop === 'blocked', JSON.stringify(seen));
  ok('motivo do bloqueio exibido', /Main Deck e Material Deck/.test(seen.note ?? ''), seen.note);
  ok('Sideboard marcado como permitido durante o arraste', seen.sideboard === 'allowed');
  ok(
    'soltar no Material não move',
    (await count(page, 'main')) === 7 && (await count(page, 'material')) === 1,
  );
  ok(
    'estado de arraste limpo após soltar',
    (await page.locator('section.deck-zone[data-drop]').count()) === 0,
  );
}

// ---------- Material → Main: bloqueado ----------
await dragTo(page, tile(page, 'material', 'Spirit of Fire'), zone(page, 'main'));
ok(
  'soltar Champion no Main não move',
  (await count(page, 'main')) === 7 && (await count(page, 'material')) === 1,
);

// ---------- Main → Sideboard (Shift: uma cópia) ----------
await dragTo(page, tile(page, 'main', 'Slime Eruption'), zone(page, 'sideboard'), {
  shift: true,
});
ok(
  'Shift move uma cópia para o Sideboard',
  (await count(page, 'main')) === 6 && (await count(page, 'sideboard')) === 1,
  `${await count(page, 'main')} / ${await count(page, 'sideboard')}`,
);
await dragTo(page, tile(page, 'main', 'Slime Eruption'), zone(page, 'sideboard'));
ok(
  'sem Shift move todas as cópias',
  (await count(page, 'main')) === 3 && (await count(page, 'sideboard')) === 4,
  `${await count(page, 'main')} / ${await count(page, 'sideboard')}`,
);
ok(
  'aviso de movimentação com desfazer',
  (await page.getByText('3× Slime Eruption movida(s) para Sideboard').count()) > 0,
);

// ---------- Sideboard → Material: bloqueado pelo ruleset ----------
await dragTo(page, tile(page, 'sideboard', 'Slime Eruption'), zone(page, 'material'));
ok(
  'Sideboard → Material respeita o ruleset',
  (await count(page, 'sideboard')) === 4 && (await count(page, 'material')) === 1,
);

// ---------- Material → Sideboard → Material ----------
await dragTo(page, tile(page, 'material', 'Spirit of Fire'), zone(page, 'sideboard'));
ok('Champion vai ao Sideboard', (await count(page, 'material')) === 0);
await dragTo(page, tile(page, 'sideboard', 'Spirit of Fire'), zone(page, 'material'));
ok('Champion volta ao Material', (await count(page, 'material')) === 1);

// ---------- Desfazer ----------
await page.keyboard.press('Control+z');
ok('Ctrl+Z desfaz o arraste', (await count(page, 'material')) === 0);
await page.keyboard.press('Control+y');
ok('Ctrl+Y refaz o arraste', (await count(page, 'material')) === 1);

// ---------- Catálogo → zonas ----------
const search = page.getByRole('searchbox', { name: 'Buscar cartas' });
await search.fill('Baby Gray Slime');
const catalogCard = (name) =>
  page.locator('.card-grid__item', { has: page.locator(`img[alt="${name}"]`) }).first();
await catalogCard('Baby Gray Slime').waitFor();
await dragTo(page, catalogCard('Baby Gray Slime'), zone(page, 'maybeboard'));
ok('catálogo → Maybeboard adiciona uma cópia', (await count(page, 'maybeboard')) === 1);
await dragTo(page, catalogCard('Baby Gray Slime'), zone(page, 'main'));
ok('catálogo → Main adiciona uma cópia', (await count(page, 'main')) === 4);

await search.fill('Spirit of Fire');
await catalogCard('Spirit of Fire').waitFor();
const seen = await dragTo(page, catalogCard('Spirit of Fire'), zone(page, 'main'), {
  beforeDrop: () => zone(page, 'main').getAttribute('data-drop'),
});
ok(
  'catálogo → Main bloqueado para Champion',
  seen === 'blocked' && (await count(page, 'main')) === 4,
);

// ---------- Maybeboard → Material: bloqueado; Maybeboard → Main: ok ----------
await dragTo(page, tile(page, 'maybeboard', 'Baby Gray Slime'), zone(page, 'main'));
ok(
  'Maybeboard → Main move',
  (await count(page, 'maybeboard')) === 0 && (await count(page, 'main')) === 5,
);

// ---------- Visualização em lista ----------
await page.getByRole('radio', { name: 'Lista' }).click();
const row = zone(page, 'main').locator('.deck-entry', { hasText: 'Baby Gray Slime' });
await dragTo(page, row, zone(page, 'material'));
ok('lista: Main → Material bloqueado', (await count(page, 'main')) === 5);
await dragTo(page, row, zone(page, 'sideboard'), { shift: true });
ok('lista: Main → Sideboard move', (await count(page, 'main')) === 4);
await page.getByRole('radio', { name: 'Imagens' }).click();

ok('sem erros no console', errors.length === 0, errors.join(' | '));

await browser.close();
process.exit(report.finish());
