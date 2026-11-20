import { useId } from 'react';
import { useI18n } from '../i18n/store';
import type { EditMode } from './edit-mode';

/**
 * Alterna Editar / Visualizar (F01), na barra acima da lista (ao lado de
 * "Exibir: Imagens/Lista"). Grupo de opções como os demais seletores do
 * editor (`role="radiogroup"`): o estado fica no `aria-checked` e no destaque
 * da opção marcada.
 */
export function EditModeToggle({
  mode,
  onChange,
}: {
  readonly mode: EditMode;
  readonly onChange: (mode: EditMode) => void;
}) {
  const t = useI18n().m.editMode;
  const labelId = useId();
  return (
    <div className="deck-toolbar__group">
      <span className="field__label" id={labelId}>
        {t.label}
      </span>
      <div className="segmented edit-mode-toggle" role="radiogroup" aria-labelledby={labelId}>
        {(['edit', 'view'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            className="segmented__item"
            onClick={() => onChange(value)}
          >
            {value === 'edit' ? t.edit : t.view}
          </button>
        ))}
      </div>
    </div>
  );
}
