import type { CatalogMeta, CatalogSnapshot } from './types';

/**
 * Subconjunto de `AbortSignal` usado aqui. Mantém o núcleo independente das
 * bibliotecas de tipos do navegador/servidor.
 */
export interface AbortSignalLike {
  readonly aborted: boolean;
}

/** Cache local do snapshot (IndexedDB no navegador; memória em testes). */
export interface CatalogCache {
  get(): Promise<CatalogSnapshot | null>;
  put(snapshot: CatalogSnapshot): Promise<void>;
}

/** Fonte remota do snapshot (servidor do deckbuilder). */
export interface CatalogRemote {
  getMeta(signal?: AbortSignalLike): Promise<CatalogMeta>;
  getSnapshot(signal?: AbortSignalLike): Promise<CatalogSnapshot>;
}

export interface CatalogLoadResult {
  readonly snapshot: CatalogSnapshot;
  /** De onde veio o snapshot entregue. */
  readonly source: 'cache' | 'remote';
  /** `false` quando não foi possível confirmar com o servidor que o cache está atual. */
  readonly verified: boolean;
  /** Motivo da falha ao consultar o servidor, quando o cache foi usado como reserva. */
  readonly remoteError: unknown;
  /** Falha ao gravar no cache local (o snapshot entregue continua válido). */
  readonly cacheError: unknown;
}

export interface LoadCatalogOptions {
  readonly cache: CatalogCache;
  readonly remote: CatalogRemote;
  readonly signal?: AbortSignalLike;
  /** Chamado assim que um snapshot em cache é lido, antes de consultar o servidor. */
  readonly onCached?: (snapshot: CatalogSnapshot) => void;
}

/**
 * Política de carregamento do catálogo ("cache primeiro, depois verifica"):
 * 1. Lê o cache local e o entrega imediatamente (`onCached`).
 * 2. Consulta os metadados do servidor; se a versão for a mesma, usa o cache.
 * 3. Se mudou (ou não há cache), baixa o snapshot e atualiza o cache.
 * 4. Se o servidor falhar, usa o cache como reserva; sem cache, propaga o erro.
 */
export async function loadCatalog(options: LoadCatalogOptions): Promise<CatalogLoadResult> {
  const { cache, remote, signal, onCached } = options;

  let cached: CatalogSnapshot | null = null;
  try {
    cached = await cache.get();
  } catch {
    cached = null; // cache corrompido ou indisponível: segue para o servidor
  }
  if (cached) onCached?.(cached);

  const fromCache = (verified: boolean, remoteError: unknown): CatalogLoadResult => ({
    snapshot: cached as CatalogSnapshot,
    source: 'cache',
    verified,
    remoteError,
    cacheError: null,
  });

  try {
    const meta = await remote.getMeta(signal);
    if (cached && cached.version === meta.version) return fromCache(true, null);

    const snapshot = await remote.getSnapshot(signal);
    let cacheError: unknown = null;
    try {
      await cache.put(snapshot);
    } catch (error) {
      cacheError = error;
    }
    return { snapshot, source: 'remote', verified: true, remoteError: null, cacheError };
  } catch (error) {
    if (signal?.aborted || !cached) throw error;
    return fromCache(false, error);
  }
}
