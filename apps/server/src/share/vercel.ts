import { handleSharePage, loadSharePageDeps, type SharePageDeps } from './handler';

/**
 * Função da Vercel para `GET /s/:id` (reescrita para `/api/share-page?id=:id`
 * no `vercel.json`; o arquivo publicado é `api/share-page.ts`, que só
 * reexporta isto). As variáveis vêm do painel da Vercel (DEPLOYMENT.md §2.3).
 */
let deps: SharePageDeps | null = null;

export function GET(request: Request): Promise<Response> {
  deps ??= loadSharePageDeps(process.env, console);
  return handleSharePage(request, deps);
}
