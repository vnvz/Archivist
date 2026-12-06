import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../i18n/store';

/** Endereço antigo do site: só nele o bloqueio aparece. */
export const OLD_HOST = 'archivist-ga.vercel.app';
export const NEW_ORIGIN = 'https://archivist.moe';

/**
 * Bloqueio no endereço antigo (decisão do usuário em 2026-12-05): o site mudou para
 * archivist.moe e este endereço deixa de ser usável. Um diálogo modal que não fecha
 * (`showModal` deixa o resto da página inerte; Esc é ignorado) oferece o backup completo
 * e o caminho para restaurá-lo no novo endereço. Como o navegador guarda os dados por
 * endereço, quem não tem conta só leva os dados assim.
 */
export function MovedNotice() {
  if (window.location.hostname !== OLD_HOST) return null;
  return <MovedBlocker />;
}

/** O bloqueio em si (separado do teste de endereço). */
function MovedBlocker() {
  const { m } = useI18n();
  const t = m.moved;
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  const download = async () => {
    setState('running');
    try {
      const [{ buildFullBackup }, { download: save }] = await Promise.all([
        import('../features/backup/full-backup-io'),
        import('../features/export/export-ui'),
      ]);
      const built = await buildFullBackup();
      save(built.blob, built.fileName);
      setState('done');
    } catch {
      setState('error');
    }
  };

  return (
    <dialog
      ref={dialog}
      className="modal moved-blocker"
      aria-labelledby={titleId}
      // Não fecha: Esc dispara `cancel`, que é cancelado.
      onCancel={(event) => event.preventDefault()}
    >
      <div className="modal__body">
        <h2 id={titleId}>{t.title}</h2>
        <p>{t.body}</p>
        <p>{t.withAccount}</p>
        <p>{t.withoutAccount}</p>
        <div className="moved-blocker__actions">
          <button
            type="button"
            className="button"
            disabled={state === 'running'}
            onClick={() => void download()}
          >
            {state === 'running' ? t.downloading : t.download}
          </button>
          <a className="button button--secondary" href={`${NEW_ORIGIN}/#/backup`}>
            {t.open}
          </a>
        </div>
        <div className="moved-blocker__status" role="status" aria-live="polite">
          {state === 'done' && <p>{t.downloaded}</p>}
        </div>
        {state === 'error' && (
          <p className="alert alert--error" role="alert">
            {t.downloadFailed}
          </p>
        )}
      </div>
    </dialog>
  );
}
