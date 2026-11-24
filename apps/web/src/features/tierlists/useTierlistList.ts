import { useCallback, useEffect, useState } from 'react';
import type { StoredTierlistRecord } from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { subscribeTierlistEvents } from '../../persistence/tierlist-events';
import { tierlistRepository } from '../../services';

export interface TierlistListState {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly records: readonly StoredTierlistRecord[];
  readonly message: string | null;
}

const updatedAt = (record: StoredTierlistRecord) =>
  record.kind === 'tierlist' ? record.tierlist.updatedAt : '';

/** Tierlists salvas, das mais recentes para as mais antigas; atualiza com outras abas. */
export function useTierlistList(): TierlistListState & { refresh: () => void } {
  const [state, setState] = useState<TierlistListState>({
    phase: 'loading',
    records: [],
    message: null,
  });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    tierlistRepository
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
          message: error instanceof Error ? error.message : messages().tierlists.loadError,
        }));
      });
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => subscribeTierlistEvents(refresh), [refresh]);

  return { ...state, refresh };
}
