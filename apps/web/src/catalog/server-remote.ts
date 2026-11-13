import {
  isCatalogMeta,
  isCatalogSnapshot,
  type CatalogMeta,
  type CatalogRemote,
  type CatalogSnapshot,
} from '@ga-deckbuilder/core';

export type CatalogRemoteErrorKind = 'network' | 'timeout' | 'unavailable' | 'http' | 'invalid';

export class CatalogRemoteError extends Error {
  override readonly name = 'CatalogRemoteError';
  constructor(
    readonly kind: CatalogRemoteErrorKind,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 30_000;

/** Busca o snapshot do catálogo no servidor do deckbuilder (`apps/server`). */
export class ServerCatalogRemote implements CatalogRemote {
  constructor(private readonly baseUrl: string) {}

  async getMeta(signal?: AbortSignal): Promise<CatalogMeta> {
    const data = await this.getJson('/api/catalog/meta', signal);
    if (!isCatalogMeta(data)) {
      throw new CatalogRemoteError('invalid', 'Metadados do catálogo em formato inesperado.');
    }
    return data;
  }

  async getSnapshot(signal?: AbortSignal): Promise<CatalogSnapshot> {
    const data = await this.getJson('/api/catalog', signal);
    if (!isCatalogSnapshot(data)) {
      throw new CatalogRemoteError('invalid', 'Catálogo recebido em formato inesperado.');
    }
    return data;
  }

  private async getJson(path: string, signal?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        signal: combined,
        headers: { Accept: 'application/json' },
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (timeout.aborted) {
        throw new CatalogRemoteError('timeout', 'O servidor demorou demais para responder.');
      }
      throw new CatalogRemoteError('network', 'Não foi possível conectar ao servidor.');
    }
    if (response.status === 503) {
      throw new CatalogRemoteError(
        'unavailable',
        'O servidor ainda está sincronizando o catálogo com a API oficial.',
      );
    }
    if (!response.ok) {
      const status = response.status;
      throw new CatalogRemoteError('http', `O servidor respondeu com erro HTTP ${status}.`);
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new CatalogRemoteError('invalid', 'Resposta do servidor não é JSON válido.');
    }
  }
}
