import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  TournamentOperationError,
  touchTournament,
  type Tournament,
  type TournamentId,
} from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { describeTournamentError } from './tournament-actions';
import { RecordSaver, type SaveStatus } from '../../persistence/deck-saver';
import {
  publishTournamentEvent,
  subscribeTournamentEvents,
} from '../../persistence/tournament-events';
import { nowIso, tournamentRepository } from '../../services';
import { EMPTY_HISTORY } from '../../lib/edit-history';
import { tournamentHistory, type TournamentHistory } from './tournament-history';

export type TournamentEditorState =
  | { readonly phase: 'loading' }
  | { readonly phase: 'ready'; readonly tournament: Tournament }
  | { readonly phase: 'not-found' }
  | { readonly phase: 'deleted' }
  | { readonly phase: 'unreadable'; readonly message: string }
  | { readonly phase: 'error'; readonly message: string };

const IDLE: SaveStatus = { state: 'saved', message: null, revision: null };
const noopSubscribe = () => () => undefined;

export interface TournamentEditor {
  readonly state: TournamentEditorState;
  readonly saveStatus: SaveStatus;
  readonly operationError: string | null;
  /**
   * Aplica uma operação pura; agenda o salvamento automático. Devolve se mudou.
   * `record: false` não entra no desfazer (ex.: atualizar nomes de cartas).
   */
  readonly apply: (
    operation: (tournament: Tournament) => Tournament,
    options?: { readonly record?: boolean },
  ) => boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly retrySave: () => void;
  readonly reload: () => void;
  readonly overwrite: () => void;
}

/**
 * Edição de um torneio com salvamento automático — o mesmo comportamento do
 * editor de deck (`useDeckEditor`): grava ao ocultar/fechar a página, avisa se
 * houver alterações pendentes e trata alterações feitas em outra aba.
 */
export function useTournamentEditor(id: TournamentId): TournamentEditor {
  const [state, setState] = useState<TournamentEditorState>({ phase: 'loading' });
  const [saver, setSaver] = useState<RecordSaver<Tournament> | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  const current = useRef<Tournament | null>(null);
  const [history, setHistory] = useState<TournamentHistory>(EMPTY_HISTORY);
  const historyRef = useRef<TournamentHistory>(EMPTY_HISTORY);

  const updateHistory = useCallback((next: TournamentHistory) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  useEffect(() => {
    let active = true;
    let opened: RecordSaver<Tournament> | null = null;
    setState({ phase: 'loading' });
    current.current = null;
    // Recarregar (outra aba, conflito) troca o conteúdo: o histórico antigo não vale mais.
    updateHistory(EMPTY_HISTORY);

    tournamentRepository
      .get(id)
      .then((record) => {
        if (!active) return;
        if (!record) return setState({ phase: 'not-found' });
        if (record.kind === 'unreadable') {
          return setState({
            phase: 'unreadable',
            message:
              record.problem === 'future-version'
                ? messages().deckList.futureVersion
                : messages().deckList.corrupted,
          });
        }
        opened = new RecordSaver<Tournament>(
          {
            save: (tl, expected) => tournamentRepository.save(tl, expected),
            currentRevision: async (tournamentId) => {
              const r = await tournamentRepository.get(tournamentId);
              return r?.kind === 'tournament' ? r.tournament.revision : null;
            },
          },
          record.tournament.revision,
          {
            describeError: describeTournamentError,
            onSaved: (saved) =>
              publishTournamentEvent({ type: 'saved', id: saved.id, revision: saved.revision }),
          },
        );
        current.current = record.tournament;
        setSaver(opened);
        setState({ phase: 'ready', tournament: record.tournament });
      })
      .catch((error: unknown) => {
        if (active) setState({ phase: 'error', message: describeTournamentError(error) });
      });

    // Alterada em outra aba (ou pela sincronização): recarrega se não há nada pendente aqui.
    const unsubscribe = subscribeTournamentEvents((event) => {
      if (event.id !== id || !opened || opened.hasUnsavedChanges()) return;
      if (event.type === 'deleted') setState({ phase: 'deleted' });
      else if (event.revision > (opened.getStatus().revision ?? 0)) setLoadCount((n) => n + 1);
    });

    return () => {
      active = false;
      unsubscribe();
      const leaving = opened;
      if (leaving) void leaving.flush().finally(() => leaving.dispose());
      setSaver(null);
    };
  }, [id, loadCount, updateHistory]);

  useEffect(() => {
    if (!saver) return;
    const flush = () => void saver.flush();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (saver.hasUnsavedChanges()) {
        flush();
        event.preventDefault();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [saver]);

  const saveStatus = useSyncExternalStore(
    saver ? (cb) => saver.subscribe(cb) : noopSubscribe,
    () => saver?.getStatus() ?? IDLE,
  );

  /** Troca o torneio exibido e agenda a gravação. */
  const commit = useCallback(
    (next: Tournament) => {
      const saved = touchTournament(next, nowIso());
      current.current = saved;
      setState({ phase: 'ready', tournament: saved });
      saver?.update(saved);
    },
    [saver],
  );

  const apply = useCallback(
    (
      operation: (tournament: Tournament) => Tournament,
      options: { readonly record?: boolean } = {},
    ): boolean => {
      const tournament = current.current;
      if (!tournament || !saver || saver.getStatus().state === 'read-only') return false;
      let next: Tournament;
      try {
        next = operation(tournament);
      } catch (error) {
        if (error instanceof TournamentOperationError) {
          setOperationError(describeTournamentError(error));
          return false;
        }
        throw error;
      }
      setOperationError(null);
      if (next === tournament) return false;
      if (options.record !== false) {
        updateHistory(tournamentHistory.record(historyRef.current, tournament, next));
      }
      commit(next);
      return true;
    },
    [saver, commit, updateHistory],
  );

  const step = useCallback(
    (direction: 'undo' | 'redo') => {
      const tournament = current.current;
      if (!tournament || !saver || saver.getStatus().state === 'read-only') return;
      const result = tournamentHistory[direction](historyRef.current, tournament);
      if (!result) return;
      setOperationError(null);
      updateHistory(result.history);
      commit(result.value);
    },
    [saver, commit, updateHistory],
  );
  const undo = useCallback(() => step('undo'), [step]);
  const redo = useCallback(() => step('redo'), [step]);

  const retrySave = useCallback(() => void saver?.flush(), [saver]);
  const reload = useCallback(() => setLoadCount((n) => n + 1), []);
  const overwrite = useCallback(() => {
    if (saver && current.current) void saver.overwrite(current.current);
  }, [saver]);

  const editable = saveStatus.state !== 'read-only';
  return {
    state,
    saveStatus,
    operationError,
    apply,
    canUndo: editable && history.past.length > 0,
    canRedo: editable && history.future.length > 0,
    undo,
    redo,
    retrySave,
    reload,
    overwrite,
  };
}
