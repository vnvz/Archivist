import { checkName, type NameField } from '@ga-deckbuilder/core';
import { useI18n } from '../i18n/store';

/**
 * Aviso imediato do filtro de nomes (core/moderation) enquanto a pessoa
 * digita. `initial`: o nome já salvo; sem mudança, não há aviso (nomes
 * antigos continuam valendo). A gravação também é barrada nas ações.
 */
export function useNameProblem(value: string, field: NameField, initial?: string): string | null {
  const { m } = useI18n();
  if (value.trim() === '' || value === initial) return null;
  return checkName(value).ok ? null : m.names.notAllowed[field];
}

/**
 * Região sempre presente (para o leitor de tela anunciar quando o texto
 * aparece); use o `id` em `aria-describedby` do campo.
 */
export function NameProblem({
  id,
  message,
}: {
  readonly id: string;
  readonly message: string | null;
}) {
  return (
    <span id={id} className="field__error small" aria-live="polite">
      {message}
    </span>
  );
}

/**
 * Exportar e compartilhar tornam o nome público: um nome recusado pelo filtro
 * (mesmo um antigo, salvo antes do filtro) precisa ser trocado antes. "Renomear"
 * fecha o diálogo e leva o foco ao campo de nome do editor.
 */
export function ShareBlocked({ onClose }: { readonly onClose: () => void }) {
  const { m } = useI18n();
  return (
    <div className="alert alert--error" role="alert">
      <p>{m.names.shareBlocked}</p>
      <button
        type="button"
        className="button button--secondary"
        onClick={() => {
          onClose();
          requestAnimationFrame(() =>
            document.querySelector<HTMLInputElement>('.deck-name-input')?.focus(),
          );
        }}
      >
        {m.names.rename}
      </button>
    </div>
  );
}
