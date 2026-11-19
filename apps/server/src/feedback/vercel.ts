import { loadFeedbackDeps } from './config';
import { handleFeedback, type FeedbackDeps } from './handler';

/**
 * Função da Vercel para `POST /api/feedback` (o arquivo publicado é
 * `api/feedback.ts`, na raiz, que só reexporta isto). Roda no runtime Bun da
 * Vercel (`bunVersion` no `vercel.json`); as variáveis de ambiente vêm do
 * painel da Vercel e nunca vão para o navegador (não têm o prefixo `VITE_`).
 * O IP chega no cabeçalho `x-real-ip`, definido pela própria Vercel.
 */
let deps: FeedbackDeps | null = null;

export function POST(request: Request): Promise<Response> {
  deps ??= loadFeedbackDeps(process.env, console);
  return handleFeedback(request, deps);
}
