import { useI18n } from '../../i18n/store';
import type { SaveStatus } from '../../persistence/deck-saver';
import { Bump } from '../../ui/Bump';

interface SaveIndicatorProps {
  readonly status: SaveStatus;
  readonly onRetry: () => void;
  readonly onReload: () => void;
  readonly onOverwrite: () => void;
}

/** Estado do salvamento automático e ações de recuperação. */
export function SaveIndicator({ status, onRetry, onReload, onOverwrite }: SaveIndicatorProps) {
  const { state, message } = status;
  const t = useI18n().m.save;
  return (
    <div className="save-indicator small" role="status" aria-live="polite">
      {/* Troca de estado ("Salvando…" → "Salvo") com um fade curto (styles/microinteractions.css). */}
      <Bump value={state} className="save-indicator__state">
        {state === 'saved' && (
          <span>
            <span className="dot dot--ok" aria-hidden="true" /> {t.saved}
          </span>
        )}
        {(state === 'pending' || state === 'saving') && (
          <span>
            <span className="dot dot--pending" aria-hidden="true" /> {t.saving}
          </span>
        )}
        {state === 'error' && (
          <span className="save-indicator__problem">
            <span className="dot dot--error" aria-hidden="true" /> {t.error(message ?? '')}{' '}
            <button
              type="button"
              className="button button--ghost button--compact"
              onClick={onRetry}
            >
              {t.retryNow}
            </button>
          </span>
        )}
        {state === 'conflict' && (
          <span className="save-indicator__problem">
            <span className="dot dot--error" aria-hidden="true" /> {message} {t.conflictPaused}{' '}
            <button
              type="button"
              className="button button--ghost button--compact"
              onClick={onReload}
            >
              {t.loadSaved}
            </button>{' '}
            <button
              type="button"
              className="button button--ghost button--compact"
              onClick={onOverwrite}
            >
              {t.keepMine}
            </button>
          </span>
        )}
        {state === 'read-only' && (
          <span className="save-indicator__problem">
            <span className="dot dot--error" aria-hidden="true" /> {t.readOnly(message ?? '')}
          </span>
        )}
      </Bump>
    </div>
  );
}
