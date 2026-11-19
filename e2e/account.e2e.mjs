// Verificação ponta a ponta das contas e da sincronização, sem um projeto
// Supabase de verdade: a suíte sobe o Vite com uma configuração de conta
// fictícia e responde, pela rede do navegador (Playwright), como o Supabase:
// a sessão já vem salva (como depois do login com Google/Discord) e a tabela
// `user_records` é simulada em memória com a mesma regra de versão do banco
// (supabase/migrations/). O login em si (redirecionamento para o provedor)
// não é testado aqui. Requer `bun run dev` (servidor da API). Uso: bun run e2e:account
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  SHOTS,
  collectErrors,
  createReport,
  horizontalOverflow,
  launchBrowser,
  waitFor,
} from './lib.mjs';

const report = createReport();
const { ok } = report;

if (process.env.E2E_BASE_URL) {
  // Contra outro servidor (ex.: produção) não dá para trocar a configuração de conta.
  console.log('SKIP  conta: usa um servidor próprio do Vite (sem E2E_BASE_URL)');
  process.exit(report.finish());
}

const PORT = 5181;
const APP = `http://localhost:${PORT}/`;
const SUPABASE = 'https://e2e-archivist.supabase.co';
const USER = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'ana@example.com',
  app_metadata: { provider: 'google', providers: ['google'] },
  user_metadata: { full_name: 'Ana Teste' },
  created_at: '2026-11-18T00:00:00Z',
};

// ---------------------------------------------------------------- servidor
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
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
/** Tabela `user_records` (só da conta de teste), com a regra de versão do banco. */
const rows = new Map();
const requests = [];
const unexpected = [];
const key = (kind, id) => `${kind}\u0000${id}`;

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

