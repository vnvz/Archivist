/**
 * Relatórios de erro do navegador (`POST /api/client-error`). Só dados técnicos, sem nada
 * pessoal: tipo, mensagem do erro (cortada), arquivo e linha do código do site, rota sem
 * identificadores (`#/decks/:id`), versão do app, idioma e navegador. Nada é guardado: o
 * relatório vira uma linha no log do servidor (na Vercel, os logs da função), para o
 * mantenedor ver problemas que ninguém relata. Ver a política de privacidade.
 */

export const CLIENT_ERROR_MAX_BYTES = 4096;

export interface ClientErrorReport {
  readonly kind: 'error' | 'unhandledrejection';
  readonly message: string;
  /** `assets/index-abc.js:12:345` (só o caminho do arquivo do site, sem domínio nem consulta). */
  readonly source: string | null;
  readonly route: string;
  readonly version: string;
  readonly locale: string;
  readonly userAgent: string;
}

const LIMITS = { message: 300, source: 160, route: 60, version: 40, locale: 10, userAgent: 200 };

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  // Sem quebras de linha nem caracteres de controle: cada relatório é uma linha só no log.
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return clean === '' ? null : clean.slice(0, max);
}

/** Só o caminho do arquivo do site e a posição; descarta domínio, consulta e fragmento. */
function sourceOf(value: unknown): string | null {
  const raw = text(value, 500);
  if (!raw) return null;
  const match =
    /(?:^|\/)((?:assets\/)?[\w.-]+\.(?:js|mjs|tsx?|jsx))(?:\?[^:\s]*)?(:\d+(?::\d+)?)?$/.exec(raw);
  return match ? `${match[1]}${match[2] ?? ''}`.slice(0, LIMITS.source) : null;
}

/** Rota só com o padrão (o navegador já manda assim); qualquer outra coisa vira `?`. */
function routeOf(value: unknown): string {
  const raw = text(value, LIMITS.route);
  return raw && /^#\/[a-z0-9/:_-]*$/i.test(raw) ? raw : '?';
}

/** Valida e reduz o corpo enviado pelo navegador; `null` se não for um relatório. */
export function parseClientError(body: unknown): ClientErrorReport | null {
  if (typeof body !== 'object' || body === null) return null;
  const input = body as Record<string, unknown>;
  const kind =
    input.kind === 'unhandledrejection'
      ? 'unhandledrejection'
      : input.kind === 'error'
        ? 'error'
        : null;
  const message = text(input.message, LIMITS.message);
  if (!kind || !message) return null;
  return {
    kind,
    message,
    source: sourceOf(input.source),
    route: routeOf(input.route),
    version: text(input.version, LIMITS.version) ?? '?',
    locale: text(input.locale, LIMITS.locale) ?? '?',
    userAgent: text(input.userAgent, LIMITS.userAgent) ?? '?',
  };
}

/** Linha de log (JSON numa linha, fácil de filtrar por `client-error` no painel). */
export function formatClientErrorLog(report: ClientErrorReport): string {
  return JSON.stringify({ type: 'client-error', ...report });
}

/**
 * Trata o `POST`: corpo de até 4 KB em JSON. Sempre responde 204 (o navegador não faz nada
 * com a resposta) ou 400/413; não lê cookies nem guarda nada além da linha de log.
 */
export async function handleClientError(
  request: Request,
  log: (line: string) => void,
): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > CLIENT_ERROR_MAX_BYTES) return new Response(null, { status: 413 });
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (raw.length > CLIENT_ERROR_MAX_BYTES) return new Response(null, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }
  const report = parseClientError(body);
  if (!report) return new Response(null, { status: 400 });
  log(formatClientErrorLog(report));
  return new Response(null, { status: 204 });
}
