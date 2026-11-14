import { useCallback, useEffect, useState } from 'react';
import type { StoredDeckRecord } from '@ga-deckbuilder/core';
import { subscribeDeckEvents } from '../../persistence/deck-events';
import { messages } from '../../i18n/store';
import { deckRepository } from '../../services';

export interface DeckListState {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly records: readonly StoredDeckRecord[];
  readonly message: string | null;
}

const updatedAt = (record: StoredDeckRecord) =>
  record.kind === 'deck' ? record.deck.updatedAt : '';
const isFavorite = (record: StoredDeckRecord) => record.kind === 'deck' && record.deck.favorite;

/**
 * Lista de decks salvos: favoritos primeiro, depois os mais recentes; atualiza
 * com avisos de outras abas.
 */
export function useDeckList(): DeckListState & { refresh: () => void } {
  const [state, setState] = useState<DeckListState>({
    phase: 'loading',
    records: [],
    message: null,
  });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    deckRepository
      .list()
      .then((records) => {
        if (!active) return;
        const sorted = [...records].sort(
          (a, b) =>
            Number(isFavorite(b)) - Number(isFavorite(a)) ||
            updatedAt(b).localeCompare(updatedAt(a)),
        );
        setState({ phase: 'ready', records: sorted, message: null });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState((prev) => ({
          ...prev,
          phase: 'error',
          message: error instanceof Error ? error.message : messages().deckList.loadError,
        }));
      });
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => subscribeDeckEvents(refresh), [refresh]);

  return { ...state, refresh };
}
