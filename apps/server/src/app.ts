import { Elysia } from 'elysia';
import type { CatalogService } from './catalog/service';
import { clientIp, handleFeedback, type FeedbackDeps } from './feedback/handler';

/** Partes do serviço de catálogo usadas pelas rotas (facilita dublês em testes). */
export type CatalogProvider = Pick<CatalogService, 'getMeta' | 'getEncoded' | 'status'>;

export interface AppOptions {
  /** Formulário de contato; ausente = `/api/feedback` responde 503. */
  readonly feedback?: FeedbackDeps;
  /** IP da conexão (o `Bun.serve` informa; `app.handle` sozinho não sabe). */
  readonly ipOf?: (request: Request) => string | null;
}

const UNAVAILABLE = {
  error: 'catalog-unavailable',
  message: 'O catálogo ainda não foi sincronizado com a API oficial. Tente novamente em instantes.',
} as const;

/**
 * API REST do deckbuilder.
 *
 * - `GET /api/health`        → estado do servidor e do catálogo.
 * - `GET /api/catalog/meta`  → `CatalogMeta` (versão, data, contagem); 503 se indisponível.
 * - `GET /api/catalog`       → `CatalogSnapshot` completo, com ETag e gzip; 503 se indisponível.
 * - `POST /api/feedback`     → formulário de contato (`feedback/handler.ts`).
 */
export function createApp(catalog: CatalogProvider, options: AppOptions = {}) {
  const feedback = options.feedback ?? { store: null, notifier: null, originSalt: '' };
  return (
    new Elysia({ prefix: '/api' })
      // `parse: none`: o handler lê o corpo (e limita o tamanho) por conta própria.
      .post(
        '/feedback',
        ({ request }) =>
          handleFeedback(request, feedback, clientIp(request, options.ipOf?.(request) ?? null)),
        { parse: 'none' },
      )
      .get('/health', () => ({ status: 'ok' as const, catalog: catalog.status() }))
      .get('/catalog/meta', ({ set }) => {
        const meta = catalog.getMeta();
        set.headers['cache-control'] = 'no-cache';
        if (!meta) {
          set.status = 503;
          return UNAVAILABLE;
        }
        return meta;
      })
      .get('/catalog', ({ request }) => {
        const encoded = catalog.getEncoded();
        if (!encoded) {
          return Response.json(UNAVAILABLE, { status: 503 });
        }

        const headers = new Headers({
          etag: encoded.etag,
          'cache-control': 'no-cache',
          vary: 'accept-encoding',
        });
        if (request.headers.get('if-none-match') === encoded.etag) {
          return new Response(null, { status: 304, headers });
        }

        headers.set('content-type', 'application/json; charset=utf-8');
        const acceptsGzip = /\bgzip\b/.test(request.headers.get('accept-encoding') ?? '');
        if (acceptsGzip) {
          headers.set('content-encoding', 'gzip');
          return new Response(encoded.gzip, { status: 200, headers });
        }
        return new Response(encoded.json, { status: 200, headers });
      })
  );
}

export type App = ReturnType<typeof createApp>;
