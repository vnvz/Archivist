import {
  USAGE_BODY_MAX_BYTES,
  parseUsageBatch,
  respectsPrivacySignals,
  type UsageEvent,
} from '../../../../packages/core/src/usage/usage';
import { clientIp, hashOrigin } from '../feedback/handler';

/**
 * `POST /api/usage`: recebe um lote de eventos de uso do navegador, valida com o esquema do
 * `core` e soma nas contagens do dia (docs/ADMIN.md). Só contagens: nenhum evento é guardado
 * por pessoa. Escrito sobre `Request`/`Response` para rodar igual no Elysia e na função da
 * Vercel.
 *
 * Respostas:
 * - 204 lote contado (ou ignorado: pedido de não rastrear, ou coleta desativada neste servidor:
 *   desligar a contagem é uma escolha, não uma falha, e não deve virar erro no console de quem
 *   visita);
 * - 400 corpo inválido ou sem nenhum evento conhecido;
 * - 405 método; 413 corpo grande; 415 tipo de conteúdo;
 * - 429 limite de envios (com `Retry-After`);
 * - 503 destino configurado, mas a gravação falhou (o navegador ignora a resposta).
 */

export type RecordOutcome = 'ok' | 'rate-limited';

export interface UsageBatch {
  readonly events: readonly UsageEvent[];
  /** HMAC do IP: só para o limite de envios, nunca vira dado de uso. */
  readonly origin: string;
  /** HMAC do IP + navegador + dia (muda todo dia): conta visitantes únicos do dia. */
  readonly visitor: string;
}

/** Destino das contagens. Lança erro se não conseguir gravar. */
export interface UsageStore {
  record(batch: UsageBatch): Promise<RecordOutcome>;
}

export interface UsageDeps {
  /** `null` = coleta desativada ou não configurada: responde 204 sem gravar nada. */
  readonly store: UsageStore | null;
  /** Segredo do HMAC (o mesmo do formulário de contato: `FEEDBACK_ORIGIN_SALT`). */
  readonly salt: string;
  readonly logger?: Pick<Console, 'error' | 'warn'>;
  /** Relógio (testes). */
  readonly now?: () => Date;
}

const RETRY_AFTER_SECONDS = 3600;

function reply(status: number, extra: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { 'cache-control': 'no-store', ...extra } });
}

async function readBody(request: Request): Promise<string | 'too-large'> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > USAGE_BODY_MAX_BYTES) return 'too-large';
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > USAGE_BODY_MAX_BYTES) return 'too-large';
  return new TextDecoder().decode(bytes);
}

export async function handleUsage(
  request: Request,
  deps: UsageDeps,
  ip: string = clientIp(request),
): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { allow: 'POST' });
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    return reply(415);
  }

  // Quem pediu para não ser medido (DNT/GPC) é respeitado também aqui, caso o navegador
  // tenha enviado mesmo assim: nada é gravado.
  const respected = respectsPrivacySignals({
    doNotTrack: request.headers.get('dnt'),
    globalPrivacyControl: request.headers.get('sec-gpc'),
  });
  if (!respected) return reply(204);

  const text = await readBody(request);
  if (text === 'too-large') return reply(413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400);
  }
  const events = parseUsageBatch(body);
  if (!events) return reply(400);

  if (!deps.store) return reply(204);
  const day = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  const agent = (request.headers.get('user-agent') ?? '').slice(0, 300);
  let outcome: RecordOutcome;
  try {
    const [origin, visitor] = await Promise.all([
      hashOrigin(`usage-origin|${ip}`, deps.salt),
      hashOrigin(`usage-visitor|${day}|${ip}|${agent}`, deps.salt),
    ]);
    outcome = await deps.store.record({ events, origin, visitor });
  } catch (error) {
    deps.logger?.error(`[usage] falha ao gravar: ${String(error)}`);
    return reply(503);
  }
  if (outcome === 'rate-limited') {
    return reply(429, { 'retry-after': String(RETRY_AFTER_SECONDS) });
  }
  return reply(204);
}
