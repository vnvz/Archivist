import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import {
  DEFAULT_SORT,
  EMPTY_QUERY,
  countActiveFilters,
  searchCards,
  type CardQuery,
  type CardSort,
  type CatalogCard,
  type SortKey,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { CardDetailDialog } from './CardDetailDialog';
import { CardGrid } from './CardGrid';
import { FilterPanel } from './FilterPanel';

const PAGE_SIZE = 60;
const numberFormat = new Intl.NumberFormat('pt-BR');

const SORT_OPTIONS: readonly { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Nome' },
  { value: 'cost', label: 'Custo' },
  { value: 'level', label: 'Nível' },
  { value: 'power', label: 'Poder' },
  { value: 'life', label: 'Vida' },
  { value: 'rarity', label: 'Raridade' },
  { value: 'set', label: 'Coleção (lançamento)' },
];

/** Destino de uma carta no deck: nome da zona, ou o motivo de não poder adicioná-la. */
export type AddDestination =
  { readonly label: string } | { readonly label: null; readonly reason: string };

/** Integração opcional com um deck em edição. */
export interface DeckAddOptions {
  /** Adiciona uma cópia da carta ao deck (na zona dada por `destination`). */
  readonly onAdd: (card: CatalogCard) => void;
  readonly destination: (card: CatalogCard) => AddDestination;
  /** Cópias da carta já presentes na zona de destino. */
  readonly countFor: (card: CatalogCard) => number;
}

interface CatalogBrowserProps {
  readonly deck?: DeckAddOptions | undefined;
  /** Layout para espaço reduzido (filtros sempre recolhíveis). */
  readonly compact?: boolean;
}

/** Tela de catálogo: aguarda os dados e então exibe busca, filtros e resultados. */
export function CatalogBrowser({ deck, compact = false }: CatalogBrowserProps) {
  const { data, phase, message, reload } = useCatalogContext();

  if (!data) {
    return (
      <section className="panel" aria-busy={phase === 'loading'}>
        <h2>{phase === 'error' ? 'Catálogo indisponível' : 'Carregando catálogo…'}</h2>
        {message && <p className="muted">{message}</p>}
        {phase === 'error' && (
          <button type="button" className="button" onClick={reload}>
            Tentar novamente
          </button>
        )}
      </section>
    );
  }
  return <Browser data={data} deck={deck} compact={compact} />;
}

function Browser({
  data,
  deck,
  compact,
}: {
  readonly data: CatalogData;
  readonly deck: DeckAddOptions | undefined;
  readonly compact: boolean;
}) {
  const [query, setQuery] = useState<CardQuery>(EMPTY_QUERY);
  const [sort, setSort] = useState<CardSort>(DEFAULT_SORT);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<CatalogCard | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Mantém a digitação fluida: a filtragem usa o valor "adiado" da consulta.
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(
    () => searchCards(data.index, deferredQuery, sort),
    [data.index, deferredQuery, sort],
  );
  const activeFilters = countActiveFilters(query);
  const isStale = deferredQuery !== query;

  const updateQuery = (patch: Partial<CardQuery>) => {
    setQuery((current) => ({ ...current, ...patch }));
    setLimit(PAGE_SIZE);
  };
  const clearAll = () => {
    setQuery(EMPTY_QUERY);
    setLimit(PAGE_SIZE);
  };
  const showMore = useCallback(() => setLimit((n) => n + PAGE_SIZE), []);
  const toggleDirection = () =>
    setSort((s) => ({ ...s, direction: s.direction === 'asc' ? 'desc' : 'asc' }));

  return (
    <div className={`catalog-browser${compact ? ' catalog-browser--compact' : ''}`}>
      <div className="catalog-toolbar" role="search">
        <label className="field field--grow">
          <span className="visually-hidden">Buscar cartas</span>
          <input
            type="search"
            placeholder="Buscar por nome…"
            value={query.text}
            onChange={(e) => updateQuery({ text: e.target.value })}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={query.searchEffect}
            onChange={(e) => updateQuery({ searchEffect: e.target.checked })}
          />
          Buscar também no texto
        </label>
        <label className="field">
          <span className="visually-hidden">Ordenar por</span>
          <select
            value={sort.key}
            onChange={(e) => {
              setSort((s) => ({ ...s, key: e.target.value as SortKey }));
              setLimit(PAGE_SIZE);
            }}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                Ordenar: {option.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button button--secondary"
          aria-label={sort.direction === 'asc' ? 'Ordem crescente' : 'Ordem decrescente'}
          title="Inverter ordem"
          onClick={toggleDirection}
        >
          {sort.direction === 'asc' ? '↑' : '↓'}
        </button>
        <button
          type="button"
          className="button button--secondary filters-toggle"
          aria-expanded={filtersOpen}
          aria-controls="catalog-filters"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          Filtros{activeFilters > 0 ? ` (${activeFilters})` : ''}
        </button>
      </div>

      <div className="catalog-layout" data-filters-open={filtersOpen}>
        <aside className="catalog-filters" aria-label="Filtros">
          <FilterPanel
            id="catalog-filters"
            query={query}
            facets={data.facets}
            onChange={updateQuery}
          />
        </aside>

        <section className="catalog-results" aria-labelledby="results-title" aria-busy={isStale}>
          <div className="results-header">
            <h2 id="results-title" aria-live="polite">
              {numberFormat.format(results.length)} {results.length === 1 ? 'carta' : 'cartas'}
            </h2>
            {(activeFilters > 0 || query.text !== '') && (
              <button type="button" className="link-button" onClick={clearAll}>
                Limpar busca e filtros
              </button>
            )}
          </div>

          {results.length === 0 ? (
            <p className="empty-state">
              Nenhuma carta encontrada com esses critérios. Tente remover alguns filtros.
            </p>
          ) : (
            <CardGrid
              cards={results}
              limit={limit}
              imageBaseUrl={data.imageBaseUrl}
              onShowMore={showMore}
              onSelect={setSelected}
              deck={deck}
            />
          )}
        </section>
      </div>

      <CardDetailDialog card={selected} data={data} deck={deck} onClose={() => setSelected(null)} />
    </div>
  );
}
