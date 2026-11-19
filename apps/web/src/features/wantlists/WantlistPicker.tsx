import { useEffect, useId } from 'react';
import { WANTLIST_NAME_MAX_LENGTH, countWants, type Wantlist } from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import type { WantTarget } from './wantlist-actions';
import { useWantlistList } from './useWantlistList';

/** Valor do seletor: id de uma wantlist ou `NEW` (criar uma nova). */
const NEW = '\u0000new';
const LAST_KEY = 'ga-deckbuilder:last-wantlist';

/** Última wantlist usada (conveniência por navegador; falha silenciosa). */
export function rememberWantlist(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // Armazenamento indisponível: só não lembra a escolha.
  }
}

function lastWantlist(): string | null {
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
   * Nome da wantlist escolhida, para exibi-la enquanto a lista ainda não a
   * inclui (ex.: logo depois de criá-la).
   */
  readonly label?: string;
}

export function pickerTarget(value: PickerValue, fallbackName: string): WantTarget {
  return value.id ? { id: value.id } : { newName: value.newName.trim() || fallbackName };
}

/** Wantlists legíveis, das mais recentes para as mais antigas. */
export function useSavedWantlists(): {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly wantlists: readonly Wantlist[];
  readonly message: string | null;
} {
  const { phase, records, message } = useWantlistList();
  return {
    phase,
    message,
    wantlists: records.flatMap((r) => (r.kind === 'wantlist' ? [r.wantlist] : [])),
  };
}

/**
 * Escolha da wantlist de destino: uma existente (começa pela última usada) ou
 * uma nova, com nome.
 */
export function WantlistPicker({
  ready,
  wantlists,
  value,
  onChange,
  newNamePlaceholder,
}: {
  /** A lista de wantlists já foi lida (antes disso, nada é escolhido). */
  readonly ready: boolean;
  readonly wantlists: readonly Wantlist[];
  readonly value: PickerValue;
  readonly onChange: (value: PickerValue) => void;
  readonly newNamePlaceholder: string;
}) {
  const t = useI18n().m.wantAdd;
  const selectId = useId();
  const nameId = useId();
  const newNameProblemId = useId();
  const newNameProblem = useNameProblem(value.newName, 'wantlist');
  const listed = value.id !== null && wantlists.some((w) => w.id === value.id);
  // Escolhida mas ainda fora da lista (acabou de ser criada): mostrada pelo nome.
  const pending = !listed && value.id ? (value.label ?? null) : null;

  // Primeira escolha: a última usada, senão a mais recente; sem nenhuma, "nova".
  // Também quando a escolhida some da lista (ex.: excluída em outra aba).
  const unresolved = value.id === '' || (value.id !== null && !listed && !value.label);
  useEffect(() => {
    if (!ready || !unresolved) return;
    const last = lastWantlist();
    onChange({
      ...value,
      id: wantlists.find((w) => w.id === last)?.id ?? wantlists[0]?.id ?? null,
    });
  }, [ready, unresolved, value, wantlists, onChange]);

  if (!ready) return <p className="muted small">{t.loading}</p>;

  return (
    <div className="want-picker">
      {(wantlists.length > 0 || pending) && (
        <div className="field">
          <label className="field__label" htmlFor={selectId}>
            {t.wantlist}
          </label>
          <select
            id={selectId}
            value={(listed || pending) && value.id ? value.id : NEW}
            onChange={(e) =>
              onChange({ ...value, id: e.target.value === NEW ? null : e.target.value })
            }
          >
            {wantlists.map((w) => (
              <option key={w.id} value={w.id}>
                {t.option(w.name, countWants(w))}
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
            maxLength={WANTLIST_NAME_MAX_LENGTH}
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
