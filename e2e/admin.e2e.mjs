// Verificação ponta a ponta do painel de administração (`#/admin`, Fase 26; docs/ADMIN.md).
// Mesmo modelo dos e2e de conta e Metagame: sobe o Vite com uma configuração de conta fictícia
// e responde como o Supabase pela rede do navegador. A resposta de `admin_dashboard` tem as
// mesmas chaves que a função SQL monta (supabase/migrations/20261128000000_usage_and_admin.sql);
// a recusa usa o mesmo código (42501, "forbidden"). A saúde do site vem do servidor real
// (/api/catalog/meta e /api/prices/meta do `bun run dev`).
// Requer `bun run dev`. Uso: bun run e2e:admin
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectErrors, createReport, horizontalOverflow, launchBrowser, waitFor } from './lib.mjs';

const report = createReport();
const { ok } = report;

if (process.env.E2E_BASE_URL) {
  console.log('SKIP  admin: usa um servidor próprio do Vite (sem E2E_BASE_URL)');
  process.exit(report.finish());
}

const PORT = 5183;
const APP = `http://localhost:${PORT}/`;
const SUPABASE = 'https://e2e-archivist.supabase.co';
const USER = {
  id: '00000000-0000-4000-8000-000000000003',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'admin@example.com',
  app_metadata: { provider: 'discord', providers: ['discord'] },
  user_metadata: { full_name: 'Admin Teste' },
  created_at: '2026-12-05T00:00:00Z',
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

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
const TODAY = new Date().toISOString().slice(0, 10);
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

/** Mesmo formato de `admin_dashboard` (jsonb_build_object da migração). */
function dashboard(days) {
  return {
    generatedAt: new Date().toISOString(),
    days,
    usage: [
      { day: YESTERDAY, event: 'visitor', dim: '', count: 4 },
      { day: TODAY, event: 'visitor', dim: '', count: 6 },
      { day: TODAY, event: 'page_view', dim: 'decks', count: 9 },
      { day: TODAY, event: 'page_view', dim: 'catalog', count: 5 },
      { day: TODAY, event: 'feature', dim: 'deck-import', count: 3 },
      { day: TODAY, event: 'client_error', dim: 'decks', count: 2 },
      { day: TODAY, event: 'ctx_device', dim: 'desktop', count: 4 },
      { day: TODAY, event: 'ctx_device', dim: 'phone', count: 2 },
      { day: TODAY, event: 'ctx_theme', dim: 'dark', count: 6 },
      { day: TODAY, event: 'ctx_locale', dim: 'pt-BR', count: 5 },
      { day: TODAY, event: 'ctx_mode', dim: 'browser', count: 6 },
      { day: TODAY, event: 'ctx_version', dim: '1.0.0', count: 6 },
    ],
    accounts: {
      total: 12,
      active7: 4,
      active30: 7,
      newPerDay: [{ day: TODAY, count: 2 }],
      providers: [
        { provider: 'google', count: 8 },
        { provider: 'discord', count: 4 },
      ],
    },
    records: {
      byKind: [
        { kind: 'deck', count: 41 },
        { kind: 'binder', count: 3 },
      ],
      accountsWithRecords: 9,
    },
    sharedLinks: { total: 5 },
    feedback: { byKind: [{ kind: 'bug', count: 2 }], open: 1, last7: 2 },
  };
}

/** `ok` | `forbidden` | `fail` (erro do servidor), decidido por contexto. */
let dashboardMode = 'ok';
const rpcCalls = [];
const unexpected = [];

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
  if (url.pathname === '/rest/v1/rpc/am_i_admin') return json(200, dashboardMode !== 'forbidden');
  if (url.pathname === '/rest/v1/rpc/admin_dashboard') {
    const body = JSON.parse(request.postData() ?? '{}');
    rpcCalls.push(body);
    if (dashboardMode === 'forbidden') {
      return json(403, { code: '42501', details: null, hint: null, message: 'forbidden' });
    }
    if (dashboardMode === 'fail') return json(500, { code: 'XX000', message: 'boom' });
    return json(200, dashboard(body.p_days ?? 30));
  }
  if (url.pathname === '/rest/v1/user_profiles' && method === 'GET') {
    const one = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    return one ? json(406, { code: 'PGRST116', message: 'no rows' }) : json(200, []);
  }
  if (url.pathname === '/rest/v1/user_records' && method === 'GET') return json(200, []);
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
/** Contagens de uso enviadas pelo app (a administração não pode entrar nelas). */
const usageBodies = [];

async function newDevice(browser, { signedIn = true, theme = null, width = 1366 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.route(`${SUPABASE}/**`, fakeSupabase);
  await context.route('**/api/usage', async (route) => {
    usageBodies.push(route.request().postData() ?? '');
    await route.fulfill({ status: 204, body: '' });
  });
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

async function openAdmin(page) {
  await page.goto(`${APP}#/admin`);
  await page.getByRole('heading', { name: 'Administração', level: 2 }).waitFor();
}

const kpi = (page, label) =>
  page
    .locator('.admin-kpis:not(.admin-kpis--compact) .admin-kpi', {
      has: page.locator('.admin-kpi__label', { hasText: label }),
    })
    .locator('.admin-kpi__value')
    .innerText();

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
  // ---------- Administrador: números, período, atualizar, saúde ----------
  {
    dashboardMode = 'ok';
    rpcCalls.length = 0;
    const { context, page } = await newDevice(browser);
    const errors = collectErrors(page, 'admin');
    await openAdmin(page);
    await page.locator('.admin-kpis').first().waitFor({ timeout: 15000 });
    ok('título da aba', (await page.title()).startsWith('Administração'), await page.title());
    ok('pede 30 dias por padrão', rpcCalls[0]?.p_days === 30, JSON.stringify(rpcCalls));
    ok('visitantes hoje', (await kpi(page, 'Visitantes hoje')) === '6');
    ok('visitas somadas no período', (await kpi(page, 'Visitas, 30 dias')) === '10');
    ok('telas abertas', (await kpi(page, 'Telas abertas, 30 dias')) === '14');
    ok('contas', (await kpi(page, 'Contas')) === '12');
    ok('feedbacks em aberto', (await kpi(page, 'Feedbacks em aberto')) === '1');
    ok('erros no navegador', (await kpi(page, 'Erros no navegador, 30 dias')) === '2');

    const text = await page.locator('.admin').innerText();
    for (const section of [
      'Tráfego',
      'Funções usadas',
      'Telas abertas',
      'Contas e dados',
      'Saúde do site',
      'Público',
      'Provedor de login',
      'Itens sincronizados',
      'Feedback',
    ]) {
      ok(`seção ${section}`, (await page.getByRole('heading', { name: section }).count()) > 0);
    }
    ok('provedores com nome', text.includes('Google') && text.includes('Discord'));
    ok('tipos de item com nome', text.includes('Decks') && text.includes('Binders'));

    // Saúde: idade e total de cartas vêm do servidor real.
    const meta = await (await fetch(`${APP}api/catalog/meta`)).json();
    await waitFor(
      page,
      (n) => document.querySelector('.admin-health')?.textContent?.includes(`${n} cartas`),
      new Intl.NumberFormat('pt-BR').format(meta.cardCount),
    );
    ok('saúde mostra o total de cartas do catálogo', true);

    // Período: 7 dias pede de novo ao banco.
    await page.getByLabel('Período').selectOption('7');
    await waitFor(page, () =>
      [...document.querySelectorAll('.admin-kpi__label')].some(
        (e) => e.textContent === 'Visitas, 7 dias',
      ),
    );
    ok('troca de período pede 7 dias', rpcCalls.at(-1)?.p_days === 7, JSON.stringify(rpcCalls));
    const before = rpcCalls.length;
    await page.getByRole('button', { name: 'Atualizar' }).click();
    // As chamadas são vistas pelo Supabase falso (lado do Node): espera a próxima chegar.
    const start = Date.now();
    while (rpcCalls.length === before && Date.now() - start < 5000) await page.waitForTimeout(50);
    ok('Atualizar pede de novo', rpcCalls.length === before + 1);

    // A administração não entra nas contagens de uso.
    await page.waitForTimeout(300);
    ok(
      'a tela de administração não é contada',
      usageBodies.every((body) => !body.includes('"admin"')),
      usageBodies.join(' | '),
    );

    const wide = await horizontalOverflow(page);
    ok('sem rolagem horizontal no desktop', wide.scrollWidth <= wide.width, JSON.stringify(wide));
    // O StrictMode do React (só em desenvolvimento) monta a tela duas vezes e cancela a primeira
    // consulta da idade do catálogo e dos preços: ERR_ABORTED esperado (igual ao e2e de conta).
    const real = errors.filter((e) => !/\/api\/(catalog|prices)\/meta net::ERR_ABORTED/.test(e));
    ok('sem erros no console', real.length === 0, real.join(' | '));
    await context.close();
  }

  // ---------- Celular, nos três temas: sem largura sobrando e sem violações ----------
  for (const theme of ['light', 'dark', 'midnight']) {
    dashboardMode = 'ok';
    const { context, page } = await newDevice(browser, { theme, width: 390 });
    await openAdmin(page);
    await page.locator('.admin-kpis').first().waitFor({ timeout: 15000 });
    const narrow = await horizontalOverflow(page);
    ok(
      `[${theme}] celular sem rolagem horizontal`,
      narrow.scrollWidth <= narrow.width,
      JSON.stringify(narrow),
    );
    const violations = await audit(page);
    ok(`[${theme}] axe no painel`, violations.length === 0, violations.join(' | '));
    await context.close();
  }

  // ---------- Conta comum: o banco recusa ----------
  {
    dashboardMode = 'forbidden';
    const { context, page } = await newDevice(browser);
    await openAdmin(page);
    await page.getByText('Esta conta não tem acesso à página de administração.').waitFor();
    ok('conta comum vê a recusa', true);
    ok('sem números para conta comum', (await page.locator('.admin-kpis').count()) === 0);
    ok('sem controles de período', (await page.getByLabel('Período').count()) === 0);
    await context.close();
  }

  // ---------- Falha do servidor: erro e Tentar de novo ----------
  {
    dashboardMode = 'fail';
    const { context, page } = await newDevice(browser);
    await openAdmin(page);
    await page.getByText('Não foi possível carregar o painel.').waitFor();
    ok('falha mostra o erro', true);
    dashboardMode = 'ok';
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await page.locator('.admin-kpis').first().waitFor({ timeout: 15000 });
    ok('Tentar novamente carrega o painel', true);
    await context.close();
  }

  // ---------- Sem login ----------
  {
    dashboardMode = 'ok';
    const { context, page } = await newDevice(browser, { signedIn: false });
    await openAdmin(page);
    await page.getByText('Entre com uma conta de administrador', { exact: false }).waitFor();
    ok('sem login pede para entrar', true);
    await context.close();
  }

  ok('nenhuma chamada inesperada ao banco', unexpected.length === 0, unexpected.join(' | '));
} finally {
  await browser.close();
  stopVite();
}
process.exit(report.finish());
