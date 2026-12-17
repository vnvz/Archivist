// Verificação ponta a ponta da tela de consentimento do conector MCP (docs/MCP.md §3):
// `/oauth/consent?authorization_id=…` → `#/connect`, detalhes do pedido, Permitir e Recusar,
// pedido já permitido, pedido expirado, retorno não reconhecido, sem conta e sem pedido. Mesmo
// modelo do e2e da tela Metagame: sobe o Vite com uma configuração de conta fictícia e responde
// como o Supabase (inclusive os endpoints do servidor OAuth) pela rede do navegador.
// Requer `bun run dev` (catálogo em /api). Uso: bun run e2e:connect
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHOTS, collectErrors, createReport, horizontalOverflow, launchBrowser } from './lib.mjs';

const report = createReport();
const { ok } = report;

if (process.env.E2E_BASE_URL) {
  console.log('SKIP  connect: usa um servidor próprio do Vite (sem E2E_BASE_URL)');
  process.exit(report.finish());
}

const PORT = 5183;
const APP = `http://localhost:${PORT}/`;
const SUPABASE = 'https://e2e-archivist.supabase.co';
const USER = {
  id: '00000000-0000-4000-8000-000000000003',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'pessoa@example.com',
  app_metadata: { provider: 'google', providers: ['google'] },
  user_metadata: { full_name: 'Pessoa Teste' },
  created_at: '2026-12-17T00:00:00Z',
};
const ID = '0b6c1f9e-3a4d-4c1b-9f6e-2d8a7c5b4e3f';
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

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
/** Como o servidor OAuth responde ao pedido: `ask`, `consented`, `expired` ou `untrusted`. */
let mode = 'ask';
const consents = [];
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
  if (url.pathname === `/auth/v1/oauth/authorizations/${ID}` && method === 'GET') {
    if (mode === 'expired') return json(404, { code: 'not_found', message: 'not found' });
    if (mode === 'consented') return json(200, { redirect_url: `${CLAUDE_CALLBACK}?code=again` });
    return json(200, {
      authorization_id: ID,
      redirect_uri: mode === 'untrusted' ? 'https://evil.example/cb' : CLAUDE_CALLBACK,
      client: { id: 'client-1', name: 'Claude', uri: '', logo_uri: '' },
      user: { id: USER.id, email: USER.email },
      scope: 'email',
    });
  }
  if (url.pathname === `/auth/v1/oauth/authorizations/${ID}/consent` && method === 'POST') {
    const action = request.postDataJSON()?.action;
    consents.push(action);
    const base = mode === 'untrusted' ? 'https://evil.example/cb' : CLAUDE_CALLBACK;
    return json(200, {
      redirect_url: action === 'approve' ? `${base}?code=xyz` : `${base}?error=access_denied`,
    });
  }
  // Sincronização e perfil da conta (a tela não depende deles).
  if (url.pathname === '/rest/v1/rpc/am_i_admin') return json(200, false);
  if (url.pathname === '/rest/v1/user_profiles' && method === 'GET') {
    const one = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    return one ? json(406, { code: 'PGRST116', message: 'no rows' }) : json(200, []);
  }
  if (url.pathname === '/rest/v1/user_records' && method === 'GET') return json(200, []);
  unexpected.push(`${method} ${url.pathname}`);
  return json(404, { message: 'not found' });
}

