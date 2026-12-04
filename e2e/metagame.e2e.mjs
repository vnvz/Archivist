// Verificação ponta a ponta da tela Metagame (spec 13, parte B): pacote Markdown para o projeto
// de metagame, só para administradores. Mesmo modelo do e2e de conta: sobe o Vite com uma
// configuração de conta fictícia e responde como o Supabase pela rede do navegador. Os dados
// (decks, wantlist, torneio, binder) já estão na "nuvem" simulada, montados pelas funções do
// próprio core com cartas reais das fixtures, e chegam ao app pela sincronização.
// Requer `bun run dev` (catálogo em /api). Uso: bun run e2e:metagame
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addCard,
  addRound,
  addToBinder,
  addWant,
  buildImportedDeck,
  createBinder,
  createCardLookup,
  createDeck,
  createTournament,
  createWantlist,
  newRound,
  omnidexSections,
  parseOmnidexText,
} from '../packages/core/src/index.ts';
import {
  SHOTS,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
  waitFor,
} from './lib.mjs';

const report = createReport();
const { ok } = report;
const check = (name, violations) => ok(name, violations.length === 0, violations.join(' | '));

if (process.env.E2E_BASE_URL) {
  console.log('SKIP  metagame: usa um servidor próprio do Vite (sem E2E_BASE_URL)');
  process.exit(report.finish());
}

