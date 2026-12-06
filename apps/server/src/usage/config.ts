import { createSupabaseUsageStore } from './destinations';
import type { UsageDeps } from './handler';

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Monta a coleta de uso a partir das variáveis de ambiente (todas só do servidor; ver
 * `apps/server/.env.example`): `SUPABASE_URL`, `SUPABASE_SECRET_KEY` e `FEEDBACK_ORIGIN_SALT`
 * (as mesmas do formulário de contato). Sem alguma delas, ou com `USAGE_ENABLED=false`,
 * `/api/usage` responde 204 e nada é gravado.
 */
export function loadUsageDeps(env: Env, logger?: UsageDeps['logger']): UsageDeps {
  const read = (key: string) => env[key]?.trim() || null;
  const url = read('SUPABASE_URL');
  const secretKey = read('SUPABASE_SECRET_KEY');
  const salt = read('FEEDBACK_ORIGIN_SALT');
  const enabled = !['false', '0'].includes((read('USAGE_ENABLED') ?? 'true').toLowerCase());

  if (salt !== null && salt.length < 16) {
    throw new Error('FEEDBACK_ORIGIN_SALT deve ter pelo menos 16 caracteres');
  }

  return {
    store:
      enabled && url && secretKey && salt ? createSupabaseUsageStore({ url, secretKey }) : null,
    salt: salt ?? '',
    ...(logger ? { logger } : {}),
  };
}