/** Retornos dos apps (o Claude e o site estranho): uma página qualquer, para ver o destino. */
function fakeApp(route) {
  return route.fulfill({
    status: 200,
    headers: { 'content-type': 'text/html' },
    body: '<!doctype html><title>app</title><p>back in the app</p>',
  });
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

async function newDevice(browser, { signedIn = true, theme = null, width = 1280 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.route(`${SUPABASE}/**`, fakeSupabase);
  await context.route('https://claude.ai/**', fakeApp);
  await context.route('https://evil.example/**', fakeApp);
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

const visible = (locator) =>
  locator
    .first()
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);

const openRequest = (page) => page.goto(`${APP}oauth/consent?authorization_id=${ID}`);

// ------------------------------------------------------------------- testes
await waitForServer(APP);
const browser = await launchBrowser();
try {
  // Pedido do Claude: detalhes, acessibilidade e Permitir.
  mode = 'ask';
  const main = await newDevice(browser);
  const errors = collectErrors(main.page, 'connect');
  await openRequest(main.page);
  await main.page.getByRole('button', { name: 'Permitir' }).waitFor({ timeout: 15000 });
  ok(
    'endereço vira #/connect',
    new URL(main.page.url()).pathname === '/' && main.page.url().endsWith('#/connect'),
    main.page.url(),
  );
  ok(
    'título da página',
    await visible(main.page.getByRole('heading', { name: 'Conectar um app' })),
  );
  ok(
    'nome do app no pedido',
    await visible(main.page.getByText('Claude quer se conectar à sua conta do Archivist.')),
  );
  ok('conta mostrada', await visible(main.page.getByText('Conta: Pessoa Teste.')));
  ok(
    'só leitura explicado',
    await visible(main.page.getByText('Ele não poderá alterar nem apagar nada na sua conta.')),
  );
  ok(
    'destino do retorno',
    await visible(main.page.getByText('Depois de responder, você volta para claude.ai.')),
  );
  ok(
    'título da aba',
    (await main.page.title()).startsWith('Conectar um app'),
    await main.page.title(),
  );
  const violations = await audit(main.page);
  ok('axe: sem violações (tema padrão)', violations.length === 0, violations.join(' | '));
  await main.page.screenshot({ path: join(SHOTS, 'connect-ask.png') });
  await main.page.getByRole('button', { name: 'Permitir' }).click();
  await main.page.waitForURL(/claude\.ai/, { timeout: 10000 });
  ok(
    'Permitir: volta para o Claude com o código',
    main.page.url() === `${CLAUDE_CALLBACK}?code=xyz`,
    main.page.url(),
  );
  ok(
    'Permitir: consentimento "approve" enviado uma vez',
    consents.join(',') === 'approve',
    consents.join(','),
  );
  ok('sem erros no console', errors.length === 0, errors.join(' | '));
  // O pedido foi esquecido: reabrir #/connect não mostra o mesmo pedido.
  await main.page.goto(`${APP}#/connect`);
  ok(
    'depois de responder: pede para começar pelo app',
    await visible(main.page.getByText(/^Esta página abre quando um app pede/)),
  );
  await main.context.close();

  // Recusar.
  consents.length = 0;
  const deny = await newDevice(browser, { theme: 'light', width: 360 });
  await openRequest(deny.page);
  await deny.page.getByRole('button', { name: 'Recusar' }).waitFor({ timeout: 15000 });
  const overflow = await horizontalOverflow(deny.page);
  ok(
    '360 px: sem rolagem horizontal',
    overflow.scrollWidth <= overflow.width && overflow.offenders.length === 0,
    JSON.stringify(overflow),
  );
  const light = await audit(deny.page);
  ok('axe: sem violações (tema claro, 360 px)', light.length === 0, light.join(' | '));
  await deny.page.getByRole('button', { name: 'Recusar' }).click();
  await deny.page.waitForURL(/claude\.ai/, { timeout: 10000 });
  ok(
    'Recusar: volta para o Claude com access_denied',
    deny.page.url().endsWith('error=access_denied'),
    deny.page.url(),
  );
  ok('Recusar: consentimento "deny"', consents.join(',') === 'deny', consents.join(','));
  await deny.context.close();

  // Retorno que o Archivist não reconhece: só Recusar.
  mode = 'untrusted';
  consents.length = 0;
  const evil = await newDevice(browser);
  await openRequest(evil.page);
  ok(
    'retorno estranho: aviso',
    await visible(evil.page.getByText(/^O Archivist não reconhece o app/)),
  );
  ok(
    'retorno estranho: sem Permitir',
    (await evil.page.getByRole('button', { name: 'Permitir' }).count()) === 0,
  );
  ok(
    'retorno estranho: Recusar disponível',
    await visible(evil.page.getByRole('button', { name: 'Recusar' })),
  );
  await evil.context.close();

  // Já permitido antes: volta direto, sem perguntar.
  mode = 'consented';
  consents.length = 0;
  const again = await newDevice(browser);
  await openRequest(again.page);
  await again.page.waitForURL(/claude\.ai/, { timeout: 15000 });
  ok(
    'já permitido: volta direto para o Claude',
    again.page.url() === `${CLAUDE_CALLBACK}?code=again`,
    again.page.url(),
  );
  ok('já permitido: nenhum consentimento enviado', consents.length === 0);
  await again.context.close();

  // Pedido expirado.
  mode = 'expired';
  const expired = await newDevice(browser);
  await openRequest(expired.page);
  ok(
    'expirado: explica e pede para recomeçar',
    await visible(expired.page.getByText(/^Este pedido de conexão expirou/)),
  );
  await expired.context.close();

  // Sem conta: oferece o login e guarda o pedido.
  mode = 'ask';
  const anon = await newDevice(browser, { signedIn: false });
  await openRequest(anon.page);
  ok(
    'sem conta: pede para entrar',
    await visible(anon.page.getByText(/^Entre na sua conta do Archivist para continuar/)),
  );
  ok(
    'sem conta: Google e Discord',
    (await anon.page.getByRole('button', { name: /^Continuar com/ }).count()) === 2,
  );
  ok(
    'sem conta: pedido guardado para depois do login',
    (await anon.page.evaluate(() => sessionStorage.getItem('archivist-connect-request'))) === ID,
  );
  await anon.context.close();

  // Aberta direto, sem pedido.
  const direct = await newDevice(browser);
  await direct.page.goto(`${APP}#/connect`);
  ok(
    'sem pedido: explica',
    await visible(direct.page.getByText(/^Esta página abre quando um app pede/)),
  );
  await direct.context.close();

  ok('só chamadas esperadas ao Supabase', unexpected.length === 0, unexpected.join(' | '));
} finally {
  await browser.close();
  stopVite();
}
process.exit(report.finish());
