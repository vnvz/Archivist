/**
 * Configuração da integração com a API oficial de Grand Archive.
 * Docs: https://api-docs.gatcg.com/
 *
 * A API é pública, sem autenticação, e responde com CORS `*`
 * (verificado em 2026-11-13), portanto é consumida diretamente pelo navegador.
 */
export const API_CONFIG = {
  baseUrl: 'https://api.gatcg.com',
  /** Tempo máximo por requisição. Observado: ~3 s por página de 50 cartas. */
  timeoutMs: 15_000,
  /** Novas tentativas para falhas transitórias (rede, timeout, 429, 5xx). */
  retries: 2,
  /** Atraso base do backoff exponencial entre tentativas. */
  retryBaseDelayMs: 500,
  /** Limite documentado de `page_size` em `/cards/search`. */
  maxPageSize: 50,
} as const;
