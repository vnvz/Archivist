import type { FeedbackFieldError, FeedbackKind, FeedbackContext } from '@ga-deckbuilder/core';

/** Corpo enviado para `POST /api/feedback` (validado de novo no servidor). */
export interface FeedbackPayload {
  readonly kind: FeedbackKind;
  readonly message: string;
  readonly email: string | null;
  readonly context: FeedbackContext | null;
  readonly deckCode: string | null;
  /** Campo-armadilha: vazio para pessoas. */
  readonly website: string;
}

export type FeedbackSendResult =
  | { readonly status: 'sent' }
  | { readonly status: 'invalid'; readonly errors: readonly FeedbackFieldError[] }
  | { readonly status: 'rate-limited' }
  /** Servidor sem destino configurado, fora do ar ou resposta inesperada. */
  | { readonly status: 'unavailable' }
  /** Sem conexão (offline, DNS, CORS…). */
  | { readonly status: 'network' };

const TIMEOUT_MS = 15_000;

/** Envia o relato. Nunca lança: toda falha vira um resultado que a tela explica. */
export async function sendFeedback(
  payload: FeedbackPayload,
  baseUrl: string,
  doFetch: typeof fetch = fetch,
): Promise<FeedbackSendResult> {
  let response: Response;
  try {
    response = await doFetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { status: 'network' };
  }
  if (response.status === 201 || response.ok) return { status: 'sent' };
  if (response.status === 429) return { status: 'rate-limited' };
  if (response.status === 400) {
    try {
      const body = (await response.json()) as { fields?: FeedbackFieldError[] };
      if (Array.isArray(body.fields)) return { status: 'invalid', errors: body.fields };
    } catch {
      // corpo inesperado: trata como indisponível
    }
  }
  return { status: 'unavailable' };
}