async function fakeSupabase(route) {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const json = (status, body, headers = {}) =>
    route.fulfill({
      status,
      headers: {
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
        ...headers,
      },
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
  requests.push(`${method} ${url.pathname}`);
  if (url.pathname === '/auth/v1/logout') return json(204);
  if (url.pathname !== '/rest/v1/user_records') {
    unexpected.push(`${method} ${url.pathname}`);
    return json(404, { message: 'not found' });
  }
  const single = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
  const all = [...rows.values()];
  if (method === 'GET') {
    let result = all
      .filter(filtersOf(url))
      .sort((a, b) => key(a.kind, a.id).localeCompare(key(b.kind, b.id)));
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? result.length);
    result = result.slice(offset, offset + limit);
    return json(
      200,
      result.map((row) => pick(row, url)),
    );
  }
  if (method === 'POST') {
    const body = request.postDataJSON();
    const items = Array.isArray(body) ? body : [body];
    const created = [];
    for (const item of items) {
      if (rows.has(key(item.kind, item.id))) {
        return json(409, {
          code: '23505',
          message: 'duplicate key value violates unique constraint',
        });
      }
      const row = {
        user_id: USER.id,
        kind: item.kind,
        id: item.id,
        data: item.data,
        deleted: false,
        version: 1,
      };
      rows.set(key(row.kind, row.id), row);
      created.push(pick(row, url));
    }
    return json(201, single ? created[0] : created);
  }
  if (method === 'PATCH') {
    const patch = request.postDataJSON();
    const updated = [];
    for (const row of all.filter(filtersOf(url))) {
      const next = { ...row, ...patch, version: row.version + 1 };
      rows.set(key(row.kind, row.id), next);
      updated.push(pick(next, url));
    }
    return json(200, updated);
  }
  unexpected.push(`${method} ${url.pathname}`);
  return json(405, { message: 'method not allowed' });
}

/** Sessão salva como o cliente do Supabase a deixa depois do login. */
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
const deckNames = (page) => page.locator('.deck-card__name').allTextContents();

async function newDevice(browser, { signedIn }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.route(`${SUPABASE}/**`, fakeSupabase);
  if (signedIn) {
    await context.addInitScript((session) => {
      if (!localStorage.getItem('e2e-seeded')) {
        localStorage.setItem('archivist-auth', session);
        localStorage.setItem('e2e-seeded', '1');
      }
    }, sessionJson());
  }
  const page = await context.newPage();
  return { context, page };
}

async function createDeck(page, name) {
  await page.goto(`${APP}#/decks`);
  await page.getByRole('button', { name: 'Novo deck' }).first().click();
  const modal = page.locator('dialog.modal[open]');
  await modal.getByLabel('Nome').fill(name);
  await modal.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
  await page.goto(`${APP}#/decks`);
  await page.locator('.deck-card__name', { hasText: name }).waitFor();
}

async function waitSynced(page) {
  await waitFor(page, () => document.querySelector('.account__toggle')?.dataset.sync === 'ok');
}

// ------------------------------------------------------------------- testes
await waitForServer(APP);
const browser = await launchBrowser();
try {
  // Sem configuração (servidor padrão do e2e): nenhum botão de conta.
  {
    const page = await browser.newPage();
    await page.goto(`${BASE}#/decks`);
    await page.locator('.app-header').waitFor();
    await page.waitForTimeout(800);
    ok(
      'sem configuração: sem botão de conta',
      (await page.locator('.account__toggle').count()) === 0,
    );
    await page.close();
  }

  // Dispositivo A: decks feitos antes de entrar na conta.
  const a = await newDevice(browser, { signedIn: false });
  const errorsA = collectErrors(a.page, 'A');
  await createDeck(a.page, 'Deck de antes da conta');
  const toggle = a.page.locator('.account__toggle');
  ok('sem conta: botão "Entrar"', (await toggle.getAttribute('aria-label')) === 'Entrar');
  ok(
    'sem conta: cliente do Supabase não é carregado',
    requests.length === 0 &&
      !(await a.page.evaluate(() =>
        performance.getEntriesByType('resource').some((r) => /@supabase/.test(r.name)),
      )),
  );
  await toggle.click();
  const providers = await a.page.locator('.account__provider').allTextContents();
  ok(
    'opções de login: Google e Discord',
    providers.join('|') === 'Continuar com Google|Continuar com Discord',
    providers.join('|'),
  );
  await a.page.waitForTimeout(300); // fim da animação de abertura
  await a.page.screenshot({ path: `${SHOTS}account-signin.png` });
  await a.page.keyboard.press('Escape');

  // "Entra" (sessão salva, como na volta do provedor) e envia o que já existia.
  await a.page.evaluate(
    (session) => localStorage.setItem('archivist-auth', session),
    sessionJson(),
  );
  await a.page.reload();
  await waitSynced(a.page);
  ok(
    'conectado: avatar com o nome no rótulo',
    (await toggle.getAttribute('aria-label')) === 'Conta: Ana Teste',
  );
  const uploaded = [...rows.values()].map((r) => r.data?.name);
  ok(
    'primeiro login envia os decks locais',
    uploaded.join() === 'Deck de antes da conta',
    uploaded.join(),
  );

  await toggle.click();
  const status = await a.page.locator('.account__sync [role=status]').textContent();
  ok(
    'painel: estado "Sincronizado às …"',
    /^Sincronizado às \d{2}:\d{2}$/.test(status?.trim() ?? ''),
    status,
  );
  ok(
    'painel: conta e provedor',
    (await a.page.locator('.account__who').textContent())?.includes('Conectado com Google'),
  );
  await a.page.waitForTimeout(300); // fim da animação de abertura
  await a.page.screenshot({ path: `${SHOTS}account-menu.png` });
  await a.page.keyboard.press('Escape');

  // Dispositivo B (outro navegador, mesma conta): baixa os decks.
  const b = await newDevice(browser, { signedIn: true });
  const errorsB = collectErrors(b.page, 'B');
  await b.page.goto(`${APP}#/decks`);
  await waitSynced(b.page);
  await b.page
    .locator('.deck-card__name', { hasText: 'Deck de antes da conta' })
    .waitFor({ timeout: 10000 })
    .catch(() => undefined);
  ok(
    'outro dispositivo recebe o deck',
    (await deckNames(b.page)).includes('Deck de antes da conta'),
    (await deckNames(b.page)).join(),
  );

  // Deck novo em B chega em A ("Sincronizar agora").
  await createDeck(b.page, 'Feito no celular');
  await waitFor(
    b.page,
    () => document.querySelector('.account__toggle')?.dataset.sync === 'ok',
    null,
    { timeout: 15000 },
  );
  await new Promise((r) => setTimeout(r, 3000)); // envio de B após a pausa de 2 s
  ok(
    'deck novo de B chega à nuvem',
    [...rows.values()].some((r) => r.data?.name === 'Feito no celular'),
  );
  await toggle.click();
  await a.page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await a.page
    .locator('.deck-card__name', { hasText: 'Feito no celular' })
    .waitFor({ timeout: 10000 })
    .catch(() => undefined);
  ok(
    'A recebe o deck de B',
    (await deckNames(a.page)).includes('Feito no celular'),
    (await deckNames(a.page)).join(),
  );
  ok(
    'revisões da nuvem: versão 1 para cada deck novo',
    [...rows.values()].every((r) => r.version === 1),
  );

  // Sair: os dados ficam no navegador.
  await a.page.getByRole('button', { name: 'Sair' }).click();
  await waitFor(
    a.page,
    () => document.querySelector('.account__toggle')?.getAttribute('aria-label') === 'Entrar',
  );
  ok('sair: volta ao botão "Entrar"', true);
  ok(
    'sair: decks continuam neste navegador',
    (await deckNames(a.page)).length === 2,
    (await deckNames(a.page)).join(),
  );
  ok(
    'sair: sessão removida',
    (await a.page.evaluate(() => localStorage.getItem('archivist-auth'))) === null,
  );

  // Celular: avatar e painel cabem na tela.
  await b.page.setViewportSize({ width: 360, height: 760 });
  await b.page.locator('.account__toggle').click();
  const o = await horizontalOverflow(b.page);
  ok('360: conta sem rolagem horizontal', o.scrollWidth <= o.width, JSON.stringify(o));
  const panel = await b.page.locator('.account__panel').boundingBox();
  ok(
    '360: painel dentro da tela',
    panel && panel.x >= 0 && panel.x + panel.width <= 360,
    JSON.stringify(panel),
  );
  await b.page.waitForTimeout(300); // fim da animação de abertura
  await b.page.screenshot({ path: `${SHOTS}account-mobile.png` });

  ok('só chamadas esperadas ao Supabase', unexpected.length === 0, unexpected.join(' | '));
  const errors = [...errorsA, ...errorsB];
  ok('sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await a.context.close();
  await b.context.close();
} finally {
  await browser.close();
  stopVite();
}
process.exit(report.finish());