const PORT = 5182;
const APP = `http://localhost:${PORT}/`;
const SUPABASE = 'https://e2e-archivist.supabase.co';
const USER = {
  id: '00000000-0000-4000-8000-000000000002',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'admin@example.com',
  app_metadata: { provider: 'google', providers: ['google'] },
  user_metadata: { full_name: 'Admin Teste' },
  created_at: '2026-12-04T00:00:00Z',
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

// ------------------------------------------------------------ dados reais
const fixture = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const cards = [
  ...new Map(
    [
      ...fixture('packages/core/test/fixtures/validation-cards.json'),
      ...fixture('packages/core/test/fixtures/import-catalog.json'),
    ].map((c) => [c.id, c]),
  ).values(),
];
const rulesets = fixture('packages/gatcg-api/test/fixtures/decklist-rulesets.json');
const lookup = createCardLookup(cards);
const card = (name) => lookup.findByName(name)[0];
const NOW = '2026-12-04T12:00:00.000Z';

const silvieText = readFileSync(
  join(root, 'packages/core/test/fixtures/omnidex/silvie-slime.standard.txt'),
  'utf8',
).replace('Reduce to Ashes', 'Reduce to Ash');
const imported = buildImportedDeck({
  preview: parseOmnidexText(silvieText, lookup, omnidexSections(rulesets)),
  choices: new Map(),
  id: 'e2e-silvie',
  name: 'Silvie Slimes',
  format: 'STANDARD',
  now: NOW,
}).deck;
const inferno = card('Inferno Slime');
const silvie = {
  ...addCard(imported, 'maybeboard', { cardId: inferno.id, name: inferno.name }, 2),
  folder: 'Competitivo',
};
const eruption = card('Slime Eruption');
let fogo = createDeck({ id: 'e2e-fogo', name: 'Fogo rápido', format: 'STANDARD', now: NOW });
fogo = addCard(fogo, 'main', { cardId: eruption.id, name: eruption.name }, 4);
const outro = createDeck({
  id: 'e2e-outro',
  name: 'Deck que fica de fora',
  format: 'STANDARD',
  now: NOW,
});

let wantlist = createWantlist({ id: 'e2e-want', name: 'Faltam', now: NOW });
wantlist = addWant(wantlist, { cardId: eruption.id, name: eruption.name }, 2);
let binder = createBinder({ id: 'e2e-binder', name: 'Coleção', now: NOW });
binder = addToBinder(
  binder,
  { cardId: eruption.id, editionId: eruption.editions[0].id, name: eruption.name },
  3,
);
let tournament = createTournament({
  id: 'e2e-t1',
  name: 'Copa Slime',
  date: '2026-11-20',
  format: 'STANDARD',
  now: NOW,
});
tournament = { ...tournament, deck: { deckId: null, name: 'Silvie Slimes', champion: 'Silvie' } };
tournament = addRound(tournament, {
  ...newRound(tournament, 'r1'),
  opponentName: 'Oponente Secreto',
  opponentChampion: { cardId: null, name: 'Lorraine' },
  games: { wins: 2, losses: 1, draws: 0 },
  result: 'win',
  matchType: 'bo3',
});
// Segundo torneio: deixado de fora na escolha um a um.
let liga = createTournament({
  id: 'e2e-t2',
  name: 'Liga local',
  date: '2026-11-27',
  format: 'STANDARD',
  now: NOW,
});
liga = addRound(liga, { ...newRound(liga, 'r1'), result: 'loss', matchType: 'bo1' });

// ---------------------------------------------------------------- servidor
const webDir = join(root, 'apps', 'web');
const viteBin = join(
  dirname(createRequire(join(webDir, 'package.json')).resolve('vite/package.json')),
  'bin',
  'vite.js',
);
const vite = spawn(process.execPath, [viteBin, '--port', String(PORT), '--strictPort'], {
  cwd: webDir,
  env: {
    ...process.env,
    VITE_SUPABASE_URL: SUPABASE,
    VITE_SUPABASE_PUBLISHABLE_KEY: 'e2e-publishable-key',
  },
  stdio: 'ignore',
});
const stopVite = () => {
  try {
    vite.kill();
  } catch {
    // já encerrado
  }
};
process.on('exit', stopVite);

async function waitForServer(url, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Vite não respondeu em ${url}`);
}

// ---------------------------------------------------------- Supabase falso
const seed = [
  ['deck', silvie],
  ['deck', fogo],
  ['deck', outro],
  ['wantlist', wantlist],
  ['tournament', tournament],
  ['tournament', liga],
  ['binder', binder],
].map(([kind, data]) => ({
  user_id: USER.id,
  kind,
  id: data.id,
  data,
  deleted: false,
  version: 1,
}));
/** `yes` = admin; `no` = conta comum (decidido por contexto). */
let adminMode = 'yes';
const unexpected = [];

function filtersOf(url) {
  const filters = [];
  for (const [name, raw] of url.searchParams) {
    if (['select', 'order', 'offset', 'limit', 'columns'].includes(name)) continue;
    const [op, ...rest] = raw.split('.');
    const value = rest.join('.');
    if (op === 'eq') filters.push((row) => String(row[name]) === value);
    else if (op === 'in') {
      const list = value
        .replace(/^\(|\)$/g, '')
        .split(',')
        .map((v) => v.replace(/^"|"$/g, ''));
      filters.push((row) => list.includes(String(row[name])));
    } else unexpected.push(`filtro ${name}=${raw}`);
  }
  return (row) => filters.every((f) => f(row));
}

function pick(row, url) {
  const select = url.searchParams.get('select');
  if (!select || select === '*') return { ...row };
  return Object.fromEntries(select.split(',').map((c) => [c.trim(), row[c.trim()]]));
}

function fakeSupabase(route) {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const json = (status, body) =>
    route.fulfill({
      status,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      body: body === undefined ? '' : JSON.stringify(body),
    });
  if (method === 'OPTIONS') {
    return route.fulfill({
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      },
    });
  }
  if (url.pathname === '/rest/v1/rpc/am_i_admin') return json(200, adminMode === 'yes');
  if (url.pathname === '/rest/v1/user_profiles' && method === 'GET') {
    const one = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    return one ? json(406, { code: 'PGRST116', message: 'no rows' }) : json(200, []);
  }
  if (url.pathname === '/rest/v1/user_records' && method === 'GET') {
    const rows = seed
      .filter(filtersOf(url))
      .sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? rows.length);
    return json(
      200,
      rows.slice(offset, offset + limit).map((row) => pick(row, url)),
    );
  }
  unexpected.push(`${method} ${url.pathname}`);
  return json(404, { message: 'not found' });
}

function sessionJson() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, exp, role: 'authenticated', aud: 'authenticated' })}.e2e`;
  return JSON.stringify({
    access_token: jwt,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'e2e-refresh',
    user: USER,
  });
}

// ------------------------------------------------------------------- apoio
async function newDevice(browser, { signedIn = true, theme = null, width = 1280 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.route(`${SUPABASE}/**`, fakeSupabase);
  await context.addInitScript(
    ({ session, theme }) => {
      try {
        if (theme) localStorage.setItem('ga-theme', theme);
        if (session && !localStorage.getItem('e2e-seeded')) {
          localStorage.setItem('archivist-auth', session);
          localStorage.setItem('e2e-seeded', '1');
        }
      } catch {
        // about:blank
      }
    },
    { session: signedIn ? sessionJson() : null, theme },
  );
  const page = await context.newPage();
  return { context, page };
}

/** Entra com a conta, espera os decks chegarem da nuvem e abre a tela Metagame. */
async function openMetagame(page) {
  await page.goto(`${APP}#/decks`);
  await waitFor(page, () => document.querySelector('.account__toggle')?.dataset.sync === 'ok');
  await page.locator('.deck-card__name', { hasText: 'Fogo rápido' }).waitFor({ timeout: 15000 });
  await page.goto(`${APP}#/metagame`);
  await page.locator('.metagame__deck').first().waitFor({ timeout: 15000 });
}

async function audit(page) {
  if (!(await page.evaluate('typeof window.axe !== "undefined"'))) await page.evaluate(AXE);
  return page.evaluate(async () => {
    const result = await window.axe.run(document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map(
      (v) => `[${v.impact}] ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`,
    );
  });
}

// ------------------------------------------------------------------- testes
await waitForServer(APP);
const browser = await launchBrowser();
try {
  // Administrador: abre pelo menu da conta, escolhe dois decks e baixa o arquivo.
  adminMode = 'yes';
  const admin = await newDevice(browser);
  const errors = collectErrors(admin.page, 'admin');
  await admin.page.goto(`${APP}#/decks`);
  await waitFor(
    admin.page,
    () => document.querySelector('.account__toggle')?.dataset.sync === 'ok',
  );
  await admin.page
    .locator('.deck-card__name', { hasText: 'Fogo rápido' })
    .waitFor({ timeout: 15000 });
  await admin.page.locator('.account__toggle').click();
  const item = admin.page.getByRole('button', { name: 'Metagame', exact: true });
  await item.waitFor({ timeout: 10000 });
  await item.click();
  await admin.page.locator('.metagame__deck').first().waitFor({ timeout: 15000 });
  ok(
    'menu: "Metagame" abre #/metagame',
    (await admin.page.evaluate(() => location.hash)) === '#/metagame',
  );
  ok('título da aba', (await admin.page.title()).startsWith('Metagame'), await admin.page.title());

  const deckBoxes = admin.page.locator('.metagame__deck input[type=checkbox]');
  ok('lista: três decks, nenhum marcado', (await deckBoxes.count()) === 3);
  ok(
    'lista: começa sem nenhum marcado',
    (await deckBoxes.evaluateAll((boxes) => boxes.filter((b) => b.checked).length)) === 0,
  );
  ok(
    'incluir: contagens ao lado',
    (await admin.page.getByLabel('Wantlists (1)').isChecked()) &&
      (await admin.page.getByLabel('Log de torneios (2)').isChecked()) &&
      (await admin.page.getByLabel('Binders (1)').isChecked()),
  );
  ok(
    'opções: Maybeboard e notas ligados, nomes dos oponentes desligado',
    (await admin.page.getByLabel('Maybeboard dos decks').isChecked()) &&
      (await admin.page.getByLabel('Notas dos decks').isChecked()) &&
      !(await admin.page.getByLabel('Nomes dos oponentes').isChecked()),
  );

  // Nada escolhido: ações desativadas, com o motivo.
  for (const label of ['Wantlists (1)', 'Log de torneios (2)', 'Binders (1)']) {
    await admin.page.getByLabel(label).uncheck();
  }
  const downloadButton = admin.page.getByRole('button', { name: 'Baixar .md' });
  ok(
    'nada escolhido: "Baixar" e "Copiar" desativados com o motivo',
    (await downloadButton.isDisabled()) &&
      (await admin.page.getByRole('button', { name: 'Copiar' }).isDisabled()) &&
      (await admin.page.getByText('Escolha algo para exportar.').isVisible()),
  );
  for (const label of ['Wantlists (1)', 'Log de torneios (2)', 'Binders (1)']) {
    await admin.page.getByLabel(label).check();
  }

  // Busca e pasta.
  await admin.page.getByLabel('Buscar deck por nome').fill('fogo');
  ok('busca: filtra pelo nome', (await deckBoxes.count()) === 1);
  await admin.page.getByLabel('Buscar deck por nome').fill('');
  await admin.page.getByLabel('Pasta').selectOption('Competitivo');
  ok(
    'pasta: só os decks da pasta',
    (await admin.page.locator('.metagame__deck-name').allTextContents()).join() === 'Silvie Slimes',
  );
  await admin.page.getByRole('button', { name: 'Marcar todos', exact: true }).click();
  await admin.page.getByLabel('Pasta').selectOption('');
  await admin.page.getByLabel(/^Fogo rápido/).check();
  ok('seleção: dois de três', (await admin.page.getByText('2 de 3 marcados').count()) === 1);

  // Torneios um a um: deixa a "Liga local" de fora; a caixa geral fica parcial.
  const tournamentsBox = admin.page.getByLabel('Log de torneios (2)');
  await admin.page.getByText('Escolher um a um (2 de 2)').click();
  await admin.page.getByLabel('Liga local — 2026-11-27').uncheck();
  ok(
    'um a um: caixa geral parcial e contagem "1 de 2"',
    (await tournamentsBox.evaluate((box) => box.indeterminate && !box.checked)) &&
      (await admin.page.getByText('Escolher um a um (1 de 2)').count()) === 1,
  );
  ok(
    'um a um: só binder com um item não abre a lista',
    (await admin.page.locator('.metagame__pick').nth(2).locator('details').count()) === 0,
  );
  ok(
    'resumo: tamanho estimado',
    /^Tamanho estimado: [\d.,]+ KB \([\d.,]+ caracteres\)$/.test(
      (await admin.page.locator('.metagame__size').textContent()) ?? '',
    ),
  );

  const [download] = await Promise.all([
    admin.page.waitForEvent('download'),
    downloadButton.click(),
  ]);
  const name = download.suggestedFilename();
  ok(
    'arquivo: archivist-claude-AAAA-MM-DD.md',
    /^archivist-claude-\d{4}-\d{2}-\d{2}\.md$/.test(name),
    name,
  );
  const text = readFileSync(await download.path(), 'utf8');
  ok(
    'arquivo: os dois decks escolhidos, sem o terceiro',
    text.includes('### Silvie Slimes') &&
      text.includes('### Fogo rápido') &&
      !text.includes('Deck que fica de fora'),
  );
  ok(
    'arquivo: seções de wantlists, torneios e binders',
    text.includes('## Wantlists (1)') &&
      text.includes('## Log de torneios (1 torneio, 1 rodada)') &&
      text.includes('### Copa Slime') &&
      !text.includes('Liga local') &&
      text.includes('## Binders (1)'),
  );
  ok(
    'arquivo: Maybeboard marcado; sem nome de oponente',
    text.includes('Maybeboard (não faz parte do deck):\n- 2 Inferno Slime') &&
      !text.includes('Oponente Secreto'),
  );
  ok(
    'arquivo: bloco do Omnidex e instruções',
    text.includes('## Como ler e devolver listas') &&
      text.includes('```text\n# Material Deck\n') &&
      text.startsWith('# Archivist — pacote para o Claude\n'),
  );
  ok(
    'download: aviso por aria-live',
    (await admin.page.locator('.metagame [role=status]').last().textContent()) ===
      'Arquivo baixado.',
  );

  // Celular: sem rolagem horizontal.
  await admin.page.setViewportSize({ width: 360, height: 760 });
  const o = await horizontalOverflow(admin.page);
  ok('360: sem rolagem horizontal', o.scrollWidth <= o.width, JSON.stringify(o));
  await admin.page.screenshot({ path: `${SHOTS}metagame-mobile.png`, fullPage: true });
  await admin.page.setViewportSize({ width: 1280, height: 900 });
  await admin.page.screenshot({ path: `${SHOTS}metagame.png`, fullPage: true });
  ok('sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await admin.context.close();

  // axe nos três temas.
  for (const theme of ['light', 'dark', 'midnight']) {
    const device = await newDevice(browser, { theme });
    await openMetagame(device.page);
    await device.page.getByLabel(/^Silvie Slimes/).check();
    await device.page.locator('.metagame__size').waitFor();
    check(`[${theme}] axe na tela Metagame`, await audit(device.page));
    await device.context.close();
  }

  // Conta comum: sem item no menu e "sem acesso" ao digitar o endereço.
  adminMode = 'no';
  const common = await newDevice(browser);
  await common.page.goto(`${APP}#/decks`);
  await waitFor(
    common.page,
    () => document.querySelector('.account__toggle')?.dataset.sync === 'ok',
  );
  await common.page.locator('.account__toggle').click();
  await waitFor(common.page, () =>
    performance.getEntriesByType('resource').some((r) => r.name.includes('/rpc/am_i_admin')),
  );
  await common.page.waitForTimeout(300);
  ok(
    'conta comum: sem "Metagame" no menu',
    (await common.page.getByRole('button', { name: 'Metagame', exact: true }).count()) === 0,
  );
  await common.page.keyboard.press('Escape');
  await common.page.goto(`${APP}#/metagame`);
  const denied = common.page.getByText('Esta conta não tem acesso a esta página.');
  ok(
    'conta comum: #/metagame mostra "sem acesso" e nenhum deck',
    (await denied
      .waitFor({ timeout: 10000 })
      .then(() => true)
      .catch(() => false)) && (await common.page.locator('.metagame__deck').count()) === 0,
  );
  await common.context.close();

  // Sem conta: pede para entrar.
  const anon = await newDevice(browser, { signedIn: false });
  await anon.page.goto(`${APP}#/metagame`);
  ok(
    'sem conta: pede login de administrador',
    await anon.page
      .getByText(/^Entre com uma conta de administrador/)
      .waitFor({ timeout: 10000 })
      .then(() => true)
      .catch(() => false),
  );
  await anon.context.close();

  ok('só chamadas esperadas ao Supabase', unexpected.length === 0, unexpected.join(' | '));
} finally {
  await browser.close();
  stopVite();
}
process.exit(report.finish());
