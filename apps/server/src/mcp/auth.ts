/**
 * Login do conector MCP (`docs/MCP.md` §3). O servidor de autorização é o próprio Supabase
 * Auth (servidor OAuth 2.1, com registro dinâmico de clientes); este servidor só:
 *
 * - publica os metadados do recurso protegido (RFC 9728), apontando para o Supabase;
 * - confere o token de cada pedido no próprio Supabase (`GET /auth/v1/user`), o que funciona
 *   com chaves simétricas ou assimétricas e recusa sessões encerradas;
 * - exige a declaração `client_id`: só tokens emitidos para um app conectado (OAuth) entram,
 *   não a sessão do site.
 *
 * O token nunca é guardado nem registrado em log; só fica num cache curto em memória para não
 * consultar o Supabase a cada mensagem de uma mesma conversa.
 */

export interface VerifiedToken {
  readonly userId: string;
  /** App conectado que recebeu o token (declaração `client_id`). */
  readonly clientId: string;
}

/** `null` = token inválido, expirado ou não emitido para um app conectado. */
export type TokenVerifier = (token: string) => Promise<VerifiedToken | null>;

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Declarações do JWT, sem conferir a assinatura (só usado depois que o Supabase o aceitou). */
export function jwtClaims(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const value = JSON.parse(json) as unknown;
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Token do cabeçalho `Authorization: Bearer …` (somente esse meio é aceito). */
export function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

const CACHE_MS = 60_000;
const CACHE_MAX = 200;

export function createSupabaseTokenVerifier(options: {
  readonly url: string;
  readonly publishableKey: string;
  readonly fetch?: Fetch;
  readonly timeoutMs?: number;
  readonly now?: () => number;
}): TokenVerifier {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? Date.now;
  const base = options.url.replace(/\/+$/, '');
  const cache = new Map<string, { value: VerifiedToken; until: number }>();

  return async (token) => {
    const cached = cache.get(token);
    if (cached && cached.until > now()) return cached.value;
    cache.delete(token);

    const claims = jwtClaims(token);
    const clientId = claims?.['client_id'];
    const exp = claims?.['exp'];
    if (typeof clientId !== 'string' || clientId === '') return null;
    if (typeof exp !== 'number' || exp * 1000 <= now()) return null;

    const response = await doFetch(`${base}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: options.publishableKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error(`auth/v1/user: HTTP ${response.status}`);
    const user = (await response.json()) as { id?: unknown };
    if (typeof user.id !== 'string' || user.id !== claims?.['sub']) return null;

    const value: VerifiedToken = { userId: user.id, clientId };
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(token, { value, until: Math.min(now() + CACHE_MS, exp * 1000) });
    return value;
  };
}

/** Metadados do recurso protegido (RFC 9728) para o endereço `resource`. */
export function protectedResourceMetadata(resource: string, authorizationServer: string) {
  return {
    resource,
    authorization_servers: [authorizationServer],
    bearer_methods_supported: ['header'],
    resource_name: 'Archivist',
    resource_documentation: 'https://github.com/vnvz/Archivist/blob/main/docs/MCP.md',
  };
}

/** Endereço dos metadados do recurso `…/mcp` (inserção do caminho, RFC 9728 §3.1). */
export function resourceMetadataUrl(resource: string): string {
  const url = new URL(resource);
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
}
