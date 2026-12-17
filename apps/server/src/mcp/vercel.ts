import webPackage from '../../../web/package.json';
import { createSupabaseTokenVerifier } from './auth';
import { createCatalogSource, createSupabaseRecordsReader } from './data';
import { handleMcp, type McpDeps } from './handler';

/**
 * Função da Vercel do conector MCP (`/mcp` e os metadados em `/.well-known/…`, reescritos
 * para `/api/mcp` no `vercel.json`; o arquivo publicado é `api/mcp.ts`, que só reexporta
 * isto). Variáveis: as mesmas das contas (`SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` ou as
 * `VITE_…` do build); opcionais `MCP_PUBLIC_ORIGIN` e `MCP_CATALOG_URL` (`docs/MCP.md` §6).
 */
export function loadMcpDeps(
  env: Readonly<Record<string, string | undefined>>,
  logger?: Pick<Console, 'error'>,
): McpDeps {
  const url = (env['SUPABASE_URL']?.trim() || env['VITE_SUPABASE_URL']?.trim() || '')
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/, '');
  const key =
    env['SUPABASE_PUBLISHABLE_KEY']?.trim() || env['VITE_SUPABASE_PUBLISHABLE_KEY']?.trim() || '';
  const configured = url !== '' && key !== '';
  return {
    authorizationServer: configured ? `${url}/auth/v1` : null,
    verifyToken: configured ? createSupabaseTokenVerifier({ url, publishableKey: key }) : null,
    readRecords: configured ? createSupabaseRecordsReader({ url, publishableKey: key }) : null,
    catalog: createCatalogSource({}),
    catalogUrl: env['MCP_CATALOG_URL']?.trim() || null,
    publicOrigin: env['MCP_PUBLIC_ORIGIN']?.trim().replace(/\/+$/, '') || null,
    siteVersion: webPackage.version,
    now: () => new Date(),
    ...(logger ? { logger } : {}),
  };
}

let deps: McpDeps | null = null;

function handle(request: Request): Promise<Response> {
  deps ??= loadMcpDeps(process.env, console);
  return handleMcp(request, deps);
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
export const HEAD = handle;
export const OPTIONS = handle;
