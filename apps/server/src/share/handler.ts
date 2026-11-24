import { SHARE_ID_PATTERN, escapeHtml } from '../../../../packages/core/src/interchange/share-link';

/**
 * Página `/s/:id` dos links curtos com prévia (spec 03; docs/ARCHITECTURE.md
 * §5.23). Lê UM link pela função pública `get_shared_link` do Supabase (com a
 * chave publicável, a mesma do app) e responde um HTML mínimo com as metatags
 * de prévia (Open Graph e Twitter) e o redirecionamento para o deck
 * compartilhado (`/#/share/<código>`). Sem scripts; todo texto escapado.
 */

export interface SharedLink {
  readonly code: string;
  readonly title: string;
  readonly description: string;
  readonly imagePath: string | null;
  readonly updatedAt: string;
}

export interface SharePageDeps {
  /** `null` = link inexistente ou revogado. Lança em erro do banco ou da rede. */
  readonly getLink: ((id: string) => Promise<SharedLink | null>) | null;
  /** Base pública das imagens (`…/storage/v1/object/public/share-previews/`). */
  readonly imageBase: string;
  readonly siteName: string;
  readonly logger?: Pick<Console, 'error'>;
}

/** Política restrita da própria página: nenhum script, só a imagem e o estilo inline. */
const PAGE_CSP =
  "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function page(status: number, body: string, cache: string): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': cache,
      'content-security-policy': PAGE_CSP,
      'x-robots-tag': 'noindex, nofollow',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
    },
  });
}

const STYLE =
  'body{font-family:system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#10131b;color:#ece6d6;text-align:center;padding:16px}a{color:#d9b867}';

function shell(head: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">${head}<style>${STYLE}</style></head><body>${body}</body></html>`;
}

/** Mesmo fragmento do link de compartilhamento do app (`features/share/share-link.ts`). */
function shareFragment(code: string): string {
  return `#/share/${encodeURIComponent(code)}`;
}

export async function handleSharePage(request: Request, deps: SharePageDeps): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;
  const id = url.searchParams.get('id') ?? '';
  const notFound = () =>
    page(
      404,
      shell(
        `<title>${escapeHtml(deps.siteName)}</title>`,
        `<main><h1>Link not found</h1><p>This link does not exist or was removed.</p><p><a href="${escapeHtml(origin)}/">${escapeHtml(deps.siteName)}</a></p></main>`,
      ),
      'public, s-maxage=60',
    );
  if (!SHARE_ID_PATTERN.test(id)) return notFound();
  if (!deps.getLink) {
    return page(
      503,
      shell('<title>Unavailable</title>', '<p>Temporarily unavailable.</p>'),
      'no-store',
    );
  }
  let link: SharedLink | null;
  try {
    link = await deps.getLink(id);
  } catch (error) {
    deps.logger?.error('share-page: falha ao ler o link', error);
    return page(
      503,
      shell(
        '<title>Unavailable</title>',
        `<main><p>Temporarily unavailable. Try again in a moment.</p><p><a href="${escapeHtml(origin)}/">${escapeHtml(deps.siteName)}</a></p></main>`,
      ),
      'no-store',
    );
  }
  if (!link) return notFound();

  const shortUrl = `${origin}/s/${id}`;
  const target = `${origin}/${shareFragment(link.code)}`;
  const image = link.imagePath
    ? `${deps.imageBase}${link.imagePath.split('/').map(encodeURIComponent).join('/')}?v=${encodeURIComponent(link.updatedAt)}`
    : null;
  const meta = (property: string, content: string) =>
    `<meta property="${property}" content="${escapeHtml(content)}">`;
  const named = (name: string, content: string) =>
    `<meta name="${name}" content="${escapeHtml(content)}">`;
  const head = [
    `<title>${escapeHtml(link.title)} · ${escapeHtml(deps.siteName)}</title>`,
    named('description', link.description),
    meta('og:type', 'website'),
    meta('og:site_name', deps.siteName),
    meta('og:title', link.title),
    meta('og:description', link.description),
    meta('og:url', shortUrl),
    ...(image
      ? [
          meta('og:image', image),
          meta('og:image:type', 'image/jpeg'),
          meta('og:image:width', '1200'),
          meta('og:image:height', '630'),
          meta('og:image:alt', link.title),
          named('twitter:card', 'summary_large_image'),
          named('twitter:image', image),
        ]
      : [named('twitter:card', 'summary')]),
    named('twitter:title', link.title),
    named('twitter:description', link.description),
    `<meta http-equiv="refresh" content="0; url=${escapeHtml(target)}">`,
  ].join('');
  const body = `<main><h1>${escapeHtml(link.title)}</h1><p>${escapeHtml(link.description)}</p><p><a href="${escapeHtml(target)}">Open the deck</a></p></main>`;
  return page(200, shell(head, body), 'public, s-maxage=300, stale-while-revalidate=86400');
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Leitor pela API REST do Supabase (`rpc/get_shared_link`), com a chave publicável. */
export function createSupabaseLinkReader(options: {
  readonly url: string;
  readonly publishableKey: string;
  readonly fetch?: Fetch;
  readonly timeoutMs?: number;
}): (id: string) => Promise<SharedLink | null> {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const base = options.url.replace(/\/+$/, '');
  const headers: Record<string, string> = {
    apikey: options.publishableKey,
    'content-type': 'application/json',
  };
  if (!options.publishableKey.startsWith('sb_'))
    headers['authorization'] = `Bearer ${options.publishableKey}`;
  return async (id) => {
    const response = await doFetch(`${base}/rest/v1/rpc/get_shared_link`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ p_id: id }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });
    if (!response.ok) throw new Error(`get_shared_link: HTTP ${response.status}`);
    const rows = (await response.json()) as unknown;
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row || typeof row !== 'object') return null;
    const r = row as Record<string, unknown>;
    if (typeof r['code'] !== 'string' || typeof r['title'] !== 'string') return null;
    return {
      code: r['code'],
      title: r['title'],
      description: typeof r['description'] === 'string' ? r['description'] : '',
      imagePath: typeof r['image_path'] === 'string' ? r['image_path'] : null,
      updatedAt: typeof r['updated_at'] === 'string' ? r['updated_at'] : '',
    };
  };
}

/** Monta as dependências a partir das variáveis de ambiente do servidor (DEPLOYMENT.md §2.3). */
export function loadSharePageDeps(
  env: Readonly<Record<string, string | undefined>>,
  logger?: Pick<Console, 'error'>,
): SharePageDeps {
  const url = env['SUPABASE_URL']?.trim() || env['VITE_SUPABASE_URL']?.trim() || null;
  const key =
    env['SUPABASE_PUBLISHABLE_KEY']?.trim() || env['VITE_SUPABASE_PUBLISHABLE_KEY']?.trim() || null;
  const base = url?.replace(/\/+$/, '') ?? '';
  return {
    getLink: url && key ? createSupabaseLinkReader({ url, publishableKey: key }) : null,
    imageBase: `${base}/storage/v1/object/public/share-previews/`,
    siteName: 'Archivist',
    ...(logger ? { logger } : {}),
  };
}
