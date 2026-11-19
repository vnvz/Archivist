import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRootHandler, createWebHandler } from '../src/web';

let dir: string;
let secret: string;

beforeAll(() => {
  const base = mkdtempSync(join(tmpdir(), 'ga-web-'));
  dir = join(base, 'dist');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>App</title>');
  writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'console.log("app");'.repeat(50));
  writeFileSync(join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  secret = join(base, 'segredo.txt');
  writeFileSync(secret, 'não deve sair');
});

afterAll(() => rmSync(join(dir, '..'), { recursive: true, force: true }));

const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  createWebHandler({ distDir: dir })(new Request(`http://localhost${path}`, { headers, method }));

describe('frontend estático', () => {
  it('/ entrega o index.html sem cache, com CSP e cabeçalhos de segurança', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain('img-src');
    expect(csp).toContain('https://api.gatcg.com');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.text()).toContain('<title>App</title>');
  });

  it('assets com hash: cache imutável e gzip quando aceito', async () => {
    const res = await get('/assets/index-abc123.js', { 'accept-encoding': 'gzip, br' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('content-encoding')).toBe('gzip');
    const body = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(Bun.gunzipSync(body))).toStartWith('console.log');
    const plain = await get('/assets/index-abc123.js');
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(await plain.text()).toStartWith('console.log');
  });

  it('outros arquivos: cache curto', async () => {
    const res = await get('/favicon.svg');
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
  });

  it('não sai da pasta do build', async () => {
    for (const path of [
      '/../segredo.txt',
      '/%2e%2e/segredo.txt',
      '/assets/%2e%2e/%2e%2e/segredo.txt',
      '/..%5csegredo.txt',
      '/%00index.html',
      '/%E0%A4%A',
    ]) {
      const res = await get(path);
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain('não deve sair');
    }
  });

  it('arquivo inexistente: 404; método não GET/HEAD: 405', async () => {
    expect((await get('/nada.js')).status).toBe(404);
    expect((await get('/', {}, 'POST')).status).toBe(405);
    const head = await get('/', {}, 'HEAD');
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });
});

describe('roteamento do servidor', () => {
  const api = {
    handle: (request: Request) =>
      Response.json({ path: new URL(request.url).pathname }, { status: 200 }),
  };

  it('/api vai para a API (com nosniff); o resto para o frontend', async () => {
    const root = createRootHandler(api, createWebHandler({ distDir: dir }));
    const apiRes = await root(new Request('http://localhost/api/health'));
    expect(await apiRes.json()).toEqual({ path: '/api/health' });
    expect(apiRes.headers.get('x-content-type-options')).toBe('nosniff');
    const webRes = await root(new Request('http://localhost/'));
    expect(webRes.headers.get('content-type')).toContain('text/html');
  });

  it('sem build, tudo vai para a API (só API)', async () => {
    const root = createRootHandler(api, null);
    expect(await (await root(new Request('http://localhost/'))).json()).toEqual({ path: '/' });
  });
});

describe('CORS (frontend em outro domínio)', () => {
  const api = { handle: () => Response.json({ ok: true }, { headers: { etag: '"v1"' } }) };
  const ORIGIN = 'https://deck.exemplo.com';
  const root = createRootHandler(api, null, ORIGIN);

  it('libera só a origem configurada e expõe o ETag', async () => {
    const ok = await root(new Request('http://api/api/catalog', { headers: { origin: ORIGIN } }));
    expect(ok.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(ok.headers.get('access-control-expose-headers')).toBe('etag');
    const other = await root(
      new Request('http://api/api/catalog', { headers: { origin: 'https://outro.com' } }),
    );
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('responde ao pré-voo com If-None-Match e o POST JSON do formulário permitidos', async () => {
    const res = await root(
      new Request('http://api/api/catalog', { method: 'OPTIONS', headers: { origin: ORIGIN } }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-headers')).toBe('if-none-match, content-type');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, HEAD, POST');
  });

  it('sem CORS configurado, nenhum cabeçalho de CORS', async () => {
    const res = await createRootHandler(
      api,
      null,
    )(new Request('http://api/api/catalog', { headers: { origin: ORIGIN } }));
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});
