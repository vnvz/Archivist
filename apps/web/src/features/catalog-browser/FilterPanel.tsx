import {
  COST_BUCKETS,
  type CardQuery,
  type CatalogFacets,
  type CostBucket,
  type CostKindFilter,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { ChipGroup, type ChipOption } from '../../ui/ChipGroup';

interface FilterPanelProps {
  readonly id: string;
  readonly query: CardQuery;
  readonly facets: CatalogFacets;
  readonly onChange: (patch: Partial<CardQuery>) => void;
}

const COST_KINDS: readonly CostKindFilter[] = ['any', 'memory', 'reserve'];

const COST_OPTIONS: readonly ChipOption<CostBucket>[] = COST_BUCKETS.map((value) => ({
  value,
  label: value,
}));

/** Filtros do catálogo. Opções e rótulos vêm das listas oficiais da API. */
export function FilterPanel({ id, query, facets, onChange }: FilterPanelProps) {
  const { m } = useI18n();
  const t = m.filters;
  // Memory/Reserve são termos do jogo (inglês nos dois idiomas).
  const kindLabel = (kind: CostKindFilter) =>
    kind === 'any' ? t.any : kind === 'memory' ? 'Memory' : 'Reserve';
  const toChips = (options: CatalogFacets['types']): ChipOption<string>[] =>
    options.map((o) => ({ value: o.value, label: o.label }));

  return (
    <div id={id} className="filter-panel">
      <ChipGroup
        legend={t.type}
        options={toChips(facets.types)}
        selected={query.types}
        onChange={(types) => onChange({ types })}
      />
      <ChipGroup
        legend={t.element}
        options={toChips(facets.elements)}
        selected={query.elements}
        onChange={(elements) => onChange({ elements })}
      />
      <ChipGroup
        legend={t.class}
        options={toChips(facets.classes)}
        selected={query.classes}
        onChange={(classes) => onChange({ classes })}
      />

      <fieldset className="chip-group">
        <legend>{t.cost}</legend>
        <div className="segmented" role="radiogroup" aria-label={t.costKind}>
          {COST_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={query.costKind === kind}
              className="segmented__item"
              onClick={() => onChange({ costKind: kind })}
            >
              {kindLabel(kind)}
            </button>
          ))}
        </div>
        <ChipGroup
          legend={t.costValue}
          options={COST_OPTIONS}
          selected={query.costs}
          onChange={(costs) => onChange({ costs })}
        />
      </fieldset>

      <ChipGroup
        legend={t.rarity}
        options={facets.rarities.map((r) => ({
          value: r.value,
          label: r.short ?? r.label,
          title: r.label,
        }))}
        selected={query.rarities}
        onChange={(rarities) => onChange({ rarities })}
      />

      <label className="field">
        <span className="field__label">{t.set}</span>
        <select
          value={query.setPrefix ?? ''}
          onChange={(e) => onChange({ setPrefix: e.target.value === '' ? null : e.target.value })}
        >
          <option value="">{t.allSets}</option>
          {facets.sets.map((set) => (
            <option key={set.value} value={set.value}>
              {set.label} ({set.value})
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span className="field__label">{t.hideBanned}</span>
        <select
          value={query.hideBannedIn ?? ''}
          onChange={(e) =>
            onChange({ hideBannedIn: e.target.value === '' ? null : e.target.value })
          }
        >
          <option value="">{t.noFormat}</option>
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
