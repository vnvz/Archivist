/**
 * Relato de bug, sugestão ou problema de segurança enviado pelo formulário de
 * contato (docs/ARCHITECTURE.md §5.11). Validação pura, usada igual pelo
 * formulário (retorno imediato) e pelo servidor (a que vale).
 *
 * Nada aqui é localizado: os erros são códigos por campo e a interface
 * escolhe a frase no idioma da pessoa.
 */

export const FEEDBACK_KINDS = ['bug', 'suggestion', 'other', 'security'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_MESSAGE_MIN_LENGTH = 10;
export const FEEDBACK_MESSAGE_MAX_LENGTH = 3000;
export const FEEDBACK_EMAIL_MAX_LENGTH = 254;
/** Código de deck (GADB1) anexado opcionalmente; um deck grande tem ~2 KB. */
export const FEEDBACK_DECK_CODE_MAX_LENGTH = 8000;
/** Limite do corpo da requisição no servidor (bytes). */
export const FEEDBACK_BODY_MAX_BYTES = 32 * 1024;

/** Contexto técnico mostrado à pessoa antes do envio; cada campo é opcional. */
export const FEEDBACK_CONTEXT_LIMITS = {
  appVersion: 40,
  route: 100,
  locale: 10,
  userAgent: 400,
  viewport: 20,
} as const;
export type FeedbackContextField = keyof typeof FEEDBACK_CONTEXT_LIMITS;
export type FeedbackContext = Partial<Record<FeedbackContextField, string>>;

/** Nome do campo-armadilha (invisível para pessoas; robôs costumam preenchê-lo). */
export const FEEDBACK_HONEYPOT_FIELD = 'website';

export interface FeedbackReport {
  readonly kind: FeedbackKind;
  readonly message: string;
  readonly email: string | null;
  readonly context: FeedbackContext | null;
  readonly deckCode: string | null;
}

export type FeedbackField = 'kind' | 'message' | 'email' | 'context' | 'deckCode' | 'body';
export type FeedbackErrorCode = 'required' | 'too-short' | 'too-long' | 'invalid';

export interface FeedbackFieldError {
  readonly field: FeedbackField;
  readonly code: FeedbackErrorCode;
}

export type FeedbackValidation =
  | { readonly status: 'valid'; readonly report: FeedbackReport }
  | { readonly status: 'invalid'; readonly errors: readonly FeedbackFieldError[] }
  /** Campo-armadilha preenchido: o servidor finge aceitar e descarta. */
  | { readonly status: 'spam' };

// Controles C0/C1 exceto tabulação e quebra de linha; invisíveis de direção e largura zero.
const CONTROL =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** Texto livre: NFC, quebras de linha `\n`, sem caracteres de controle, sem espaço nas pontas. */
export function sanitizeFeedbackText(value: string): string {
  return value.normalize('NFC').replace(/\r\n?/g, '\n').replace(CONTROL, '').trim();
}

/** Linha única: como `sanitizeFeedbackText`, com quebras e espaços repetidos viram um espaço. */
function sanitizeLine(value: string): string {
  return sanitizeFeedbackText(value).replace(/\s+/g, ' ');
}

/** Formato comum de e-mail (local@domínio.tld), sem espaços. Não confirma que ele existe. */
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export function isFeedbackKind(value: unknown): value is FeedbackKind {
  return typeof value === 'string' && (FEEDBACK_KINDS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Texto opcional: ausente, `null` ou só espaços = sem valor. */
function optionalText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined; // tipo errado
  const clean = sanitizeLine(value);
  return clean === '' ? null : clean;
}

/**
 * Valida e normaliza o que veio do formulário (ou do corpo JSON da
 * requisição). Campos desconhecidos são ignorados; nada além do esquema chega
 * ao relato.
 */
export function validateFeedback(input: unknown): FeedbackValidation {
  if (!isRecord(input)) return { status: 'invalid', errors: [{ field: 'body', code: 'invalid' }] };

  const trap = input[FEEDBACK_HONEYPOT_FIELD];
  if (typeof trap === 'string' ? trap.trim() !== '' : trap !== undefined && trap !== null) {
    return { status: 'spam' };
  }

  const errors: FeedbackFieldError[] = [];

  const kind = input['kind'];
  if (!isFeedbackKind(kind)) errors.push({ field: 'kind', code: 'invalid' });

  const rawMessage = input['message'];
  const message = typeof rawMessage === 'string' ? sanitizeFeedbackText(rawMessage) : '';
  if (rawMessage !== undefined && typeof rawMessage !== 'string') {
    errors.push({ field: 'message', code: 'invalid' });
  } else if (message === '') {
    errors.push({ field: 'message', code: 'required' });
  } else if ([...message].length < FEEDBACK_MESSAGE_MIN_LENGTH) {
    errors.push({ field: 'message', code: 'too-short' });
  } else if ([...message].length > FEEDBACK_MESSAGE_MAX_LENGTH) {
    errors.push({ field: 'message', code: 'too-long' });
  }

  const email = optionalText(input['email']);
  if (email === undefined) errors.push({ field: 'email', code: 'invalid' });
  else if (email !== null && email.length > FEEDBACK_EMAIL_MAX_LENGTH) {
    errors.push({ field: 'email', code: 'too-long' });
  } else if (email !== null && !EMAIL.test(email)) {
    errors.push({ field: 'email', code: 'invalid' });
  }

  const context = validateContext(input['context']);
  if (context === undefined) errors.push({ field: 'context', code: 'invalid' });

  const rawDeck = input['deckCode'];
  let deckCode: string | null = null;
  if (rawDeck !== undefined && rawDeck !== null) {
    if (typeof rawDeck !== 'string') errors.push({ field: 'deckCode', code: 'invalid' });
    else {
      deckCode = sanitizeLine(rawDeck) || null;
      if (deckCode && deckCode.length > FEEDBACK_DECK_CODE_MAX_LENGTH) {
        errors.push({ field: 'deckCode', code: 'too-long' });
      }
    }
  }

  if (errors.length > 0) return { status: 'invalid', errors };
  return {
    status: 'valid',
    report: {
      kind: kind as FeedbackKind,
      message,
      email: email ?? null,
      context: context ?? null,
      deckCode,
    },
  };
}

/** `null` = sem contexto (a pessoa desmarcou); `undefined` = formato inválido. */
function validateContext(value: unknown): FeedbackContext | null | undefined {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) return undefined;
  const context: FeedbackContext = {};
  for (const key of Object.keys(FEEDBACK_CONTEXT_LIMITS) as FeedbackContextField[]) {
    const raw = value[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'string') return undefined;
    // Contexto é informativo: texto longo demais é cortado em vez de recusar o relato.
    const clean = sanitizeLine(raw).slice(0, FEEDBACK_CONTEXT_LIMITS[key]);
    if (clean) context[key] = clean;
  }
  return Object.keys(context).length > 0 ? context : null;
}
