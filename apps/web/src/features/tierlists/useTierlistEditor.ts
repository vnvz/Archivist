import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  TierlistOperationError,
  touchTierlist,
  type Tierlist,
  type TierlistId,
} from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { describeTierlistError } from './tierlist-actions';
import { RecordSaver, type SaveStatus } from '../../persistence/deck-saver';
import { publishTierlistEvent, subscribeTierlistEvents } from '../../persistence/tierlist-events';
import { nowIso, tierlistRepository } from '../../services';
import { EMPTY_HISTORY } from '../../lib/edit-history';
import { tierlistHistory, type TierlistHistory } from './tierlist-history';

export type TierlistEditorState =
  | { readonly phase: 'loading' }
  | { readonly phase: 'ready'; readonly tierlist: Tierlist }
  | { readonly phase: 'not-found' }
  | { readonly phase: 'deleted' }
  | { readonly phase: 'unreadable'; readonly message: string }
  | { readonly phase: 'error'; readonly message: string };

const IDLE: SaveStatus = { state: 'saved', message: null, revision: null };
const noopSubscribe = () => () => undefined;

export interface TierlistEditor {
  readonly state: TierlistEditorState;
  readonly saveStatus: SaveStatus;
  readonly operationError: string | null;
  /**
   * Aplica uma operação pura; agenda o salvamento automático. Devolve se mudou.
   * `record: false` não entra no desfazer (ex.: atualizar nomes de cartas).
   */
  readonly apply: (
    operation: (tierlist: Tierlist) => Tierlist,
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
 * Edição de uma tierlist com salvamento automático — o mesmo comportamento do
 * editor de deck (`useDeckEditor`): grava ao ocultar/fechar a página, avisa se
 * houver alterações pendentes e trata alterações feitas em outra aba.
 */
export function useTierlistEditor(id: TierlistId): TierlistEditor {
  const [state, setState] = useState<TierlistEditorState>({ phase: 'loading' });
  const [saver, setSaver] = useState<RecordSaver<Tierlist> | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  const current = useRef<Tierlist | null>(null);
  const [history, setHistory] = useState<TierlistHistory>(EMPTY_HISTORY);
  const historyRef = useRef<TierlistHistory>(EMPTY_HISTORY);

  const updateHistory = useCallback((next: TierlistHistory) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  useEffect(() => {
    let active = true;
    let opened: RecordSaver<Tierlist> | null = null;
    setState({ phase: 'loading' });
    current.current = null;
    // Recarregar (outra aba, conflito) troca o conteúdo: o histórico antigo não vale mais.
    updateHistory(EMPTY_HISTORY);

    tierlistRepository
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
        opened = new RecordSaver<Tierlist>(
          {
            save: (tl, expected) => tierlistRepository.save(tl, expected),
            currentRevision: async (tierlistId) => {
              const r = await tierlistRepository.get(tierlistId);
              return r?.kind === 'tierlist' ? r.tierlist.revision : null;
            },
          },
          record.tierlist.revision,
          {
            describeError: describeTierlistError,
            onSaved: (saved) =>
              publishTierlistEvent({ type: 'saved', id: saved.id, revision: saved.revision }),
          },
        );
        current.current = record.tierlist;
        setSaver(opened);
        setState({ phase: 'ready', tierlist: record.tierlist });
      })
      .catch((error: unknown) => {
        if (active) setState({ phase: 'error', message: describeTierlistError(error) });
      });

    // Alterada em outra aba (ou pela sincronização): recarrega se não há nada pendente aqui.
    const unsubscribe = subscribeTierlistEvents((event) => {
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

  /** Troca a tierlist exibida e agenda a gravação. */
  const commit = useCallback(
    (next: Tierlist) => {
      const saved = touchTierlist(next, nowIso());
      current.current = saved;
      setState({ phase: 'ready', tierlist: saved });
      saver?.update(saved);
    },
    [saver],
  );

  const apply = useCallback(
    (
      operation: (tierlist: Tierlist) => Tierlist,
      options: { readonly record?: boolean } = {},
    ): boolean => {
      const tierlist = current.current;
      if (!tierlist || !saver || saver.getStatus().state === 'read-only') return false;
      let next: Tierlist;
      try {
        next = operation(tierlist);
      } catch (error) {
        if (error instanceof TierlistOperationError) {
          setOperationError(describeTierlistError(error));
          return false;
        }
        throw error;
      }
      setOperationError(null);
      if (next === tierlist) return false;
      if (options.record !== false) {
        updateHistory(tierlistHistory.record(historyRef.current, tierlist, next));
      }
      commit(next);
      return true;
    },
    [saver, commit, updateHistory],
  );

  const step = useCallback(
    (direction: 'undo' | 'redo') => {
      const tierlist = current.current;
      if (!tierlist || !saver || saver.getStatus().state === 'read-only') return;
      const result = tierlistHistory[direction](historyRef.current, tierlist);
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
