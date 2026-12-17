import {
  bearerToken,
  protectedResourceMetadata,
  resourceMetadataUrl,
  type TokenVerifier,
} from './auth';
import type { CatalogData, RecordKind, RecordsReader, UserRecords } from './data';
import {
  JSONRPC_INVALID_REQUEST,
  JSONRPC_PARSE_ERROR,
  SUPPORTED_PROTOCOL_VERSIONS,
  handleRpcMessage,
  rpcError,
} from './protocol';
import { SERVER_INSTRUCTIONS, TOOLS, type ToolContext } from './tools';

/**
 * Camada HTTP do conector MCP (`docs/MCP.md`): transporte "Streamable HTTP" sem sessão e sem
 * SSE. Cada `POST /mcp` leva uma mensagem JSON-RPC e recebe a resposta em JSON. Rotas (com as
 * reescritas do `vercel.json`):
 *
 * - `POST /mcp`                                        → mensagens (exige login);
 * - `GET /.well-known/oauth-protected-resource[/mcp]`  → metadados do recurso (`?metadata`);
 * - outros métodos em `/mcp`                           → 405.
 */

export interface McpDeps {
  /** `https://<projeto>.supabase.co/auth/v1`; `null` = contas não configuradas (503). */
  readonly authorizationServer: string | null;
  readonly verifyToken: TokenVerifier | null;
  readonly readRecords: RecordsReader | null;
  /** Catálogo a partir do endereço público do snapshot. */
  readonly catalog: (url: string) => Promise<CatalogData>;
  /** Endereço do snapshot; `null` = `/api/catalog` no mesmo site do pedido. */
  readonly catalogUrl: string | null;
  /** Origem pública (`https://archivist.moe`); `null` = a do pedido. */
  readonly publicOrigin: string | null;
  readonly siteVersion: string;
  readonly now: () => Date;
  readonly logger?: Pick<Console, 'error'>;
}

const MAX_BODY_BYTES = 256 * 1024;

/** Origens de navegador aceitas (as chamadas do Claude vêm de servidores, sem `Origin`). */
const BROWSER_ORIGINS = ['https://claude.ai', 'https://claude.com'];

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });

export async function handleMcp(request: Request, deps: McpDeps): Promise<Response> {
  const url = new URL(request.url);
  const origin = deps.publicOrigin ?? url.origin;
  const resource = `${origin}/mcp`;

  if (url.searchParams.has('metadata')) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json(405, { error: 'method_not_allowed' }, { allow: 'GET' });
    }
    if (!deps.authorizationServer) return json(404, { error: 'not_configured' });
    return json(200, protectedResourceMetadata(resource, deps.authorizationServer), {
      'cache-control': 'public, max-age=3600',
    });
  }

  if (request.method !== 'POST') {
    return json(405, { error: 'method_not_allowed' }, { allow: 'POST' });
  }

  const browserOrigin = request.headers.get('origin');
  if (browserOrigin && browserOrigin !== origin && !BROWSER_ORIGINS.includes(browserOrigin)) {
    return json(403, rpcError(null, JSONRPC_INVALID_REQUEST, 'Origin not allowed.'));
  }

  if (!deps.authorizationServer || !deps.verifyToken || !deps.readRecords) {
    return json(503, rpcError(null, JSONRPC_INVALID_REQUEST, 'Accounts are not configured.'));
  }

  const challenge = (error?: string) =>
    [
      `Bearer resource_metadata="${resourceMetadataUrl(resource)}"`,
      ...(error ? [`error="${error}"`] : []),
    ].join(', ');
  const token = bearerToken(request);
  if (!token) {
    return json(401, rpcError(null, JSONRPC_INVALID_REQUEST, 'Sign-in required.'), {
      'www-authenticate': challenge(),
    });
  }
  let verified;
  try {
    verified = await deps.verifyToken(token);
  } catch (error) {
    deps.logger?.error('mcp: token check failed', error);
    return json(503, rpcError(null, JSONRPC_INVALID_REQUEST, 'Sign-in check unavailable.'));
  }
  if (!verified) {
    return json(401, rpcError(null, JSONRPC_INVALID_REQUEST, 'Invalid or expired token.'), {
      'www-authenticate': challenge('invalid_token'),
    });
  }

  const version = request.headers.get('mcp-protocol-version');
  if (version && !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
    return json(
      400,
      rpcError(null, JSONRPC_INVALID_REQUEST, `Unsupported protocol version: ${version}`),
    );
  }

  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) {
    return json(413, rpcError(null, JSONRPC_INVALID_REQUEST, 'Message too large.'));
  }
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) {
    return json(413, rpcError(null, JSONRPC_INVALID_REQUEST, 'Message too large.'));
  }
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return json(400, rpcError(null, JSONRPC_PARSE_ERROR, 'Parse error.'));
  }
  if (Array.isArray(message)) {
    return json(400, rpcError(null, JSONRPC_INVALID_REQUEST, 'Batches are not supported.'));
  }

  const catalogUrl = deps.catalogUrl ?? `${origin}/api/catalog`;
  const readRecords = deps.readRecords;
  const context: ToolContext = {
    catalog: () => deps.catalog(catalogUrl),
    records: (kinds: readonly RecordKind[]): Promise<UserRecords> => readRecords(token, kinds),
    siteVersion: deps.siteVersion,
    now: deps.now,
  };
  const response = await handleRpcMessage(
    message,
    {
      name: 'archivist',
      title: 'Archivist',
      version: deps.siteVersion,
      instructions: SERVER_INSTRUCTIONS,
    },
    TOOLS,
    context,
    deps.logger,
  );
  if (response === null) return new Response(null, { status: 202 });
  return json(200, response);
}
