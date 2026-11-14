import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/store';
import type { EditNotice } from './useDeckEditor';

/** Tempo na tela; pausa enquanto o ponteiro ou o foco estiverem no aviso. */
const VISIBLE_MS = 6000;

interface EditNoticeToastProps {
  readonly notice: EditNotice | null;
  readonly canUndo: boolean;
  readonly onUndo: () => void;
  readonly onDismiss: () => void;
}

/**
 * Aviso breve após adicionar ou remover uma carta, com "Desfazer". Útil no
 * celular, onde a aba do deck fica oculta enquanto se busca cartas. A região
 * `status` fica sempre montada para o leitor de tela anunciar cada aviso.
 */
export function EditNoticeToast({ notice, canUndo, onUndo, onDismiss }: EditNoticeToastProps) {
  const { m } = useI18n();
  const [paused, setPaused] = useState(false);
  const region = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notice || paused) return;
    const timer = window.setTimeout(onDismiss, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, paused, onDismiss]);

  // Sem aviso, nada fica pausado (o próximo começa a contar normalmente).
  useEffect(() => {
    if (!notice) setPaused(false);
  }, [notice]);

  return (
    <div
      ref={region}
      className="edit-toast-region"
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(region.current?.contains(document.activeElement) ?? false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      {notice && (
        <div key={notice.id} className="edit-toast">
          <span className="edit-toast__text">{notice.text}</span>
          {canUndo && (
            <button
              type="button"
              className="edit-toast__action"
              onClick={() => {
                onUndo();
                onDismiss();
              }}
            >
              {m.editor.undo}
            </button>
          )}
          <button
            type="button"
            className="edit-toast__close"
            aria-label={m.editor.dismiss}
            title={m.editor.dismiss}
            onClick={onDismiss}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
