import { handleClientError } from './report';

/**
 * Função da Vercel para `POST /api/client-error` (o arquivo publicado é
 * `api/client-error.ts`, na raiz, que só reexporta isto). A linha vai para os logs da
 * função no painel da Vercel; nada é gravado em banco.
 */
export function POST(request: Request): Promise<Response> {
  return handleClientError(request, (line) => console.error(line));
}
