export interface ChipOption<T extends string | number> {
  readonly value: T;
  readonly label: string;
  /** Texto completo (dica), útil quando `label` é uma abreviação. */
  readonly title?: string;
}

interface ChipGroupProps<T extends string | number> {
  readonly legend: string;
  readonly options: readonly ChipOption<T>[];
  readonly selected: readonly T[];
  readonly onChange: (selected: T[]) => void;
}

/** Grupo de botões de alternância (seleção múltipla), acessível por teclado. */
export function ChipGroup<T extends string | number>({
  legend,
  options,
  selected,
  onChange,
}: ChipGroupProps<T>) {
  const toggle = (value: T) =>
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);

  return (
    <fieldset className="chip-group">
      <legend>{legend}</legend>
      <div className="chip-group__items">
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            className="chip"
            aria-pressed={selected.includes(option.value)}
            title={option.title}
            onClick={() => toggle(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
