import { useCallback, useEffect, useState } from 'react';
import type { StoredWantlistRecord } from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { subscribeWantlistEvents } from '../../persistence/wantlist-events';
import { wantlistRepository } from '../../services';

export interface WantlistListState {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly records: readonly StoredWantlistRecord[];
  readonly message: string | null;
}

const updatedAt = (record: StoredWantlistRecord) =>
  record.kind === 'wantlist' ? record.wantlist.updatedAt : '';

/** Wantlists salvas, das mais recentes para as mais antigas; atualiza com outras abas. */
export function useWantlistList(): WantlistListState & { refresh: () => void } {
  const [state, setState] = useState<WantlistListState>({
    phase: 'loading',
    records: [],
    message: null,
  });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    wantlistRepository
      .list()
      .then((records) => {
        if (!active) return;
        const sorted = [...records].sort((a, b) => updatedAt(b).localeCompare(updatedAt(a)));
        setState({ phase: 'ready', records: sorted, message: null });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState((prev) => ({
          ...prev,
          phase: 'error',
          message: error instanceof Error ? error.message : messages().wantlists.loadError,
        }));
      });
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => subscribeWantlistEvents(refresh), [refresh]);

  return { ...state, refresh };
}
