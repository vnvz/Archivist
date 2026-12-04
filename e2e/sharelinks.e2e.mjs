// Links curtos com prévia (spec 03), sem um projeto Supabase de verdade: como em
// e2e/account.e2e.mjs, a suíte sobe o Vite com uma configuração de conta fictícia
// e responde pela rede do navegador como o Supabase (tabela `shared_links`, Storage
// e o mínimo de `user_records` para a sincronização). A página /s/:id (função da
// Vercel) tem testes próprios em apps/server/test/share-page.test.ts.
// Requer `bun run dev` (servidor da API). Uso: bun run e2e:sharelinks
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectErrors, createReport, launchBrowser } from './lib.mjs';

const report = createReport();
const { ok } = report;
if (process.env.E2E_BASE_URL) {
  console.log('SKIP  links curtos: usa um servidor próprio do Vite (sem E2E_BASE_URL)');
  process.exit(report.finish());
}

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const SILVIE = readFileSync(
  fileURLToPath(
    new URL('../packages/core/test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
  ),
  'utf8',
).replace('Reduce to Ashes', 'Reduce to Ash');

const PORT = 5182;
const APP = `http://localhost:${PORT}/`;
const SUPABASE = 'https://e2e-links.supabase.co';
const USER = {
  id: '00000000-0000-4000-8000-000000000002',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'bia@example.com',
  app_metadata: { provider: 'discord', providers: ['discord'] },
  user_metadata: { full_name: 'Bia Teste' },
  created_at: '2026-11-24T00:00:00Z',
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
const links = new Map();
const files = new Map();
const uploads = [];
const removed = [];
const unexpected = [];
let limitReached = false;
/** Tabela sem privilégios para `authenticated` (o que aconteceu na 0.10.0). */
let permissionDenied = false;
let nextId = 0;
const newId = () => `Lk${String(++nextId).padStart(8, '0')}`;

const eqFilters = (url) =>
  [...url.searchParams]
    .filter(([name]) => !['select', 'order', 'offset', 'limit', 'columns'].includes(name))
    .map(
      ([name, raw]) =>
        (row) =>
          String(row[name]) === raw.replace(/^eq\./, ''),
    );

const COLUMNS = [
  'id',
  'record_id',
  'title',
  'description',
  'image_path',
  'created_at',
  'updated_at',
];
const pick = (row) => Object.fromEntries(COLUMNS.map((c) => [c, row[c]]));
const stamp = () => new Date(Date.now() + nextId).toISOString();

async function fakeSupabase(route) {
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
        'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
      },
    });
  }
  const single = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
  const path = url.pathname;

  // Sincronização em segundo plano: nuvem vazia que aceita o que chegar.
  if (path === '/rest/v1/user_records') {
    if (method === 'GET') return json(200, []);
    const body = request.postDataJSON();
    const items = (Array.isArray(body) ? body : [body]).map((item) => ({ ...item, version: 1 }));
    return json(201, single ? items[0] : items);
  }
  if (path === '/rest/v1/user_profiles') {
    return single ? json(406, { code: 'PGRST116', message: 'no rows' }) : json(200, []);
  }
  if (path === '/auth/v1/logout') return json(204);

  // Menu da conta (spec 13): "esta conta é admin?". Conta de teste comum.
  if (path === '/rest/v1/rpc/am_i_admin' && method === 'POST') return json(200, false);
  if (path === '/rest/v1/shared_links') {
    const matching = () => [...links.values()].filter((row) => eqFilters(url).every((f) => f(row)));
    if (method === 'GET') {
      const rows = matching().sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      const limit = Number(url.searchParams.get('limit') ?? rows.length);
      return json(200, rows.slice(0, limit).map(pick));
    }
    if (method === 'POST') {
      if (permissionDenied)
        return json(403, {
          code: '42501',
          message: 'permission denied for table shared_links',
        });
      if (limitReached)
        return json(400, {
          code: 'P0001',
          hint: 'link_limit',
          message: 'Shared link limit reached for this account',
        });
      const body = request.postDataJSON();
      const now = stamp();
      const row = {
        ...body,
        id: newId(),
        user_id: USER.id,
        image_path: null,
        created_at: now,
        updated_at: now,
      };
      links.set(row.id, row);
      return json(201, single ? pick(row) : [pick(row)]);
    }
    if (method === 'PATCH') {
      const patch = request.postDataJSON();
      const updated = matching().map((row) => {
        const next = { ...row, ...patch, updated_at: stamp() };
        links.set(row.id, next);
        return pick(next);
      });
      return json(200, single ? updated[0] : updated);
    }
    if (method === 'DELETE') {
      for (const row of matching()) links.delete(row.id);
      return json(204);
    }
  }

  const prefix = '/storage/v1/object/share-previews/';
  if (path.startsWith(prefix) && (method === 'POST' || method === 'PUT')) {
    const name = decodeURIComponent(path.slice(prefix.length));
    const raw = request.postDataBuffer() ?? Buffer.alloc(0);
    // O cliente do Supabase envia o Blob como multipart: o arquivo e o tipo ficam na parte dele.
    const contentType = request.headers()['content-type'] ?? '';
    let body = raw;
    let type = contentType;
    if (contentType.startsWith('multipart/form-data')) {
      const text = raw.toString('latin1');
      const part = text.search(/Content-Type: image\/[a-z]+\r\n\r\n/i);
      const start = text.indexOf('\r\n\r\n', part) + 4;
      const boundary = contentType.split('boundary=')[1];
      const end = text.indexOf(`\r\n--${boundary}`, start);
      type = part >= 0 ? /Content-Type: (image\/[a-z]+)/i.exec(text.slice(part))[1] : '';
      body = part >= 0 ? raw.subarray(start, end) : Buffer.alloc(0);
    }
    uploads.push({
      name,
      size: body.length,
      jpeg: body[0] === 0xff && body[1] === 0xd8,
      type,
      upsert: request.headers()['x-upsert'],
    });
    files.set(name, body);
    // Para conferir a imagem à mão: E2E_SAVE_PREVIEW=<arquivo.jpg>.
    if (process.env.E2E_SAVE_PREVIEW) writeFileSync(process.env.E2E_SAVE_PREVIEW, body);
    return json(200, { Key: `share-previews/${name}`, Id: name });
  }
  if (path === '/storage/v1/object/share-previews' && method === 'DELETE') {
    const { prefixes } = request.postDataJSON();
    for (const name of prefixes) {
      removed.push(name);
      files.delete(name);
    }
    return json(
      200,
      prefixes.map((name) => ({ name })),
    );
  }
  if (path === '/storage/v1/object/list/share-previews' && method === 'POST') {
    const { prefix: folder } = request.postDataJSON();
    return json(
      200,
      [...files.keys()]
        .filter((name) => name.startsWith(`${folder}/`))
        .map((name) => ({ name: name.slice(folder.length + 1) })),
    );
  }
  unexpected.push(`${method} ${path}`);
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

