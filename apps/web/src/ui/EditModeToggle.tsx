import { useI18n } from '../i18n/store';
import type { EditMode } from './edit-mode';

/**
 * Alterna Editar / Visualizar (F01), na barra acima da lista. Grupo de opções
 * como os demais seletores do editor (`role="radiogroup"`): o estado fica no
 * `aria-checked` e no destaque da opção marcada. O nome do grupo ("Modo") fica
 * só para leitores de tela: as opções já dizem o que fazem.
 */
export function EditModeToggle({
  mode,
  onChange,
}: {
  readonly mode: EditMode;
  readonly onChange: (mode: EditMode) => void;
}) {
  const t = useI18n().m.editMode;
  return (
    <div className="segmented edit-mode-toggle" role="radiogroup" aria-label={t.label}>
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
  );
}
