import {
  isPriceMeta,
  isPriceSnapshot,
  type PriceMeta,
  type PriceSnapshot,
  type VersionedRemote,
} from '@ga-deckbuilder/core';

/**
 * Busca os preços no servidor do deckbuilder (`/api/prices`), como o catálogo.
 * 404 (build estático sem preços) e 503 (servidor sem preços ainda) contam
 * como "indisponível". As mensagens ficam na interface (estado "indisponível").
 */
export type PriceRemoteErrorKind = 'network' | 'timeout' | 'unavailable' | 'http' | 'invalid';

export class PriceRemoteError extends Error {
  override readonly name = 'PriceRemoteError';
  constructor(readonly kind: PriceRemoteErrorKind) {
    super(`prices: ${kind}`);
  }
}

const TIMEOUT_MS = 30_000;

export class ServerPriceRemote implements VersionedRemote<PriceSnapshot, PriceMeta> {
  constructor(private readonly baseUrl: string) {}

  async getMeta(signal?: AbortSignal): Promise<PriceMeta> {
    const data = await this.getJson('/api/prices/meta', signal);
    if (!isPriceMeta(data)) throw new PriceRemoteError('invalid');
    return data;
  }

  async getSnapshot(signal?: AbortSignal): Promise<PriceSnapshot> {
    const data = await this.getJson('/api/prices', signal);
    if (!isPriceSnapshot(data)) throw new PriceRemoteError('invalid');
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
      throw new PriceRemoteError(timeout.aborted ? 'timeout' : 'network');
    }
    if (response.status === 404 || response.status === 503) {
      throw new PriceRemoteError('unavailable');
    }
    if (!response.ok) throw new PriceRemoteError('http');
    try {
      return (await response.json()) as unknown;
    } catch {
      // Hospedagem estática sem os arquivos pode devolver o index.html.
      throw new PriceRemoteError('invalid');
    }
  }
}
