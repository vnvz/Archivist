import { useCallback, useEffect, useRef, useState } from 'react';
import { loadCatalog, type CatalogSnapshot } from '@ga-deckbuilder/core';
import { catalogCache, catalogRemote } from '../services';
import { CatalogRemoteError } from './server-remote';

export interface CatalogState {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly snapshot: CatalogSnapshot | null;
  readonly source: 'cache' | 'remote' | null;
  /** `false` quando o snapshot exibido não pôde ser confirmado com o servidor. */
  readonly verified: boolean;
  /** Mensagem de problema (erro, aviso de modo offline ou espera pela sincronização). */
  readonly message: string | null;
}

/** Espera entre novas tentativas enquanto o servidor faz a primeira sincronização. */
export const SYNC_RETRY_DELAY_MS = 5_000;
/** Limite de novas tentativas automáticas (~2 min, mais que a sincronização típica de ~50 s). */
export const SYNC_MAX_RETRIES = 24;

const INITIAL: CatalogState = {
  phase: 'loading',
  snapshot: null,
  source: null,
  verified: false,
  message: null,
};

function describe(error: unknown): string {
  if (error instanceof CatalogRemoteError) return error.message;
  return 'Erro inesperado ao carregar o catálogo.';
}

const isServerSyncing = (error: unknown) =>
  error instanceof CatalogRemoteError && error.kind === 'unavailable';

/**
 * Carrega o catálogo (cache local primeiro, depois verifica o servidor).
 * Se não houver cache e o servidor ainda estiver na primeira sincronização
 * (HTTP 503), tenta de novo automaticamente a cada `SYNC_RETRY_DELAY_MS`.
 */
export function useCatalog(): CatalogState & { reload: () => void } {
  const [state, setState] = useState<CatalogState>(INITIAL);
  const [attempt, setAttempt] = useState(0);
  const autoRetries = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    setState((prev) => ({ ...prev, phase: 'loading' }));

    loadCatalog({
      cache: catalogCache,
      remote: catalogRemote,
      signal: controller.signal,
      onCached: (snapshot) => {
        if (!controller.signal.aborted) {
          setState((prev) => ({ ...prev, snapshot, source: 'cache' }));
        }
      },
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        autoRetries.current = 0;
        if (result.cacheError) {
          console.warn('Não foi possível salvar o catálogo no cache local.', result.cacheError);
        }
        setState({
          phase: 'ready',
          snapshot: result.snapshot,
          source: result.source,
          verified: result.verified,
          message: result.verified ? null : describe(result.remoteError),
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isServerSyncing(error) && autoRetries.current < SYNC_MAX_RETRIES) {
          autoRetries.current += 1;
          setState({
            ...INITIAL,
            message:
              'O servidor está baixando o catálogo da API oficial (primeira execução). ' +
              `Nova tentativa automática em instantes (${autoRetries.current}/${SYNC_MAX_RETRIES}).`,
          });
          retryTimer = setTimeout(() => setAttempt((n) => n + 1), SYNC_RETRY_DELAY_MS);
          return;
        }
        setState({ ...INITIAL, phase: 'error', message: describe(error) });
      });

    return () => {
      controller.abort();
      clearTimeout(retryTimer);
    };
  }, [attempt]);

  const reload = useCallback(() => {
    autoRetries.current = 0;
    setAttempt((n) => n + 1);
  }, []);

  return { ...state, reload };
}
