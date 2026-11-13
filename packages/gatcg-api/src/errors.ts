/**
 * Erros tipados da camada de API. A UI deve decidir o que exibir a partir de
 * `kind`, nunca pela mensagem.
 */
export type ApiErrorKind =
  /** Falha de rede (offline, DNS, CORS, conexão recusada). */
  | 'network'
  /** A requisição excedeu o tempo limite configurado. */
  | 'timeout'
  /** A requisição foi cancelada pelo chamador (AbortSignal). */
  | 'aborted'
  /** Recurso inexistente (HTTP 404). */
  | 'not-found'
  /** Excesso de requisições (HTTP 429). */
  | 'rate-limited'
  /** Outro status HTTP de erro. */
  | 'http'
  /** Resposta recebida, mas com corpo inválido ou em formato inesperado. */
  | 'invalid-response';

export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly kind: ApiErrorKind;
  readonly url: string;
  readonly status: number | null;

  constructor(kind: ApiErrorKind, message: string, url: string, status: number | null = null) {
    super(message);
    this.kind = kind;
    this.url = url;
    this.status = status;
  }

  /** Erros transitórios que justificam nova tentativa. */
  get isRetryable(): boolean {
    return (
      this.kind === 'network' ||
      this.kind === 'timeout' ||
      this.kind === 'rate-limited' ||
      (this.kind === 'http' && this.status !== null && this.status >= 500)
    );
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
