import { Elysia } from 'elysia';
import type { CatalogService, EncodedSnapshot } from './catalog/service';
import type { PriceService } from './prices/service';
import { clientIp, handleFeedback, type FeedbackDeps } from './feedback/handler';
import { ClientErrorLimiter, handleClientError } from './client-errors/report';
import { handleUsage, type UsageDeps } from './usage/handler';

/** Partes do serviço de catálogo usadas pelas rotas (facilita dublês em testes). */
export type CatalogProvider = Pick<CatalogService, 'getMeta' | 'getEncoded' | 'status'>;

/** Partes do serviço de preços usadas pelas rotas. */
export type PriceProvider = Pick<PriceService, 'getMeta' | 'getEncoded' | 'status'>;

export interface AppOptions {
  /** Formulário de contato; ausente = `/api/feedback` responde 503. */
  readonly feedback?: FeedbackDeps;
  /** Contagens anônimas de uso (docs/ADMIN.md); ausente = `/api/usage` responde 503. */
  readonly usage?: UsageDeps;
  /** IP da conexão (o `Bun.serve` informa; `app.handle` sozinho não sabe). */
  readonly ipOf?: (request: Request) => string | null;
  /** Preços do TCGplayer; ausente = `/api/prices` responde 503. */
  readonly prices?: PriceProvider;
  /** Destino da linha de log dos erros do navegador (padrão: `console.error`). */
  readonly logClientError?: (line: string) => void;
}

const UNAVAILABLE = {
  error: 'catalog-unavailable',
  message: 'O catálogo ainda não foi sincronizado com a API oficial. Tente novamente em instantes.',
} as const;

const PRICES_UNAVAILABLE = {
  error: 'prices-unavailable',
  message: 'Os preços ainda não estão disponíveis.',
} as const;

/** Snapshot pré-serializado com ETag (304) e gzip quando aceito; 503 se ausente. */
function serveEncoded(
  request: Request,
  encoded: EncodedSnapshot | null,
  unavailable: unknown,
): Response {
  if (!encoded) return Response.json(unavailable, { status: 503 });
  const headers = new Headers({
    etag: encoded.etag,
    'cache-control': 'no-cache',
    vary: 'accept-encoding',
  });
  if (request.headers.get('if-none-match') === encoded.etag) {
    return new Response(null, { status: 304, headers });
  }
  headers.set('content-type', 'application/json; charset=utf-8');
  if (/\bgzip\b/.test(request.headers.get('accept-encoding') ?? '')) {
    headers.set('content-encoding', 'gzip');
    return new Response(encoded.gzip, { status: 200, headers });
  }
  return new Response(encoded.json, { status: 200, headers });
}

/**
 * API REST do deckbuilder.
 *
 * - `GET /api/health`        → estado do servidor e do catálogo.
 * - `GET /api/catalog/meta`  → `CatalogMeta` (versão, data, contagem); 503 se indisponível.
 * - `GET /api/catalog`       → `CatalogSnapshot` completo, com ETag e gzip; 503 se indisponível.
 * - `GET /api/prices/meta`   → `PriceMeta`; 503 se indisponível ou desativado.
 * - `GET /api/prices`        → `PriceSnapshot` completo, com ETag e gzip; 503 se indisponível.
 * - `POST /api/feedback`     → formulário de contato (`feedback/handler.ts`).
 * - `POST /api/usage`        → lote de eventos de uso, só contagens por dia (`usage/handler.ts`).
 * - `POST /api/client-error` → relatório técnico de erro do navegador, só no log
 *   (`client-errors/report.ts`).
 */
export function createApp(catalog: CatalogProvider, options: AppOptions = {}) {
  const feedback = options.feedback ?? { store: null, notifier: null, originSalt: '' };
  const usage = options.usage ?? { store: null, salt: '' };
  const clientErrors = new ClientErrorLimiter();
  return (
    new Elysia({ prefix: '/api' })
      // `parse: none`: o handler lê o corpo (e limita o tamanho) por conta própria.
      .post(
        '/feedback',
        ({ request }) =>
          handleFeedback(request, feedback, clientIp(request, options.ipOf?.(request) ?? null)),
        { parse: 'none' },
      )
      // `parse: none`: o handler lê e limita o corpo (2 KB).
      .post(
        '/usage',
        ({ request }) =>
          handleUsage(request, usage, clientIp(request, options.ipOf?.(request) ?? null)),
        { parse: 'none' },
      )
      // `parse: none`: o handler lê e limita o corpo (4 KB).
      .post(
        '/client-error',
        ({ request }) =>
          handleClientError(request, options.logClientError ?? ((line) => console.error(line)), {
            limiter: clientErrors,
            origin: clientIp(request, options.ipOf?.(request) ?? null),
          }),
        { parse: 'none' },
      )
      .get('/health', () => ({
        status: 'ok' as const,
        catalog: catalog.status(),
        prices: options.prices?.status() ?? null,
      }))
      .get('/catalog/meta', ({ set }) => {
        const meta = catalog.getMeta();
        set.headers['cache-control'] = 'no-cache';
        if (!meta) {
          set.status = 503;
          return UNAVAILABLE;
        }
        return meta;
      })
      .get('/catalog', ({ request }) => serveEncoded(request, catalog.getEncoded(), UNAVAILABLE))
      .get('/prices/meta', ({ set }) => {
        const meta = options.prices?.getMeta() ?? null;
        set.headers['cache-control'] = 'no-cache';
        if (!meta) {
          set.status = 503;
          return PRICES_UNAVAILABLE;
        }
        return meta;
      })
      .get('/prices', ({ request }) =>
        serveEncoded(request, options.prices?.getEncoded() ?? null, PRICES_UNAVAILABLE),
      )
  );
}

export type App = ReturnType<typeof createApp>;
