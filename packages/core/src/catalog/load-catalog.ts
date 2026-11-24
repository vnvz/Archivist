import type { CatalogMeta, CatalogSnapshot } from './types';

/**
 * Subconjunto de `AbortSignal` usado aqui. Mantém o núcleo independente das
 * bibliotecas de tipos do navegador/servidor.
 */
export interface AbortSignalLike {
  readonly aborted: boolean;
}

/** Cache local de um snapshot versionado (IndexedDB no navegador; memória em testes). */
export interface VersionedCache<S> {
  get(): Promise<S | null>;
  put(snapshot: S): Promise<void>;
}

/** Fonte remota de um snapshot versionado: metadados leves e o snapshot completo. */
export interface VersionedRemote<S, M> {
  getMeta(signal?: AbortSignalLike): Promise<M>;
  getSnapshot(signal?: AbortSignalLike): Promise<S>;
}

/** Cache local do snapshot do catálogo. */
export type CatalogCache = VersionedCache<CatalogSnapshot>;

/** Fonte remota do snapshot (servidor do deckbuilder). */
export type CatalogRemote = VersionedRemote<CatalogSnapshot, CatalogMeta>;

export interface VersionedLoadResult<S> {
  readonly snapshot: S;
  /** De onde veio o snapshot entregue. */
  readonly source: 'cache' | 'remote';
  /** `false` quando não foi possível confirmar com o servidor que o cache está atual. */
  readonly verified: boolean;
  /** Motivo da falha ao consultar o servidor, quando o cache foi usado como reserva. */
  readonly remoteError: unknown;
  /** Falha ao gravar no cache local (o snapshot entregue continua válido). */
  readonly cacheError: unknown;
}

export type CatalogLoadResult = VersionedLoadResult<CatalogSnapshot>;

export interface LoadVersionedOptions<S, M> {
  readonly cache: VersionedCache<S>;
  readonly remote: VersionedRemote<S, M>;
  readonly signal?: AbortSignalLike;
  /** Chamado assim que um snapshot em cache é lido, antes de consultar o servidor. */
  readonly onCached?: (snapshot: S) => void;
}

export type LoadCatalogOptions = LoadVersionedOptions<CatalogSnapshot, CatalogMeta>;

/** Política de carregamento do catálogo; ver `loadVersioned`. */
export function loadCatalog(options: LoadCatalogOptions): Promise<CatalogLoadResult> {
  return loadVersioned(options);
}

/**
 * Política "cache primeiro, depois verifica" (catálogo e preços):
 * 1. Lê o cache local e o entrega imediatamente (`onCached`).
 * 2. Consulta os metadados do servidor; se a versão for a mesma, usa o cache.
 * 3. Se mudou (ou não há cache), baixa o snapshot e atualiza o cache.
 * 4. Se o servidor falhar, usa o cache como reserva; sem cache, propaga o erro.
 */
export async function loadVersioned<
  S extends { readonly version: string },
  M extends { readonly version: string },
>(options: LoadVersionedOptions<S, M>): Promise<VersionedLoadResult<S>> {
  const { cache, remote, signal, onCached } = options;

  let cached: S | null = null;
  try {
    cached = await cache.get();
  } catch {
    cached = null; // cache corrompido ou indisponível: segue para o servidor
  }
  if (cached) onCached?.(cached);

  const fromCache = (verified: boolean, remoteError: unknown): VersionedLoadResult<S> => ({
    snapshot: cached as S,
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
