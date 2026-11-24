import { useI18n } from '../i18n/store';
import { GridIcon, ListIcon } from './icons';

export type DeckViewMode = 'images' | 'list';

/**
 * Exibir o deck em imagens ou em lista: dois ícones num grupo de opções
 * (`role="radiogroup"`). O nome de cada opção fica no `aria-label` e no
 * `title`, já que o texto não aparece.
 */
export function ViewModeToggle({
  mode,
  onChange,
}: {
  readonly mode: DeckViewMode;
  readonly onChange: (mode: DeckViewMode) => void;
}) {
  const t = useI18n().m.editor;
  return (
    <div className="segmented segmented--icons" role="radiogroup" aria-label={t.view}>
      {(
        [
          ['images', t.images, <GridIcon key="i" />],
          ['list', t.list, <ListIcon key="l" />],
        ] as const
      ).map(([value, label, icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          aria-label={label}
          title={label}
          className="segmented__item"
          onClick={() => onChange(value)}
        >
          {icon}
        </button>
      ))}
    </div>
  );
}
