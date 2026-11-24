import { useEffect, useId, useRef, type ReactNode } from 'react';
import { ownCloseHandler } from './dialog-events';

interface ModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  /** Classe extra (ex.: `modal--wide`). */
  readonly className?: string;
}

/**
 * Diálogo modal nativo (`<dialog>`) para formulários curtos e confirmações:
 * foco preso, Esc e clique fora fecham.
 */
export function Modal({ open, title, onClose, children, className }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className={className ? `modal ${className}` : 'modal'}
      aria-labelledby={titleId}
      onClose={ownCloseHandler(onClose)}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      {open && (
        <div className="modal__body">
          <h2 id={titleId}>{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}
