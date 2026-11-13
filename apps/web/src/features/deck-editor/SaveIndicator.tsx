import type { SaveStatus } from '../../persistence/deck-saver';

interface SaveIndicatorProps {
  readonly status: SaveStatus;
  readonly onRetry: () => void;
  readonly onReload: () => void;
  readonly onOverwrite: () => void;
}

/** Estado do salvamento automático e ações de recuperação. */
export function SaveIndicator({ status, onRetry, onReload, onOverwrite }: SaveIndicatorProps) {
  const { state, message } = status;
  return (
    <div className="save-indicator small" role="status" aria-live="polite">
      {state === 'saved' && (
        <span>
          <span className="dot dot--ok" aria-hidden="true" /> Salvo
        </span>
      )}
      {(state === 'pending' || state === 'saving') && (
        <span>
          <span className="dot dot--pending" aria-hidden="true" /> Salvando…
        </span>
      )}
      {state === 'error' && (
        <span className="save-indicator__problem">
          <span className="dot dot--error" aria-hidden="true" /> Não foi possível salvar ({message}
          ). Nova tentativa automática em instantes; suas alterações estão mantidas nesta aba.{' '}
          <button type="button" className="link-button" onClick={onRetry}>
            Tentar agora
          </button>
        </span>
      )}
      {state === 'conflict' && (
        <span className="save-indicator__problem">
          <span className="dot dot--error" aria-hidden="true" /> {message} O salvamento foi pausado.{' '}
          <button type="button" className="link-button" onClick={onReload}>
            Carregar a versão salva (descarta as alterações desta aba)
          </button>{' '}
          ou{' '}
          <button type="button" className="link-button" onClick={onOverwrite}>
            manter as alterações desta aba
          </button>
        </span>
      )}
      {state === 'read-only' && (
        <span className="save-indicator__problem">
          <span className="dot dot--error" aria-hidden="true" /> Somente leitura: {message}
        </span>
      )}
    </div>
  );
}
