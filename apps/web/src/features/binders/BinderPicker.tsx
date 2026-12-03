import { useEffect, useId } from 'react';
import { BINDER_NAME_MAX_LENGTH, countBinderCards, type Binder } from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import type { BinderTarget } from './binder-actions';
import { useBinderList } from './useBinderList';

/** Valor do seletor: id de uma binder ou `NEW` (criar uma nova). */
const NEW = '\u0000new';
const LAST_KEY = 'ga-deckbuilder:last-binder';

/** Última binder usada (conveniência por navegador; falha silenciosa). */
export function rememberBinder(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // Armazenamento indisponível: só não lembra a escolha.
  }
}

function lastBinder(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

export interface PickerValue {
  /** Id escolhido, `null` = criar uma nova, `''` = ainda não escolhido. */
  readonly id: string | null;
  readonly newName: string;
  /**
   * Nome da binder escolhida, para exibi-la enquanto a lista ainda não a
   * inclui (ex.: logo depois de criá-la).
   */
  readonly label?: string;
}

export function pickerTarget(value: PickerValue, fallbackName: string): BinderTarget {
  return value.id ? { id: value.id } : { newName: value.newName.trim() || fallbackName };
}

/** Binders legíveis, das mais recentes para as mais antigas. */
export function useSavedBinders(): {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly binders: readonly Binder[];
  readonly message: string | null;
} {
  const { phase, records, message } = useBinderList();
  return {
    phase,
    message,
    binders: records.flatMap((r) => (r.kind === 'binder' ? [r.binder] : [])),
  };
}

/**
 * Escolha da binder de destino: uma existente (começa pela última usada) ou
 * uma nova, com nome.
 */
export function BinderPicker({
  ready,
  binders,
  value,
  onChange,
  newNamePlaceholder,
}: {
  /** A lista de binders já foi lida (antes disso, nada é escolhido). */
  readonly ready: boolean;
  readonly binders: readonly Binder[];
  readonly value: PickerValue;
  readonly onChange: (value: PickerValue) => void;
  readonly newNamePlaceholder: string;
}) {
  const t = useI18n().m.binderAdd;
  const selectId = useId();
  const nameId = useId();
  const newNameProblemId = useId();
  const newNameProblem = useNameProblem(value.newName, 'binder');
  const listed = value.id !== null && binders.some((w) => w.id === value.id);
  // Escolhida mas ainda fora da lista (acabou de ser criada): mostrada pelo nome.
  const pending = !listed && value.id ? (value.label ?? null) : null;

  // Primeira escolha: a última usada, senão a mais recente; sem nenhuma, "nova".
  // Também quando a escolhida some da lista (ex.: excluída em outra aba).
  const unresolved = value.id === '' || (value.id !== null && !listed && !value.label);
  useEffect(() => {
    if (!ready || !unresolved) return;
    const last = lastBinder();
    onChange({
      ...value,
      id: binders.find((w) => w.id === last)?.id ?? binders[0]?.id ?? null,
    });
  }, [ready, unresolved, value, binders, onChange]);

  if (!ready) return <p className="muted small">{t.loading}</p>;

  return (
    <div className="want-picker">
      {(binders.length > 0 || pending) && (
        <div className="field">
          <label className="field__label" htmlFor={selectId}>
            {t.binder}
          </label>
          <select
            id={selectId}
            value={(listed || pending) && value.id ? value.id : NEW}
            onChange={(e) =>
              onChange({ ...value, id: e.target.value === NEW ? null : e.target.value })
            }
          >
            {binders.map((w) => (
              <option key={w.id} value={w.id}>
                {t.option(w.name, countBinderCards(w))}
              </option>
            ))}
            {pending && value.id && <option value={value.id}>{pending}</option>}
            <option value={NEW}>{t.newOption}</option>
          </select>
        </div>
      )}
      {value.id === null && (
        <div className="field">
          <label className="field__label" htmlFor={nameId}>
            {t.newName}
          </label>
          <input
            id={nameId}
            type="text"
            value={value.newName}
            maxLength={BINDER_NAME_MAX_LENGTH}
            placeholder={newNamePlaceholder}
            aria-invalid={newNameProblem ? true : undefined}
            aria-describedby={newNameProblemId}
            onChange={(e) => onChange({ ...value, newName: e.target.value })}
          />
          <NameProblem id={newNameProblemId} message={newNameProblem} />
        </div>
      )}
    </div>
  );
}

/** Valor inicial: "ainda não escolhido" (o seletor escolhe ao carregar a lista). */
export const UNPICKED: PickerValue = { id: '', newName: '' };
