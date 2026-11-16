/**
 * Servidor local que imita a publicação estática da Vercel: entrega
 * `apps/web/dist` aplicando as reescritas e os cabeçalhos do `vercel.json`.
 * Serve para rodar os testes ponta a ponta contra o build estático:
 *
 *   bun run build:static && bun run preview:static
 *   E2E_BASE_URL=http://localhost:3000/ bun run e2e
 *
 * Só entende os padrões usados no `vercel.json` deste projeto (caminhos fixos
 * e o sufixo `(.*)`); não é uma reimplementação da Vercel.
 */
import { resolve, sep } from 'node:path';
import { loadVercelConfig, matchesSource, type VercelConfig } from './vercel-config';

const repoRoot = resolve(import.meta.dir, '../../..');
const config: VercelConfig = await loadVercelConfig(resolve(repoRoot, 'vercel.json'));
const distDir = resolve(repoRoot, config.outputDirectory);
const port = Number(Bun.env['PORT'] ?? 3000);

const server = Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);
    const rewrite = config.rewrites.find((rule) => matchesSource(rule.source, url.pathname));
    const pathname = rewrite ? rewrite.destination : url.pathname;
    const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
    const filePath = resolve(distDir, relative);

    const headers = new Headers();
    for (const rule of config.headers) {
      if (!matchesSource(rule.source, url.pathname)) continue;
      for (const { key, value } of rule.headers) headers.set(key, value); // a última regra vence
    }

    const file = Bun.file(filePath);
    if (!filePath.startsWith(distDir + sep) || !(await file.exists())) {
      return new Response('Not found', { status: 404, headers });
    }
    const etag = `"${file.size.toString(16)}-${file.lastModified.toString(16)}"`;
    headers.set('etag', etag);
    if (request.headers.get('if-none-match') === etag) {
      return new Response(null, { status: 304, headers });
    }
    headers.set('content-type', file.type);
    return new Response(file, { headers });
  },
});

console.info(`Prévia estática (vercel.json) em http://localhost:${server.port}`);
