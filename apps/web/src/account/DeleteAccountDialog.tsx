import { useState } from 'react';
import { useI18n } from '../i18n/store';
import { Modal } from '../ui/Modal';
import { DeleteAccountError, deleteAccount } from './account';

interface DeleteAccountDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

type Phase =
  | { readonly kind: 'confirm' }
  | { readonly kind: 'deleting' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'done'; readonly wiped: boolean };

/**
 * Confirmação da exclusão da conta: explica o que é apagado, oferece apagar
 * também os dados deste navegador e só libera o botão depois de a pessoa
 * marcar que entendeu. Depois de excluir, mostra o resultado no mesmo diálogo.
 */
export function DeleteAccountDialog({ open, onClose }: DeleteAccountDialogProps) {
  const { m } = useI18n();
  const t = m.account;
  const [phase, setPhase] = useState<Phase>({ kind: 'confirm' });
  const [wipeLocal, setWipeLocal] = useState(false);
  const [understood, setUnderstood] = useState(false);

  const close = () => {
    if (phase.kind === 'deleting') return;
    setPhase({ kind: 'confirm' });
    setWipeLocal(false);
    setUnderstood(false);
    onClose();
  };

  if (phase.kind === 'done') {
    return (
      <Modal open={open} title={t.deletedTitle} onClose={close}>
        <p role="status">{t.deletedText}</p>
        <p>{phase.wiped ? t.deletedLocalWiped : t.deletedLocalKept}</p>
        <div className="form-actions">
          <button type="button" className="button" onClick={close}>
            {m.common.close}
          </button>
        </div>
      </Modal>
    );
  }

  const deleting = phase.kind === 'deleting';
  return (
    <Modal open={open} title={t.deleteTitle} onClose={close}>
      <p>{t.deleteText}</p>
      <p className="muted small">{t.deleteOtherDevices}</p>
      <div className="delete-account__options">
        <label className="checkbox delete-account__check">
          <input
            type="checkbox"
            checked={wipeLocal}
            disabled={deleting}
            onChange={(event) => setWipeLocal(event.target.checked)}
          />
          {t.deleteWipeLocal}
        </label>
        <p className="muted small">{t.deleteKeepLocal}</p>
        <label className="checkbox delete-account__check">
          <input
            type="checkbox"
            checked={understood}
            disabled={deleting}
            onChange={(event) => setUnderstood(event.target.checked)}
          />
          {t.deleteUnderstand}
        </label>
      </div>
      {phase.kind === 'failed' && (
        <p className="account__error" role="alert">
          {phase.message}
        </p>
      )}
      <div className="form-actions">
        <button
          type="button"
          className="button button--secondary"
          disabled={deleting}
          onClick={close}
        >
          {m.common.cancel}
        </button>
        <button
          type="button"
          className="button button--danger"
          disabled={!understood || deleting}
          onClick={() => {
            setPhase({ kind: 'deleting' });
            deleteAccount({ wipeLocal })
              .then(() => setPhase({ kind: 'done', wiped: wipeLocal }))
              .catch((error: unknown) => {
                const reason = error instanceof DeleteAccountError ? error.reason : 'server';
                if (!(error instanceof DeleteAccountError)) {
                  console.error('Account deletion failed', error);
                }
                setPhase({
                  kind: 'failed',
                  message: t.deleteFailed[reason] ?? t.deleteFailed.server!,
                });
              });
          }}
        >
          {deleting ? t.deleting : t.deleteConfirm}
        </button>
      </div>
    </Modal>
  );
}
