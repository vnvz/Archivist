import { loadUsageDeps } from './config';
import { handleUsage, type UsageDeps } from './handler';

/**
 * Função da Vercel para `POST /api/usage` (o arquivo publicado é `api/usage.ts`, na raiz, que
 * só reexporta isto). Roda no runtime Bun da Vercel; as variáveis vêm do painel da Vercel e
 * nunca vão para o navegador. O IP chega no cabeçalho `x-real-ip`, definido pela própria
 * Vercel, e só alimenta os códigos do limite e dos visitantes do dia (nunca é guardado).
 */
let deps: UsageDeps | null = null;

export function POST(request: Request): Promise<Response> {
  if (!deps) {
    deps = loadUsageDeps(process.env, console);
    // Desativada responde 204 (sem erro no navegador): o aviso fica no log da função.
    if (!deps.store)
      console.warn('[usage] Contagem de uso desativada (veja apps/server/.env.example)');
  }
  return handleUsage(request, deps);
}
