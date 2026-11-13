import {
  COST_BUCKETS,
  type CardQuery,
  type CatalogFacets,
  type CostBucket,
  type CostKindFilter,
} from '@ga-deckbuilder/core';
import { ChipGroup, type ChipOption } from '../../ui/ChipGroup';

interface FilterPanelProps {
  readonly id: string;
  readonly query: CardQuery;
  readonly facets: CatalogFacets;
  readonly onChange: (patch: Partial<CardQuery>) => void;
}

const COST_KINDS: readonly { value: CostKindFilter; label: string }[] = [
  { value: 'any', label: 'Qualquer' },
  { value: 'memory', label: 'Memory' },
  { value: 'reserve', label: 'Reserve' },
];

const COST_OPTIONS: readonly ChipOption<CostBucket>[] = COST_BUCKETS.map((value) => ({
  value,
  label: value,
}));

/** Filtros do catálogo. Opções e rótulos vêm das listas oficiais da API. */
export function FilterPanel({ id, query, facets, onChange }: FilterPanelProps) {
  const toChips = (options: CatalogFacets['types']): ChipOption<string>[] =>
    options.map((o) => ({ value: o.value, label: o.label }));

  return (
    <div id={id} className="filter-panel">
      <ChipGroup
        legend="Tipo"
        options={toChips(facets.types)}
        selected={query.types}
        onChange={(types) => onChange({ types })}
      />
      <ChipGroup
        legend="Elemento"
        options={toChips(facets.elements)}
        selected={query.elements}
        onChange={(elements) => onChange({ elements })}
      />
      <ChipGroup
        legend="Classe"
        options={toChips(facets.classes)}
        selected={query.classes}
        onChange={(classes) => onChange({ classes })}
      />

      <fieldset className="chip-group">
        <legend>Custo</legend>
        <div className="segmented" role="radiogroup" aria-label="Tipo de custo">
          {COST_KINDS.map((kind) => (
            <button
              key={kind.value}
              type="button"
              role="radio"
              aria-checked={query.costKind === kind.value}
              className="segmented__item"
              onClick={() => onChange({ costKind: kind.value })}
            >
              {kind.label}
            </button>
          ))}
        </div>
        <ChipGroup
          legend="Valor do custo"
          options={COST_OPTIONS}
          selected={query.costs}
          onChange={(costs) => onChange({ costs })}
        />
      </fieldset>

      <ChipGroup
        legend="Raridade (qualquer edição)"
        options={facets.rarities.map((r) => ({
          value: r.value,
          label: r.short ?? r.label,
          title: r.label,
        }))}
        selected={query.rarities}
        onChange={(rarities) => onChange({ rarities })}
      />

      <label className="field">
        <span className="field__label">Coleção (qualquer edição)</span>
        <select
          value={query.setPrefix ?? ''}
          onChange={(e) => onChange({ setPrefix: e.target.value === '' ? null : e.target.value })}
        >
          <option value="">Todas</option>
          {facets.sets.map((set) => (
            <option key={set.value} value={set.value}>
              {set.label} ({set.value})
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span className="field__label">Ocultar cartas banidas em</span>
        <select
          value={query.hideBannedIn ?? ''}
          onChange={(e) =>
            onChange({ hideBannedIn: e.target.value === '' ? null : e.target.value })
          }
        >
          <option value="">Nenhum formato</option>
          {facets.formats.map((format) => (
            <option key={format.value} value={format.value}>
              {format.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
