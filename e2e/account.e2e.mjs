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
/** Tabela `user_profiles` da conta de teste (foto de perfil); `null` = sem linha. */
let profile = null;
/** Função `delete_my_account`: `missing` simula a migração ainda não aplicada no banco. */
let rpcMode = 'ok';
/** Função `am_i_admin` (spec 13): `no` = conta comum, `yes` = admin, `missing` = não aplicada. */
let adminMode = 'no';
/** Simula o banco recusando gravações por excesso (limite por minuto). */
let rateLimited = false;
/** Nomes de deck que o banco recusa como fora da validação (spec 10, `invalid_record`). */
const refusedNames = new Set(['Recusado pela nuvem']);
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
  if (url.pathname === '/rest/v1/user_profiles') {
    if (method === 'GET') {
      const one = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
      if (!one) return json(200, profile ? [profile] : []);
      return profile
        ? json(200, profile)
        : json(406, {
            code: 'PGRST116',
            message: 'JSON object requested, multiple (or no) rows returned',
          });
    }
    if (method === 'POST') {
      const body = request.postDataJSON();
      const avatar = body.avatar ?? null;
      if (avatar !== null && !/^data:image\/(webp|jpeg|png);base64,/.test(avatar)) {
        return json(400, { code: '23514', message: 'violates check constraint' });
      }
      profile = { user_id: USER.id, avatar };
      return json(201);
    }
  }
  // Imagens dos links curtos (spec 03): a exclusão da conta lista a pasta e apaga o que houver.
  if (url.pathname === '/storage/v1/object/list/share-previews') return json(200, []);
  // Fotos das listas dos torneios (spec 09): idem, no bucket privado.
  if (url.pathname === '/storage/v1/object/list/tournament-photos') return json(200, []);
  if (url.pathname === '/rest/v1/rpc/am_i_admin') {
    if (adminMode === 'missing') {
      return json(404, {
        code: 'PGRST202',
        message: 'Could not find the function public.am_i_admin',
      });
    }
    return json(200, adminMode === 'yes');
  }
  // Painel aberto pelo link do menu: o banco recusa (a conta de teste não está em `admins`).
  if (url.pathname === '/rest/v1/rpc/admin_dashboard') {
    return json(400, { code: '42501', message: 'forbidden' });
  }
  if (url.pathname === '/rest/v1/rpc/delete_my_account') {
    if (rpcMode === 'missing') {
      return json(404, {
        code: 'PGRST202',
        message: 'Could not find the function public.delete_my_account',
      });
    }
    rows.clear();
    profile = null;
    return json(204);
  }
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
  // Limite de gravações por minuto (gatilho `user_records_rate_limit` do banco).
  if (rateLimited && (method === 'POST' || method === 'PATCH')) {
    return json(400, {
      code: 'P0001',
      hint: 'rate_limited',
      message: 'Too many changes in a short time; try again in a minute',
    });
  }
  // Validação no servidor (spec 10): o banco recusa o conteúdo deste registro.
  if (
    (method === 'POST' || method === 'PATCH') &&
    [request.postDataJSON()].flat().some((item) => refusedNames.has(item?.data?.name))
  ) {
    return json(400, {
      code: 'P0001',
      hint: 'invalid_record',
      message: 'Invalid record: deck.zones: invalid card entry',
    });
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
  ok(
    'conta comum: sem "Painel de administração" no menu',
    (await a.page.getByRole('button', { name: 'Painel de administração' }).count()) === 0,
  );

  // Foto de perfil: arquivo que não é imagem é recusado; imagem vira 256×256 privada.
  const photoInput = a.page.locator('.account__photo input[type=file]');
  await photoInput.setInputFiles({
    name: 'notas.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('oi'),
  });
  ok(
    'foto: arquivo que não é imagem é recusado',
    (await a.page.locator('.account__photo [role=alert]').textContent()) ===
      'Escolha um arquivo de imagem.',
  );
  await photoInput.setInputFiles(join(webDir, 'public', 'apple-touch-icon.png'));
  await a.page.locator('.account__toggle img.account__avatar--photo').waitFor({ timeout: 10000 });
  const photoSize = await a.page
    .locator('.account__toggle img.account__avatar--photo')
    .evaluate((img) => [img.naturalWidth, img.naturalHeight]);
  ok(
    'foto: enviada reduzida (256×256, data: URL pequena)',
    photoSize.join() === '256,256' &&
      /^data:image\/(webp|jpeg);base64,/.test(profile?.avatar ?? '') &&
      profile.avatar.length < 150000,
    `${photoSize.join('×')} ${profile?.avatar?.slice(0, 22)} ${profile?.avatar?.length}`,
  );
  ok(
    'foto: painel continua aberto depois de escolher',
    await a.page.locator('.account__panel').isVisible(),
  );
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
  await b.page
    .locator('.account__toggle img.account__avatar--photo')
    .waitFor({ timeout: 10000 })
    .catch(() => undefined);
  ok(
    'foto: aparece no outro dispositivo',
    (await b.page.locator('.account__toggle img.account__avatar--photo').getAttribute('src')) ===
      profile?.avatar,
  );

  // Administrador (spec 13): o menu mostra o link do painel, que abre `#/admin`.
  adminMode = 'yes';
  const adm = await newDevice(browser, { signedIn: true });
  const errorsAdm = collectErrors(adm.page, 'admin');
  await adm.page.goto(`${APP}#/decks`);
  await waitSynced(adm.page);
  await adm.page.locator('.account__toggle').click();
  const adminItem = adm.page.getByRole('button', { name: 'Painel de administração' });
  await adminItem.waitFor({ timeout: 10000 }).catch(() => undefined);
  ok('admin: "Painel de administração" no menu', (await adminItem.count()) === 1);
  await adminItem.click();
  await waitFor(adm.page, () => location.hash === '#/admin', null, { timeout: 5000 }).catch(
    () => undefined,
  );
  // A conta de teste não está em `admins` no banco simulado: o painel recusa (o banco decide).
  await adm.page.locator('.admin, .page-title').first().waitFor({ timeout: 10000 });
  ok(
    'admin: o item abre #/admin e fecha o menu',
    (await adm.page.evaluate(() => location.hash)) === '#/admin' &&
      !(await adm.page.locator('.account__panel').isVisible()),
  );
  ok(
    'admin: o banco continua decidindo (conta fora de `admins` vê "não tem acesso")',
    await adm.page
      .getByText('Esta conta não tem acesso à página de administração.')
      .waitFor({ timeout: 10000 })
      .then(() => true)
      .catch(() => false),
  );
  // O painel também consulta a idade do catálogo e dos preços: espera antes de fechar.
  await adm.page.waitForLoadState('networkidle');
  await adm.context.close();

  // Função ainda não aplicada (404) ou outro erro: na dúvida, esconde.
  adminMode = 'missing';
  const miss = await newDevice(browser, { signedIn: true });
  const errorsMiss = collectErrors(miss.page, 'sem função');
  await miss.page.goto(`${APP}#/decks`);
  await waitSynced(miss.page);
  await miss.page.locator('.account__toggle').click();
  await waitFor(miss.page, () =>
    performance.getEntriesByType('resource').some((r) => r.name.includes('/rpc/am_i_admin')),
  );
  await miss.page.waitForTimeout(300);
  ok(
    'erro na função: sem "Painel de administração"',
    (await miss.page.getByRole('button', { name: 'Painel de administração' }).count()) === 0,
  );
  await miss.context.close();
  adminMode = 'no';

  // Remover a foto (A): volta a inicial do nome.
  await toggle.click();
  await a.page.getByRole('button', { name: 'Remover foto' }).click();
  await a.page.locator('.account__toggle .account__avatar:not(img)').waitFor({ timeout: 10000 });
  ok(
    'foto: removida, volta a inicial',
    profile?.avatar === null && (await toggle.textContent()) === 'A',
  );
  await a.page.keyboard.press('Escape');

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

  // Limite de gravações: o banco recusa, o app avisa, guarda no navegador e retoma depois.
  await a.page.keyboard.press('Escape'); // fecha o painel da conta, que cobre "Novo deck"
  rateLimited = true;
  await createDeck(a.page, 'Durante o limite');
  await waitFor(
    a.page,
    () => document.querySelector('.account__toggle')?.dataset.sync === 'error',
    null,
    {
      timeout: 15000,
    },
  );
  await toggle.click();
  const limited = await a.page.locator('.account__sync [role=status]').textContent();
  ok(
    'limite: aviso de muitas alterações',
    /Muitas alterações em pouco tempo/.test(limited ?? ''),
    limited,
  );
  ok(
    'limite: nada perdido (deck no navegador, fora da nuvem)',
    (await deckNames(a.page)).includes('Durante o limite') &&
      ![...rows.values()].some((r) => r.data?.name === 'Durante o limite'),
  );
  rateLimited = false;
  await a.page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await waitSynced(a.page);
  ok(
    'limite: retoma e envia depois',
    [...rows.values()].some((r) => r.data?.name === 'Durante o limite'),
  );

  // Registro recusado pela nuvem (spec 10): só ele fica de fora, a rodada termina bem,
  // o deck continua no navegador e a conta mostra qual não foi salvo.
  await a.page.keyboard.press('Escape');
  await createDeck(a.page, 'Recusado pela nuvem');
  await toggle.click();
  await a.page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await waitSynced(a.page);
  const refused = a.page.locator('.account__refused');
  await refused.waitFor({ timeout: 10000 });
  const refusedText = (await refused.textContent()) ?? '';
  ok(
    'recusado: aviso na conta com o nome do deck',
    /não foi salvo na sua conta/.test(refusedText) && refusedText.includes('Recusado pela nuvem'),
    refusedText,
  );
  ok(
    'recusado: fica no navegador e fora da nuvem; sincronização segue ok',
    (await deckNames(a.page)).includes('Recusado pela nuvem') &&
      ![...rows.values()].some((r) => r.data?.name === 'Recusado pela nuvem') &&
      (await a.page.locator('.account__toggle').getAttribute('data-sync')) === 'ok',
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
    (await deckNames(a.page)).length === 4,
    (await deckNames(a.page)).join(),
  );
  ok(
    'sair: sessão removida',
    (await a.page.evaluate(() => localStorage.getItem('archivist-auth'))) === null,
  );

  // Tablet (760–1099 px): o cabeçalho fica em uma linha só, com o botão "Entrar" (A, que
  // saiu) ou o avatar (B). Em 2026-12-05, em produção, "Sign in" ia até 844 px numa tela
  // de 768. Além de não rolar, exige folga: as fontes do Linux da CI saíram ~39 px mais
  // largas que as do Windows (e2e:decks em 768 px).
  for (const [who, device] of [
    ['Entrar', a],
    ['avatar', b],
  ]) {
    for (const lang of ['en', 'pt-BR']) {
      await device.page.locator('.language-select select').selectOption(lang);
      for (const width of [760, 768, 979, 1024, 1099]) {
        await device.page.setViewportSize({ width, height: 1024 });
        const fit = await device.page.evaluate(() => {
          const nav = document.querySelector('.app-nav').getBoundingClientRect();
          const end = document.querySelector('.app-header__end').getBoundingClientRect();
          return {
            scrollWidth: document.documentElement.scrollWidth,
            width: document.documentElement.clientWidth,
            slack: Math.round(end.left - nav.right),
            oneLine: Math.abs(nav.top + nav.height / 2 - (end.top + end.height / 2)) < 4,
          };
        });
        ok(
          `${width} ${lang} (${who}): cabeçalho em uma linha, sem rolagem e com folga`,
          fit.scrollWidth <= fit.width && fit.oneLine && fit.slack >= 40,
          JSON.stringify(fit),
        );
      }
    }
    await device.page.locator('.language-select select').selectOption('pt-BR');
  }
  await a.page.setViewportSize({ width: 768, height: 1024 });
  await a.page.screenshot({
    path: `${SHOTS}account-tablet.png`,
    clip: { x: 0, y: 0, width: 768, height: 80 },
  });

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

  // Excluir a conta (B, no celular), apagando também os dados deste navegador.
  await b.page.getByRole('button', { name: 'Excluir conta…' }).click();
  const dialog = b.page.locator('dialog.modal[open]');
  await dialog.waitFor();
  const confirm = dialog.getByRole('button', { name: 'Excluir conta para sempre' });
  ok('excluir: botão bloqueado até confirmar', await confirm.isDisabled());
  await dialog.getByLabel('Entendo que isso não pode ser desfeito').check();
  const o2 = await horizontalOverflow(b.page);
  ok('excluir: diálogo sem rolagem horizontal no celular', o2.scrollWidth <= o2.width);
  await b.page.waitForTimeout(300); // fim da animação de abertura
  await b.page.screenshot({ path: `${SHOTS}account-delete.png` });

  rpcMode = 'missing';
  await confirm.click();
  await dialog.getByRole('alert').waitFor();
  ok(
    'excluir: falha explicada e nada apagado',
    /ainda não está disponível/.test((await dialog.getByRole('alert').textContent()) ?? '') &&
      rows.size === 3 &&
      (await b.page.locator('.account__toggle').getAttribute('aria-label')) === 'Conta: Ana Teste',
  );

  rpcMode = 'ok';
  await dialog
    .getByLabel('Apagar também os decks, wantlists, binders e outras listas salvos neste navegador')
    .check();
  await confirm.click();
  await dialog.getByRole('heading', { name: 'Conta excluída' }).waitFor();
  ok('excluir: dados da nuvem apagados', rows.size === 0);
  ok(
    'excluir: saiu da conta e esqueceu a sessão',
    (await b.page.locator('.account__toggle').getAttribute('aria-label')) === 'Entrar' &&
      (await b.page.evaluate(() => localStorage.getItem('archivist-auth'))) === null,
  );
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await b.page
    .locator('.deck-card__name')
    .first()
    .waitFor({ state: 'detached', timeout: 5000 })
    .catch(() => undefined);
  ok(
    'excluir: decks deste navegador apagados (opção marcada)',
    (await deckNames(b.page)).length === 0,
    (await deckNames(b.page)).join(),
  );

  ok(
    'excluir a conta apaga antes as imagens dos links curtos (lista a pasta pelo Storage)',
    requests.some((r) => r === 'POST /storage/v1/object/list/share-previews'),
  );
  ok(
    'excluir a conta apaga antes as fotos das listas dos torneios (bucket privado, pelo Storage)',
    requests.some((r) => r === 'POST /storage/v1/object/list/tournament-photos'),
  );
  ok('só chamadas esperadas ao Supabase', unexpected.length === 0, unexpected.join(' | '));
  // O 404 da função ausente e o 400 do limite (simulados de propósito) aparecem no console.
  // No painel, o StrictMode do React (só em desenvolvimento) monta a tela duas vezes e cancela
  // a primeira consulta da idade do catálogo e dos preços: ERR_ABORTED esperado.
  const admErrors = errorsAdm.filter(
    (e) => !/\/api\/(catalog|prices)\/meta net::ERR_ABORTED/.test(e),
  );
  const errors = [...errorsA, ...errorsB, ...admErrors, ...errorsMiss].filter(
    (e) => !/status of (404|400)/.test(e),
  );
  ok('sem erros de console', errors.length === 0, errors.slice(0, 3).join(' || '));
  await a.context.close();
  await b.context.close();
} finally {
  await browser.close();
  stopVite();
}
process.exit(report.finish());
