import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/store';
import {
  commitDeletion,
  dismissDeletionFailure,
  undoDeletion,
  useDeletionState,
} from './pending-deletion';

/** Tempo para desfazer; pausa enquanto o ponteiro ou o foco estiverem no aviso. */
const VISIBLE_MS = 8000;

/**
 * Aviso de exclusão com "Desfazer" (decks, wantlists, tierlists; `ui/pending-deletion.ts`).
 * Mesmo visual e posição do aviso de "Desfazer" do editor. Quando o tempo acaba ou a pessoa
 * fecha o aviso, a exclusão é gravada. Se a gravação falhar, o item volta e o aviso explica.
 * A região `status` fica sempre montada para o leitor de tela anunciar cada aviso.
 */
export function DeletionToast() {
  const { m } = useI18n();
  const { pending, failure } = useDeletionState();
  const [paused, setPaused] = useState(false);
  const region = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (paused) return;
    if (pending) {
      const timer = window.setTimeout(commitDeletion, VISIBLE_MS);
      return () => window.clearTimeout(timer);
    }
    if (failure) {
      const timer = window.setTimeout(dismissDeletionFailure, VISIBLE_MS);
      return () => window.clearTimeout(timer);
    }
  }, [pending, failure, paused]);

  // Sem aviso, nada fica pausado (o próximo começa a contar normalmente).
  useEffect(() => {
    if (!pending && !failure) setPaused(false);
  }, [pending, failure]);

  return (
    <div
      ref={region}
      className="deletion-toast-region"
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(region.current?.contains(document.activeElement) ?? false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      {pending && (
        <div key={pending.key} className="edit-toast">
          <span className="edit-toast__text">{pending.text}</span>
          <button type="button" className="edit-toast__action" onClick={undoDeletion}>
            {m.editor.undo}
          </button>
          <button
            type="button"
            className="edit-toast__close"
            aria-label={m.editor.dismiss}
            title={m.editor.dismiss}
            onClick={commitDeletion}
          >
            ×
          </button>
        </div>
      )}
      {!pending && failure && (
        <div key={failure.key} className="edit-toast">
          <span className="edit-toast__text">{failure.text}</span>
          <button
            type="button"
            className="edit-toast__close"
            aria-label={m.editor.dismiss}
            title={m.editor.dismiss}
            onClick={dismissDeletionFailure}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
