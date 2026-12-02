import { useState } from 'react';
import { useI18n } from '../i18n/store';

/** Endereço antigo do site: só nele o aviso de mudança aparece. */
export const OLD_HOST = 'archivist-ga.vercel.app';
export const NEW_ORIGIN = 'https://archivist.moe';
const DISMISS_KEY = 'archivist-moved-notice-dismissed';

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Aviso no endereço antigo: o site mudou para archivist.moe e, como o navegador
 * guarda os dados por endereço, quem não tem conta precisa exportar os decks
 * antes de mudar. Só aparece em `OLD_HOST`.
 */
export function MovedNotice() {
  const { m } = useI18n();
  const [hidden, setHidden] = useState(readDismissed);
  if (hidden || window.location.hostname !== OLD_HOST) return null;
  return (
    <div className="moved-notice" role="region" aria-label={m.moved.label}>
      <p className="moved-notice__text">
        <strong>{m.moved.title}</strong> {m.moved.body}
      </p>
      <a className="moved-notice__link" href={`${NEW_ORIGIN}/`}>
        {m.moved.open}
      </a>
      <button
        type="button"
        className="edit-toast__close"
        aria-label={m.moved.dismiss}
        title={m.moved.dismiss}
        onClick={() => {
          try {
            localStorage.setItem(DISMISS_KEY, '1');
          } catch {
            /* sem armazenamento: o aviso volta na próxima visita */
          }
          setHidden(true);
        }}
      >
        ×
      </button>
    </div>
  );
}
