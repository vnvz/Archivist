import { useEffect } from 'react';
import { useI18n } from '../i18n/store';
import { RedoIcon, UndoIcon } from './icons';
import { IS_APPLE, isDialogOpen, isTextTarget } from './keyboard';

const UNDO_KEYS = IS_APPLE ? '⌘Z' : 'Ctrl+Z';
const REDO_KEYS = IS_APPLE ? '⇧⌘Z' : 'Ctrl+Shift+Z';

/**
 * Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (⌘ no Mac) para os editores (deck, wantlist),
 * fora de campos de texto (que têm o próprio desfazer) e de diálogos.
 */
export function useUndoShortcuts(undo: () => void, redo: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const isUndo = key === 'z' && !event.shiftKey;
      const isRedo = (key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey);
      if (!isUndo && !isRedo) return;
      if (isTextTarget(event.target) || isDialogOpen()) return;
      event.preventDefault();
      if (isUndo) undo();
      else redo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo]);
}

/** Botões Desfazer/Refazer do cabeçalho dos editores. */
export function HistoryButtons(props: {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
}) {
  const t = useI18n().m.editor;
  return (
    <div className="history-buttons">
      <button
        type="button"
        className="button button--secondary button--icon"
        aria-label={t.undo}
        title={t.undoTitle(UNDO_KEYS)}
        aria-keyshortcuts={IS_APPLE ? 'Meta+Z' : 'Control+Z'}
        disabled={!props.canUndo}
        onClick={props.onUndo}
      >
        <UndoIcon />
      </button>
      <button
        type="button"
        className="button button--secondary button--icon"
        aria-label={t.redo}
        title={t.redoTitle(REDO_KEYS)}
        aria-keyshortcuts={IS_APPLE ? 'Shift+Meta+Z' : 'Control+Shift+Z'}
        disabled={!props.canRedo}
        onClick={props.onRedo}
      >
        <RedoIcon />
      </button>
    </div>
  );
}
