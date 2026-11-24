import { useEffect, useId, useRef, useState } from 'react';
import { GROUP_BY_OPTIONS, SORT_BY_OPTIONS, type GroupBy, type SortBy } from '@ga-deckbuilder/core';
import { useI18n } from '../i18n/store';
import { SortIcon } from './icons';
import type { ListOrganization } from './list-organization';

interface Props {
  readonly value: ListOrganization;
  readonly onChange: (next: ListOrganization) => void;
}

/**
 * Botão "Organizar" da barra do deck (spec 05): abre um painel suspenso com
 * "Agrupar por" e "Ordenar por". O botão mostra o critério ativo, para a
 * escolha não ficar escondida. Padrão de divulgação (não `role="menu"`): fecha
 * com Esc (o foco volta ao botão), clique fora ou Tab para fora; trocar uma
 * opção não fecha, para dar para escolher as duas de uma vez.
 */
export function ListOrganizationControl({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const t = useI18n().m.listOrganization;
  const active =
    value.groupBy !== 'none'
      ? t.group[value.groupBy]
      : value.sortBy !== 'default'
        ? t.sort[value.sortBy]
        : null;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div
      className="list-organization"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        toggle.current?.focus();
      }}
      onBlur={(event) => {
        if (open && !root.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={toggle}
        type="button"
        className="button button--secondary list-organization__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        title={t.toggleLabel}
        data-active={active ? true : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <SortIcon />
        <span className="list-organization__text">{t.toggle}</span>
        {active && <span className="list-organization__active">{active}</span>}
      </button>
      <div id={panelId} className="list-organization__panel" hidden={!open}>
        <OrganizationSelect
          label={t.groupBy}
          value={value.groupBy}
          options={GROUP_BY_OPTIONS.map((o) => [o, t.group[o]] as const)}
          onChange={(groupBy) => onChange({ ...value, groupBy: groupBy as GroupBy })}
        />
        <OrganizationSelect
          label={t.sortBy}
          value={value.sortBy}
          options={SORT_BY_OPTIONS.map((o) => [o, t.sort[o]] as const)}
          onChange={(sortBy) => onChange({ ...value, sortBy: sortBy as SortBy })}
        />
      </div>
    </div>
  );
}

function OrganizationSelect({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly (readonly [string, string])[];
  readonly onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="list-organization__field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="list-organization__select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}
