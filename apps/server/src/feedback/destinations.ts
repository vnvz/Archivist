import type { FeedbackReport } from '../../../../packages/core/src/feedback/feedback';
import type { FeedbackNotifier, FeedbackStore, SubmitOutcome } from './handler';

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 8000;

/**
 * Grava no Supabase chamando `submit_feedback` (migration
 * `20261119000000_feedback.sql`) com a chave secreta, que nunca sai do servidor.
 * Aceita as chaves novas (`sb_secret_…`, só no cabeçalho `apikey`) e a antiga
 * `service_role` (JWT, também em `Authorization`).
 */
export function createSupabaseFeedbackStore(options: {
  readonly url: string;
  readonly secretKey: string;
  readonly fetch?: Fetch;
}): FeedbackStore {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const base = options.url.replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const headers: Record<string, string> = {
    apikey: options.secretKey,
    'content-type': 'application/json',
  };
  if (!options.secretKey.startsWith('sb_'))
    headers['authorization'] = `Bearer ${options.secretKey}`;

  return {
    async submit(report: FeedbackReport, origin: string): Promise<SubmitOutcome> {
      const response = await doFetch(`${base}/rest/v1/rpc/submit_feedback`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_kind: report.kind,
          p_message: report.message,
          p_email: report.email,
          p_context: report.context,
          p_deck_code: report.deckCode,
          p_origin: origin,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(
          `Supabase respondeu ${response.status}: ${(await response.text()).slice(0, 200)}`,
        );
      }
      const result: unknown = await response.json();
      if (result === 'ok') return 'ok';
      if (result === 'rate_limited') return 'rate-limited';
      throw new Error(
        `Resposta inesperada de submit_feedback: ${JSON.stringify(result).slice(0, 100)}`,
      );
    },
  };
}

/** Tipo no assunto do e-mail (o mantenedor lê em português). */
const KIND_LABEL: Record<FeedbackReport['kind'], string> = {
  bug: 'Erro',
  suggestion: 'Sugestão',
  other: 'Outro',
  security: 'Segurança',
};

/** Texto do e-mail de um relato (texto puro: nada do relato é interpretado como HTML). */
export function feedbackEmailText(report: FeedbackReport): string {
  const lines = [
    `Tipo: ${report.kind}`,
    `Contato: ${report.email ?? '(não informado)'}`,
    '',
    report.message,
    '',
  ];
  if (report.context) {
    lines.push('Contexto técnico:');
    for (const [key, value] of Object.entries(report.context)) lines.push(`  ${key}: ${value}`);
    lines.push('');
  }
  if (report.deckCode) lines.push('Deck anexado:', report.deckCode, '');
  lines.push('Também gravado no Supabase (Table Editor → feedback).');
  return lines.join('\n');
}

/**
 * Aviso por e-mail via Resend (https://resend.com/docs/api-reference/emails/send-email).
 * Sem domínio próprio verificado, o Resend só entrega para o e-mail da conta
 * dele e o remetente precisa ser `onboarding@resend.dev` (docs/DEPLOYMENT.md).
 */
export function createResendNotifier(options: {
  readonly apiKey: string;
  readonly to: string;
  readonly from: string;
  readonly fetch?: Fetch;
}): FeedbackNotifier {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  return {
    async notify(report: FeedbackReport): Promise<void> {
      const firstLine = report.message.split('\n')[0] ?? '';
      const response = await doFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: options.from,
          to: [options.to],
          subject: `[Archivist] ${KIND_LABEL[report.kind]}: ${firstLine.slice(0, 60)}`,
          text: feedbackEmailText(report),
          ...(report.email ? { reply_to: report.email } : {}),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(
          `Resend respondeu ${response.status}: ${(await response.text()).slice(0, 200)}`,
        );
      }
    },
  };
}
