import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  DeckOperationError,
  DeckOrganizeError,
  touchDeck,
  type Deck,
  type DeckId,
} from '@ga-deckbuilder/core';
import { publishDeckEvent, subscribeDeckEvents } from '../../persistence/deck-events';
import { DeckSaver, type SaveStatus } from '../../persistence/deck-saver';
import { describeDeckError } from '../../i18n/deck-errors';
import { messages } from '../../i18n/store';
import { deckRepository, nowIso } from '../../services';
import { EMPTY_HISTORY, recordEdit, redoEdit, undoEdit, type EditHistory } from './edit-history';

export type EditorState =
  | { readonly phase: 'loading' }
  | { readonly phase: 'ready'; readonly deck: Deck }
  | { readonly phase: 'not-found' }
  | { readonly phase: 'deleted' }
  | { readonly phase: 'unreadable'; readonly message: string }
  | { readonly phase: 'error'; readonly message: string };

const IDLE: SaveStatus = { state: 'saved', message: null, revision: null };
const noopSubscribe = () => () => undefined;

export interface ApplyOptions {
  /** `false` para ajustes automáticos que não devem entrar no desfazer. Padrão: `true`. */
  readonly record?: boolean;
  /** Aviso breve mostrado se a operação mudar o deck (ex.: "X adicionada ao Main Deck"). */
  readonly notice?: string;
}

/** Aviso breve com a opção de desfazer; `id` muda a cada aviso para reiniciar o tempo. */
export interface EditNotice {
  readonly id: number;
  readonly text: string;
}

export interface DeckEditor {
  readonly state: EditorState;
  readonly saveStatus: SaveStatus;
  /** Último erro de operação (ex.: nome inválido); some na próxima operação válida. */
  readonly operationError: string | null;
  /** Aplica uma operação pura ao deck; agenda o salvamento automático. Devolve se o deck mudou. */
  readonly apply: (operation: (deck: Deck) => Deck, options?: ApplyOptions) => boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly notice: EditNotice | null;
  readonly dismissNotice: () => void;
  readonly retrySave: () => void;
  /** Descarta as alterações desta aba e recarrega o deck salvo. */
  readonly reload: () => void;
  /** Em conflito, grava a versão desta aba por cima da salva. */
  readonly overwrite: () => void;
  /** Grava agora o que estiver pendente (ex.: antes de duplicar o deck). */
  readonly saveNow: () => Promise<void>;
  /**
   * Grava o pendente e para de salvar este deck (antes de excluí-lo: uma
   * gravação atrasada não pode recriar o deck excluído).
   */
  readonly stopSaving: () => Promise<void>;
}

/**
 * Estado de edição de um deck: carrega do repositório, aplica operações puras
 * e salva automaticamente. Salva também ao ocultar/fechar a página e avisa
 * antes de fechar se houver alterações não gravadas.
 */
export function useDeckEditor(id: DeckId): DeckEditor {
  const [state, setState] = useState<EditorState>({ phase: 'loading' });
  const [saver, setSaver] = useState<DeckSaver | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  const deckRef = useRef<Deck | null>(null);
  const [history, setHistory] = useState<EditHistory>(EMPTY_HISTORY);
  const historyRef = useRef<EditHistory>(EMPTY_HISTORY);
  const [notice, setNotice] = useState<EditNotice | null>(null);
  const noticeId = useRef(0);

  const updateHistory = useCallback((next: EditHistory) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  useEffect(() => {
    let active = true;
    let current: DeckSaver | null = null;
    setState({ phase: 'loading' });
    deckRef.current = null;
    // Recarregar (outra aba, conflito) troca o conteúdo: o histórico antigo não vale mais.
    updateHistory(EMPTY_HISTORY);
    setNotice(null);

    deckRepository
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
        current = new DeckSaver(deckRepository, record.deck.revision, {
          onSaved: (saved) =>
            publishDeckEvent({ type: 'saved', id: saved.id, revision: saved.revision }),
        });
        deckRef.current = record.deck;
        setSaver(current);
        setState({ phase: 'ready', deck: record.deck });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error ? describeDeckError(error) : messages().editor.openErrorDetail;
        setState({ phase: 'error', message });
      });

    // Alterações feitas em outra aba: recarrega se aqui não há nada pendente;
    // caso contrário, a próxima gravação detecta o conflito e pede uma decisão.
    const unsubscribe = subscribeDeckEvents((event) => {
      if (event.id !== id || !current) return;
      if (current.hasUnsavedChanges()) return;
      if (event.type === 'deleted') {
        setState({ phase: 'deleted' });
      } else if (event.revision > (current.getStatus().revision ?? 0)) {
        setLoadCount((n) => n + 1);
      }
    });

    return () => {
      active = false;
      unsubscribe();
      const leaving = current;
      if (leaving) void leaving.flush().finally(() => leaving.dispose());
      setSaver(null);
    };
  }, [id, loadCount, updateHistory]);

  // Salva ao ocultar/fechar a página; avisa se ainda houver algo pendente.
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

  /** Troca o deck exibido e agenda a gravação. */
  const commit = useCallback(
    (next: Deck) => {
      const saved = touchDeck(next, nowIso());
      deckRef.current = saved;
      setState({ phase: 'ready', deck: saved });
      saver?.update(saved);
    },
    [saver],
  );

  const apply = useCallback(
    (operation: (deck: Deck) => Deck, options: ApplyOptions = {}): boolean => {
      const deck = deckRef.current;
      if (!deck || !saver || saver.getStatus().state === 'read-only') return false;
      let next: Deck;
      try {
        next = operation(deck);
      } catch (error) {
        if (error instanceof DeckOperationError || error instanceof DeckOrganizeError) {
          setOperationError(describeDeckError(error));
          return false;
        }
        throw error;
      }
      setOperationError(null);
      if (next === deck) return false;
      if (options.record !== false) updateHistory(recordEdit(historyRef.current, deck, next));
      if (options.notice) setNotice({ id: ++noticeId.current, text: options.notice });
      commit(next);
      return true;
    },
    [saver, commit, updateHistory],
  );

  const step = useCallback(
    (direction: 'undo' | 'redo') => {
      const deck = deckRef.current;
      if (!deck || !saver || saver.getStatus().state === 'read-only') return;
      const result = (direction === 'undo' ? undoEdit : redoEdit)(historyRef.current, deck);
      if (!result) return;
      setOperationError(null);
      setNotice(null);
      updateHistory(result.history);
      commit(result.deck);
    },
    [saver, commit, updateHistory],
  );
  const undo = useCallback(() => step('undo'), [step]);
  const redo = useCallback(() => step('redo'), [step]);
  const dismissNotice = useCallback(() => setNotice(null), []);

  const retrySave = useCallback(() => void saver?.flush(), [saver]);
  const reload = useCallback(() => setLoadCount((n) => n + 1), []);
  const overwrite = useCallback(() => {
    if (saver && deckRef.current) void saver.overwrite(deckRef.current);
  }, [saver]);

  const saveNow = useCallback(async () => {
    await saver?.flush();
  }, [saver]);
  const stopSaving = useCallback(async () => {
    if (!saver) return;
    await saver.flush();
    saver.dispose();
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
    notice,
    dismissNotice,
    retrySave,
    reload,
    overwrite,
    saveNow,
    stopSaving,
  };
}
