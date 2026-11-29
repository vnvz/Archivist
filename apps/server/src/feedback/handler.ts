import {
  FEEDBACK_BODY_MAX_BYTES,
  validateFeedback,
  type FeedbackFieldError,
  type FeedbackReport,
} from '../../../../packages/core/src/feedback/feedback';

/**
 * `POST /api/feedback`: recebe um relato do formulário de contato, valida com
 * o esquema do `core`, aplica o limite de envios e grava no destino
 * (docs/ARCHITECTURE.md §5.11). Escrito sobre `Request`/`Response` para rodar
 * igual no Elysia (desenvolvimento, opções A/B) e na função da Vercel.
 *
 * Respostas (JSON):
 * - 201 `{ ok: true }`          relato gravado (ou descartado em silêncio, se for robô);
 * - 400 `{ error: 'invalid', fields }` / `{ error: 'bad-request' }`;
 * - 413 `{ error: 'too-large' }`;
 * - 415 `{ error: 'unsupported-media-type' }`;
 * - 429 `{ error: 'rate-limited' }` com `Retry-After`;
 * - 503 `{ error: 'unavailable' }` destino não configurado ou fora do ar.
 */

export type SubmitOutcome = 'ok' | 'rate-limited';

/** Destino dos relatos. Lança erro se não conseguir gravar. */
export interface FeedbackStore {
  submit(report: FeedbackReport, origin: string): Promise<SubmitOutcome>;
}

/** Aviso por e-mail ao mantenedor (todos os relatos). Lança erro se não conseguir enviar. */
export interface FeedbackNotifier {
  notify(report: FeedbackReport): Promise<void>;
}

export interface FeedbackDeps {
  /** `null` = destino não configurado: responde 503 sem tentar gravar. */
  readonly store: FeedbackStore | null;
  readonly notifier: FeedbackNotifier | null;
  /** Segredo do HMAC que identifica a origem sem guardar o IP. */
  readonly originSalt: string;
  readonly logger?: Pick<Console, 'error' | 'warn'>;
}

const RETRY_AFTER_SECONDS = 3600;

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', ...extra } });
}

/** Rodando numa função da Vercel (variável `VERCEL` definida pela plataforma). */
export function behindVercel(): boolean {
  return typeof process !== 'undefined' && process.env['VERCEL'] === '1';
}

/**
 * IP do cliente: o informado pelo servidor (Elysia/Bun) ou, atrás da Vercel, o cabeçalho
 * que ela define e sobrescreve (`x-real-ip`; `x-forwarded-for` como reserva). Fora da
 * Vercel esses cabeçalhos vêm do próprio cliente e são forjáveis (spec 10, F11): sem o IP
 * da conexão, a origem fica `unknown` (todas no mesmo limite), nunca a que o cliente diz.
 */
export function clientIp(
  request: Request,
  direct: string | null = null,
  trustProxyHeaders: boolean = behindVercel(),
): string {
  if (direct) return direct;
  if (!trustProxyHeaders) return 'unknown';
  const real = request.headers.get('x-real-ip')?.trim();
  if (real) return real;
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

/** HMAC-SHA-256 (hex) do IP: identifica a origem para o limite sem guardar o IP. */
export async function hashOrigin(ip: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(salt),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readBody(request: Request): Promise<string | 'too-large'> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > FEEDBACK_BODY_MAX_BYTES) return 'too-large';
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > FEEDBACK_BODY_MAX_BYTES) return 'too-large';
  return new TextDecoder().decode(bytes);
}

export async function handleFeedback(
  request: Request,
  deps: FeedbackDeps,
  ip: string = clientIp(request),
): Promise<Response> {
  if (request.method !== 'POST')
    return json(405, { error: 'method-not-allowed' }, { allow: 'POST' });
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    return json(415, { error: 'unsupported-media-type' });
  }

  const text = await readBody(request);
  if (text === 'too-large') return json(413, { error: 'too-large' });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'bad-request' });
  }

  const result = validateFeedback(body);
  // Robô: responde como sucesso (não ensina a contornar) e não grava nada.
  if (result.status === 'spam') return json(201, { ok: true });
  if (result.status === 'invalid') {
    return json(400, {
      error: 'invalid',
      fields: result.errors satisfies readonly FeedbackFieldError[],
    });
  }

  if (!deps.store) return json(503, { error: 'unavailable' });
  let outcome: SubmitOutcome;
  try {
    outcome = await deps.store.submit(result.report, await hashOrigin(ip, deps.originSalt));
  } catch (error) {
    deps.logger?.error(`[feedback] falha ao gravar: ${String(error)}`);
    return json(503, { error: 'unavailable' });
  }
  if (outcome === 'rate-limited') {
    return json(429, { error: 'rate-limited' }, { 'retry-after': String(RETRY_AFTER_SECONDS) });
  }

  // O relato já está gravado: uma falha no e-mail não deve fazer a pessoa reenviar.
  if (deps.notifier) {
    try {
      await deps.notifier.notify(result.report);
    } catch (error) {
      deps.logger?.warn(`[feedback] relato gravado, e-mail falhou: ${String(error)}`);
    }
  }
  return json(201, { ok: true });
}
