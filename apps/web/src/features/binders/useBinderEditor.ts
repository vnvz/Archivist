import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  BinderOperationError,
  touchBinder,
  type Binder,
  type BinderId,
} from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { describeBinderError } from '../../i18n/binder-errors';
import { RecordSaver, type SaveStatus } from '../../persistence/deck-saver';
import { publishBinderEvent, subscribeBinderEvents } from '../../persistence/binder-events';
import { nowIso, binderRepository } from '../../services';
import { EMPTY_HISTORY } from '../../lib/edit-history';
import { binderHistory, type BinderHistory } from './binder-history';

export type BinderEditorState =
  | { readonly phase: 'loading' }
  | { readonly phase: 'ready'; readonly binder: Binder }
  | { readonly phase: 'not-found' }
  | { readonly phase: 'deleted' }
  | { readonly phase: 'unreadable'; readonly message: string }
  | { readonly phase: 'error'; readonly message: string };

const IDLE: SaveStatus = { state: 'saved', message: null, revision: null };
const noopSubscribe = () => () => undefined;

export interface BinderEditor {
  readonly state: BinderEditorState;
  readonly saveStatus: SaveStatus;
  readonly operationError: string | null;
  /**
   * Aplica uma operação pura; agenda o salvamento automático. Devolve se mudou.
   * `record: false` não entra no desfazer (ex.: atualizar nomes de cartas).
   */
  readonly apply: (
    operation: (binder: Binder) => Binder,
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
 * Edição de um binder com salvamento automático — o mesmo comportamento do
 * editor de deck (`useDeckEditor`): grava ao ocultar/fechar a página, avisa se
 * houver alterações pendentes e trata alterações feitas em outra aba.
 */
export function useBinderEditor(id: BinderId): BinderEditor {
  const [state, setState] = useState<BinderEditorState>({ phase: 'loading' });
  const [saver, setSaver] = useState<RecordSaver<Binder> | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  const current = useRef<Binder | null>(null);
  const [history, setHistory] = useState<BinderHistory>(EMPTY_HISTORY);
  const historyRef = useRef<BinderHistory>(EMPTY_HISTORY);

  const updateHistory = useCallback((next: BinderHistory) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  useEffect(() => {
    let active = true;
    let opened: RecordSaver<Binder> | null = null;
    setState({ phase: 'loading' });
    current.current = null;
    // Recarregar (outra aba, conflito) troca o conteúdo: o histórico antigo não vale mais.
    updateHistory(EMPTY_HISTORY);

    binderRepository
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
        opened = new RecordSaver<Binder>(
          {
            save: (w, expected) => binderRepository.save(w, expected),
            currentRevision: async (binderId) => {
              const r = await binderRepository.get(binderId);
              return r?.kind === 'binder' ? r.binder.revision : null;
            },
          },
          record.binder.revision,
          {
            describeError: describeBinderError,
            onSaved: (saved) =>
              publishBinderEvent({ type: 'saved', id: saved.id, revision: saved.revision }),
          },
        );
        current.current = record.binder;
        setSaver(opened);
        setState({ phase: 'ready', binder: record.binder });
      })
      .catch((error: unknown) => {
        if (active) setState({ phase: 'error', message: describeBinderError(error) });
      });

    // Alterada em outra aba (ou pelo catálogo): recarrega se não há nada pendente aqui.
    const unsubscribe = subscribeBinderEvents((event) => {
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

  /** Troca o binder exibido e agenda a gravação. */
  const commit = useCallback(
    (next: Binder) => {
      const saved = touchBinder(next, nowIso());
      current.current = saved;
      setState({ phase: 'ready', binder: saved });
      saver?.update(saved);
    },
    [saver],
  );

  const apply = useCallback(
    (
      operation: (binder: Binder) => Binder,
      options: { readonly record?: boolean } = {},
    ): boolean => {
      const binder = current.current;
      if (!binder || !saver || saver.getStatus().state === 'read-only') return false;
      let next: Binder;
      try {
        next = operation(binder);
      } catch (error) {
        if (error instanceof BinderOperationError) {
          setOperationError(describeBinderError(error));
          return false;
        }
        throw error;
      }
      setOperationError(null);
      if (next === binder) return false;
      if (options.record !== false) {
        updateHistory(binderHistory.record(historyRef.current, binder, next));
      }
      commit(next);
      return true;
    },
    [saver, commit, updateHistory],
  );

  const step = useCallback(
    (direction: 'undo' | 'redo') => {
      const binder = current.current;
      if (!binder || !saver || saver.getStatus().state === 'read-only') return;
      const result = binderHistory[direction](historyRef.current, binder);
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
