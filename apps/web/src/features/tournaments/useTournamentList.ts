import { useCallback, useEffect, useState } from 'react';
import type { StoredTournamentRecord } from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { subscribeTournamentEvents } from '../../persistence/tournament-events';
import { tournamentRepository } from '../../services';

export interface TournamentListState {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly records: readonly StoredTournamentRecord[];
  readonly message: string | null;
}

const updatedAt = (record: StoredTournamentRecord) =>
  record.kind === 'tournament' ? record.tournament.date + record.tournament.updatedAt : '';

/** Torneios salvos, dos mais recentes (pela data do evento) para os mais antigos; atualiza com outras abas. */
export function useTournamentList(): TournamentListState & { refresh: () => void } {
  const [state, setState] = useState<TournamentListState>({
    phase: 'loading',
    records: [],
    message: null,
  });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    tournamentRepository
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
          message: error instanceof Error ? error.message : messages().tournaments.loadError,
        }));
      });
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => subscribeTournamentEvents(refresh), [refresh]);

  return { ...state, refresh };
}
