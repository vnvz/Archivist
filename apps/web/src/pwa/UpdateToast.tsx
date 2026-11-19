import { useI18n } from '../i18n/store';
import { applyUpdate, dismissUpdate, usePwa } from './register';

/**
 * Aviso de versão nova do app (service worker atualizado). Não recarrega
 * sozinho: a pessoa pode estar no meio de uma edição. Mesmo visual do aviso
 * de edição do editor (`.edit-toast`).
 */
export function UpdateToast() {
  const { updateReady } = usePwa();
  const { m } = useI18n();
  return (
    <div className="update-toast" role="status" aria-live="polite">
      {updateReady && (
        <div className="edit-toast">
          <span className="edit-toast__text">{m.pwa.updateReady}</span>
          <button type="button" className="edit-toast__action" onClick={applyUpdate}>
            {m.pwa.update}
          </button>
          <button
            type="button"
            className="edit-toast__close"
            aria-label={m.pwa.later}
            title={m.pwa.later}
            onClick={dismissUpdate}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
