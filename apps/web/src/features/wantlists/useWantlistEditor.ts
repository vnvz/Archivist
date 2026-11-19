import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  WantlistOperationError,
  touchWantlist,
  type Wantlist,
  type WantlistId,
} from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { describeWantlistError } from '../../i18n/wantlist-errors';
import { RecordSaver, type SaveStatus } from '../../persistence/deck-saver';
import { publishWantlistEvent, subscribeWantlistEvents } from '../../persistence/wantlist-events';
import { nowIso, wantlistRepository } from '../../services';
import { EMPTY_HISTORY } from '../../lib/edit-history';
import { wantlistHistory, type WantlistHistory } from './wantlist-history';

export type WantlistEditorState =
  | { readonly phase: 'loading' }
  | { readonly phase: 'ready'; readonly wantlist: Wantlist }
  | { readonly phase: 'not-found' }
  | { readonly phase: 'deleted' }
  | { readonly phase: 'unreadable'; readonly message: string }
  | { readonly phase: 'error'; readonly message: string };

const IDLE: SaveStatus = { state: 'saved', message: null, revision: null };
const noopSubscribe = () => () => undefined;

export interface WantlistEditor {
  readonly state: WantlistEditorState;
  readonly saveStatus: SaveStatus;
  readonly operationError: string | null;
  /**
   * Aplica uma operação pura; agenda o salvamento automático. Devolve se mudou.
   * `record: false` não entra no desfazer (ex.: atualizar nomes de cartas).
   */
  readonly apply: (
    operation: (wantlist: Wantlist) => Wantlist,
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
 * Edição de uma wantlist com salvamento automático — o mesmo comportamento do
 * editor de deck (`useDeckEditor`): grava ao ocultar/fechar a página, avisa se
 * houver alterações pendentes e trata alterações feitas em outra aba.
 */
export function useWantlistEditor(id: WantlistId): WantlistEditor {
  const [state, setState] = useState<WantlistEditorState>({ phase: 'loading' });
  const [saver, setSaver] = useState<RecordSaver<Wantlist> | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  const current = useRef<Wantlist | null>(null);
  const [history, setHistory] = useState<WantlistHistory>(EMPTY_HISTORY);
  const historyRef = useRef<WantlistHistory>(EMPTY_HISTORY);

  const updateHistory = useCallback((next: WantlistHistory) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  useEffect(() => {
    let active = true;
    let opened: RecordSaver<Wantlist> | null = null;
    setState({ phase: 'loading' });
    current.current = null;
    // Recarregar (outra aba, conflito) troca o conteúdo: o histórico antigo não vale mais.
    updateHistory(EMPTY_HISTORY);

    wantlistRepository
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
        opened = new RecordSaver<Wantlist>(
          {
            save: (w, expected) => wantlistRepository.save(w, expected),
            currentRevision: async (wantlistId) => {
              const r = await wantlistRepository.get(wantlistId);
              return r?.kind === 'wantlist' ? r.wantlist.revision : null;
            },
          },
          record.wantlist.revision,
          {
            describeError: describeWantlistError,
            onSaved: (saved) =>
              publishWantlistEvent({ type: 'saved', id: saved.id, revision: saved.revision }),
          },
        );
        current.current = record.wantlist;
        setSaver(opened);
        setState({ phase: 'ready', wantlist: record.wantlist });
      })
      .catch((error: unknown) => {
        if (active) setState({ phase: 'error', message: describeWantlistError(error) });
      });

    // Alterada em outra aba (ou pelo catálogo): recarrega se não há nada pendente aqui.
    const unsubscribe = subscribeWantlistEvents((event) => {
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

  /** Troca a wantlist exibida e agenda a gravação. */
  const commit = useCallback(
    (next: Wantlist) => {
      const saved = touchWantlist(next, nowIso());
      current.current = saved;
      setState({ phase: 'ready', wantlist: saved });
      saver?.update(saved);
    },
    [saver],
  );

  const apply = useCallback(
    (
      operation: (wantlist: Wantlist) => Wantlist,
      options: { readonly record?: boolean } = {},
    ): boolean => {
      const wantlist = current.current;
      if (!wantlist || !saver || saver.getStatus().state === 'read-only') return false;
      let next: Wantlist;
      try {
        next = operation(wantlist);
      } catch (error) {
        if (error instanceof WantlistOperationError) {
          setOperationError(describeWantlistError(error));
          return false;
        }
        throw error;
      }
      setOperationError(null);
      if (next === wantlist) return false;
      if (options.record !== false) {
        updateHistory(wantlistHistory.record(historyRef.current, wantlist, next));
      }
      commit(next);
      return true;
    },
    [saver, commit, updateHistory],
  );

  const step = useCallback(
    (direction: 'undo' | 'redo') => {
      const wantlist = current.current;
      if (!wantlist || !saver || saver.getStatus().state === 'read-only') return;
      const result = wantlistHistory[direction](historyRef.current, wantlist);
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
