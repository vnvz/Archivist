import { resolve, sep } from 'node:path';

/**
 * Entrega do frontend compilado (`apps/web/dist`) pelo próprio servidor, para
 * publicar o app inteiro como um único serviço (opcional; ver
 * docs/DEPLOYMENT.md). Sem dependências: `Bun.file` + gzip em memória.
 *
 * - `/` → `index.html` (o app usa rotas por hash, então não há outras páginas).
 * - `/assets/*` (nomes com hash do Vite) → cache de 1 ano, `immutable`.
 * - Demais arquivos → cache curto; `index.html` → `no-cache`.
 * - Texto (HTML, JS, CSS, SVG, JSON) comprimido com gzip quando aceito.
 * - Caminhos fora da pasta (`..`, barras invertidas, bytes nulos) → 404.
 */

/** Origem das imagens oficiais das cartas (`snapshot.source.baseUrl`). */
export const CARD_IMAGE_ORIGIN = 'https://api.gatcg.com';

/**
 * Contas e sincronização (Supabase; docs/ACCOUNTS.md). O projeto é escolhido por
 * variável de ambiente no build, então a política aceita os subdomínios do
 * Supabase (só HTTPS; o login em si é uma navegação, não passa por `connect-src`).
 */
export const ACCOUNT_ORIGIN = 'https://*.supabase.co';

/**
 * Política de segurança do conteúdo. `style-src 'unsafe-inline'` é necessário
 * porque o React aplica estilos via atributo `style` (barras das estatísticas,
 * proporção do canvas); scripts continuam restritos à própria origem.
 */
export function contentSecurityPolicy(apiOrigin: string | null): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${CARD_IMAGE_ORIGIN}`,
    // A API oficial também em connect-src: o service worker guarda as imagens das cartas.
    `connect-src 'self' ${CARD_IMAGE_ORIGIN} ${ACCOUNT_ORIGIN}${apiOrigin ? ` ${apiOrigin}` : ''}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** Cabeçalhos de segurança comuns a todas as respostas. */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

const COMPRESSIBLE = /\.(html|js|mjs|css|svg|json|txt|map|webmanifest)$/;

export interface WebHandlerOptions {
  /** Pasta do build do frontend. */
  readonly distDir: string;
  /** Origem extra permitida em `connect-src` (API em outro domínio); `null` = mesma origem. */
  readonly apiOrigin?: string | null;
}

export function createWebHandler({ distDir, apiOrigin = null }: WebHandlerOptions) {
  const root = resolve(distDir);
  const csp = contentSecurityPolicy(apiOrigin);
  const gzipCache = new Map<string, Uint8Array>();

  const resolvePath = (pathname: string): string | null => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return null;
    }
    if (decoded.includes('\0') || decoded.includes('\\')) return null;
    const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
    const full = resolve(root, relative);
    return full === root || full.startsWith(root + sep) ? full : null;
  };

  return async function handle(request: Request): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Método não permitido', {
        status: 405,
        headers: { allow: 'GET, HEAD', ...SECURITY_HEADERS },
      });
    }
    const { pathname } = new URL(request.url);
    const path = resolvePath(pathname);
    const file = path ? Bun.file(path) : null;
    if (!path || !file || !(await file.exists())) {
      return new Response('Não encontrado', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS },
      });
    }

    const isHtml = path.endsWith('.html');
    const headers = new Headers({
      ...SECURITY_HEADERS,
      'content-type': file.type,
      'cache-control': isHtml
        ? 'no-cache'
        : pathname.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600',
    });
    if (isHtml) headers.set('content-security-policy', csp);

    const acceptsGzip = /\bgzip\b/.test(request.headers.get('accept-encoding') ?? '');
    if (COMPRESSIBLE.test(path)) {
      headers.set('vary', 'accept-encoding');
      if (acceptsGzip) {
        let gz = gzipCache.get(path);
        if (!gz) {
          gz = Bun.gzipSync(new Uint8Array(await file.arrayBuffer()));
          // Só arquivos com hash no nome são imutáveis; os demais podem mudar no disco.
          if (pathname.startsWith('/assets/')) gzipCache.set(path, gz);
        }
        headers.set('content-encoding', 'gzip');
        return new Response(request.method === 'HEAD' ? null : gz, { headers });
      }
    }
    return new Response(request.method === 'HEAD' ? null : file, { headers });
  };
}

/**
 * Encaminha `/api/*` para a API e o resto para o frontend (quando há build).
 * `corsOrigin`: origem do frontend quando ele é publicado em outro domínio
 * (ex.: `https://deck.exemplo.com`); `null` = mesma origem, sem CORS.
 */
export function createRootHandler(
  api: { handle: (request: Request) => Response | Promise<Response> },
  web: ((request: Request) => Promise<Response>) | null,
  corsOrigin: string | null = null,
) {
  const corsFor = (request: Request): Record<string, string> =>
    corsOrigin && request.headers.get('origin') === corsOrigin
      ? {
          'access-control-allow-origin': corsOrigin,
          'access-control-expose-headers': 'etag',
          vary: 'origin',
        }
      : {};

  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/') || !web) {
      const cors = corsFor(request);
      // Pré-voo do navegador: `If-None-Match` (cache do catálogo) e o POST JSON do formulário de contato.
      if (request.method === 'OPTIONS' && cors['access-control-allow-origin']) {
        return new Response(null, {
          status: 204,
          headers: {
            ...SECURITY_HEADERS,
            ...cors,
            'access-control-allow-methods': 'GET, HEAD, POST',
            'access-control-allow-headers': 'if-none-match, content-type',
            'access-control-max-age': '86400',
          },
        });
      }
      const response = await api.handle(request);
      for (const [key, value] of Object.entries({ ...SECURITY_HEADERS, ...cors })) {
        if (!response.headers.has(key)) response.headers.set(key, value);
      }
      return response;
    }
    return web(request);
  };
}
