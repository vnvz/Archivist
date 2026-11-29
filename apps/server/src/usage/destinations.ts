import type { RecordOutcome, UsageBatch, UsageStore } from './handler';

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 5000;

/**
 * Grava no Supabase chamando `record_usage` (migração `20261128000000_usage_and_admin.sql`)
 * com a chave secreta, que nunca sai do servidor. Aceita as chaves novas (`sb_secret_…`, só
 * no cabeçalho `apikey`) e a antiga `service_role` (JWT, também em `Authorization`), como o
 * formulário de contato.
 */
export function createSupabaseUsageStore(options: {
  readonly url: string;
  readonly secretKey: string;
  readonly fetch?: Fetch;
}): UsageStore {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const base = options.url.replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const headers: Record<string, string> = {
    apikey: options.secretKey,
    'content-type': 'application/json',
  };
  if (!options.secretKey.startsWith('sb_'))
    headers['authorization'] = `Bearer ${options.secretKey}`;

  return {
    async record(batch: UsageBatch): Promise<RecordOutcome> {
      const response = await doFetch(`${base}/rest/v1/rpc/record_usage`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_origin: batch.origin,
          p_visitor: batch.visitor,
          p_events: batch.events,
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
        `Resposta inesperada de record_usage: ${JSON.stringify(result).slice(0, 100)}`,
      );
    },
  };
}
