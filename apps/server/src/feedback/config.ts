import { createResendNotifier, createSupabaseFeedbackStore } from './destinations';
import type { FeedbackDeps } from './handler';

type Env = Readonly<Record<string, string | undefined>>;

const DEFAULT_FROM = 'Archivist <onboarding@resend.dev>';

/**
 * Monta o formulário de contato a partir das variáveis de ambiente (todas só
 * do servidor; ver `apps/server/.env.example` e docs/DEPLOYMENT.md):
 *
 * - `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `FEEDBACK_ORIGIN_SALT`: obrigatórias
 *   para gravar. Sem alguma delas, `/api/feedback` responde 503 e o app avisa.
 * - `RESEND_API_KEY`, `FEEDBACK_EMAIL` (e `FEEDBACK_EMAIL_FROM`, opcional): cada
 *   relato também vai por e-mail ao mantenedor. Sem elas, só grava. O nome
 *   antigo `FEEDBACK_SECURITY_EMAIL` (de quando só os relatos de segurança iam
 *   por e-mail) continua aceito.
 */
export function loadFeedbackDeps(env: Env, logger?: FeedbackDeps['logger']): FeedbackDeps {
  const read = (key: string) => env[key]?.trim() || null;
  const url = read('SUPABASE_URL');
  const secretKey = read('SUPABASE_SECRET_KEY');
  const salt = read('FEEDBACK_ORIGIN_SALT');
  const resendKey = read('RESEND_API_KEY');
  const to = read('FEEDBACK_EMAIL') ?? read('FEEDBACK_SECURITY_EMAIL');

  if (salt !== null && salt.length < 16) {
    throw new Error('FEEDBACK_ORIGIN_SALT deve ter pelo menos 16 caracteres');
  }

  return {
    store: url && secretKey && salt ? createSupabaseFeedbackStore({ url, secretKey }) : null,
    notifier:
      resendKey && to
        ? createResendNotifier({
            apiKey: resendKey,
            to,
            from: read('FEEDBACK_EMAIL_FROM') ?? DEFAULT_FROM,
          })
        : null,
    originSalt: salt ?? '',
    ...(logger ? { logger } : {}),
  };
}