async function newDevice(browser, { signedIn }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(() => {
    if (!localStorage.getItem('ga-locale')) localStorage.setItem('ga-locale', 'pt-BR');
  });
  await context.route(`${SUPABASE}/**`, fakeSupabase);
  if (signedIn) {
    await context.addInitScript((session) => {
      if (!localStorage.getItem('e2e-seeded')) {
        localStorage.setItem('archivist-auth', session);
        localStorage.setItem('e2e-seeded', '1');
      }
    }, sessionJson());
  }
  return { context, page: await context.newPage() };
}

async function importSilvie(page) {
  await page.goto(`${APP}#/import`);
  await page.locator('.import-textarea').waitFor({ timeout: 30000 });
  await page.locator('.import-textarea').fill(SILVIE);
  await page.locator('.import-summary').waitFor();
  await page.getByLabel('Nome do deck').fill('Silvie <links>');
  await page.getByRole('button', { name: 'Criar deck' }).click();
  await page.locator('.deck-editor').waitFor();
}

async function openLinkTab(page) {
  await page.getByRole('button', { name: 'Exportar' }).click();
  const dialog = page.locator('dialog.modal[open]');
  await dialog.getByRole('tab', { name: 'Link e código' }).click();
  return dialog;
}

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

// ------------------------------------------------------------------- testes
await waitForServer(APP);
const browser = await launchBrowser();
try {
  // Sem conta: a seção explica e oferece o login, sem botão de criar.
  {
    const { context, page } = await newDevice(browser, { signedIn: false });
    await importSilvie(page);
    const dialog = await openLinkTab(page);
    ok(
      'sem conta: pede para entrar',
      (await dialog.getByText(/Entre na sua conta para ter um link curto/).isVisible()) &&
        (await dialog.getByRole('button', { name: 'Criar link curto' }).count()) === 0,
    );
    ok(
      'sem conta: o link longo é o link (à vista, sem seção recolhida)',
      (await dialog.locator('textarea.export-link').isVisible()) &&
        (await dialog.locator('details.short-link__more').count()) === 0,
    );
    if (process.env.E2E_SHOT) {
      await dialog.screenshot({ path: `${process.env.E2E_SHOT}/link-signed-out.png` });
    }
    await context.close();
  }

  const { context, page } = await newDevice(browser, { signedIn: true });
  const errors = collectErrors(page, 'links');
  await importSilvie(page);
  let dialog = await openLinkTab(page);
  await dialog.getByRole('button', { name: 'Criar link curto' }).click();
  const url = dialog.locator('.short-link__url');
  await url.waitFor({ timeout: 30000 });
  const short = await url.inputValue();
  // Para conferir o visual à mão: E2E_SHOT=<pasta> salva prints da aba com o link.
  if (process.env.E2E_SHOT) {
    await page.waitForTimeout(400);
    await dialog.screenshot({ path: `${process.env.E2E_SHOT}/link-top.png` });
    await dialog.locator('.short-link').scrollIntoViewIfNeeded();
    await dialog.screenshot({ path: `${process.env.E2E_SHOT}/link.png` });
  }
  ok(
    'com conta: link curto principal; link longo recolhido em "Link sem conta"',
    !(await dialog.locator('textarea.export-link').isVisible()) &&
      (await dialog.locator('details.short-link__more summary').allTextContents()).join('|') ===
        'Código para embutir|Link sem conta (longo)',
  );
  const [row] = [...links.values()];
  ok('criar: link curto /s/<id>', short === `${APP}s/${row.id}`, short);
  ok(
    'linha: código GADB1, título e resumo do deck',
    row.code.startsWith('GADB1;') &&
      row.kind === 'deck' &&
      row.title === 'Silvie <links>' &&
      /^Silvie, .+ · Standard · Main 60 · Material 12$/.test(row.description),
    JSON.stringify({ title: row.title, description: row.description }),
  );
  ok(
    'imagem: JPEG até 400 KB na pasta da conta',
    uploads.length === 1 &&
      uploads[0].jpeg &&
      uploads[0].type === 'image/jpeg' &&
      uploads[0].size > 1000 &&
      uploads[0].size <= 400 * 1024 &&
      uploads[0].name === `${USER.id}/${row.id}.jpg` &&
      row.image_path === uploads[0].name,
    JSON.stringify(uploads[0]),
  );

  await dialog.locator('summary', { hasText: 'Código para embutir' }).click();
  await dialog.getByRole('tab', { name: 'Markdown' }).click();
  const markdown = await dialog.locator('.short-link__snippet').inputValue();
  ok(
    'código para embutir (Markdown) com imagem e link curto',
    markdown.startsWith('[![Silvie <links>](') &&
      markdown.includes(
        `${SUPABASE}/storage/v1/object/public/share-previews/${USER.id}/${row.id}.jpg?v=`,
      ) &&
      markdown.endsWith(`](${short})`),
    markdown,
  );
  await dialog.getByRole('tab', { name: 'HTML' }).click();
  ok(
    'HTML escapado',
    (await dialog.locator('.short-link__snippet').inputValue()).includes(
      'alt="Silvie &lt;links&gt;"',
    ),
  );
  const violations = await audit(page, 'dialog.modal[open]');
  ok('axe: exportação com link curto', violations.length === 0, violations.join(' | '));
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();

  // Reabrir: o link do deck aparece de novo (lido da conta).
  dialog = await openLinkTab(page);
  await dialog.locator('.short-link__url').waitFor({ timeout: 30000 });
  ok(
    'reabrir: mostra o link existente',
    (await dialog.locator('.short-link__url').inputValue()) === short,
  );

  // Atualizar: mesma id, imagem substituída, nova data.
  const before = links.get(row.id).updated_at;
  await dialog.getByRole('button', { name: 'Atualizar link' }).click();
  await dialog.getByText('Link atualizado').waitFor({ timeout: 30000 });
  ok(
    'atualizar: mesmo link, imagem substituída',
    links.size === 1 &&
      links.get(row.id).updated_at !== before &&
      uploads.length === 2 &&
      uploads[1].upsert === 'true',
    JSON.stringify(uploads[1]),
  );
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();

  // Meus links: lista e revoga (imagem apagada pela API do Storage, depois a linha).
  await page.locator('.account__toggle').click();
  await page.getByRole('button', { name: 'Meus links' }).click();
  const mine = page.locator('dialog.modal[open]');
  await mine.locator('.my-links__item').waitFor({ timeout: 30000 });
  ok(
    'Meus links: lista o link com o deck de origem',
    (await mine.locator('.my-links__item').count()) === 1 &&
      (await mine.locator('.my-links__item').innerText()).includes('deck “Silvie <links>”'),
  );
  await mine.getByRole('button', { name: 'Revogar' }).click();
  await page.locator('dialog.modal[open]').last().getByRole('button', { name: 'Revogar' }).click();
  await mine.getByText('Link revogado.').waitFor({ timeout: 30000 });
  ok(
    'revogar: imagem e linha apagadas',
    links.size === 0 && removed.includes(`${USER.id}/${row.id}.jpg`) && files.size === 0,
  );
  ok(
    'Meus links: lista vazia depois de revogar',
    (await mine.locator('.my-links__item').count()) === 0,
  );
  await mine.getByRole('button', { name: 'Fechar', exact: true }).click();

  // Limite de 200 links: o banco recusa e a tela explica.
  limitReached = true;
  dialog = await openLinkTab(page);
  await dialog.getByRole('button', { name: 'Criar link curto' }).click();
  await dialog.getByText(/limite de 200 links/).waitFor({ timeout: 30000 });
  ok('limite: mensagem clara e nenhuma imagem enviada', uploads.length === 2);
  limitReached = false;

  // Banco sem permissão na tabela: a tela diz que o recurso não está disponível
  // (o detalhe técnico vai só para o console).
  permissionDenied = true;
  await dialog.getByRole('button', { name: 'Criar link curto' }).click();
  await dialog
    .getByText('Os links curtos ainda não estão disponíveis neste site.')
    .waitFor({ timeout: 30000 });
  ok('sem permissão no banco: mensagem de recurso indisponível', uploads.length === 2);
  permissionDenied = false;

  ok('só chamadas esperadas ao Supabase', unexpected.length === 0, unexpected.join(' | '));
  const realErrors = errors.filter((e) => !/status of (400|403)/.test(e));
  ok('sem erros no console', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
  await context.close();
} finally {
  await browser.close();
  stopVite();
}
process.exit(report.finish());
