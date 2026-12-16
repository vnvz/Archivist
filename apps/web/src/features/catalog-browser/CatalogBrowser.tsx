import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { openWithCardMorph } from '../../ui/card-morph';
import {
  DEFAULT_SORT,
  EMPTY_QUERY,
  countActiveFilters,
  searchCatalogTolerant,
  type CardQuery,
  type CardSearchResult,
  type CardSort,
  type CatalogCard,
  type SortKey,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { CardDetailDialog } from './CardDetailDialog';
import { CardGrid } from './CardGrid';
import { FilterPanel } from './FilterPanel';
import type { AddToOption } from './AddToMenu';
import type { WantAddMode } from '../wantlists/AddToWantlist';
import type { BinderAddMode } from '../binders/AddToBinder';
import { isDialogOpen, isTextTarget } from '../../ui/keyboard';
import { CARD_SIZES, useCardSize, type CardSize } from '../../ui/useCardSize';
import { SEARCH_MAX_LENGTH } from '../../ui/search';

const PAGE_SIZE = 60;

const SORT_KEYS: readonly SortKey[] = ['name', 'cost', 'level', 'power', 'life', 'rarity', 'set'];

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
  /**
   * Menu "Adicionar em…" no detalhe da carta (só no editor de deck): outros
   * destinos além do botão principal, cada um com o motivo se estiver bloqueado.
   */
  readonly alternatives?: {
    readonly options: (card: CatalogCard) => readonly AddToOption[];
    readonly onAddTo: (card: CatalogCard, key: string) => void;
  };
  /** Arrastar a carta para uma zona do deck (atalho de mouse; opcional). */
  readonly drag?: {
    readonly start: (event: DragEvent, card: CatalogCard) => void;
    readonly end: () => void;
  };
}

interface CatalogBrowserProps {
  readonly deck?: DeckAddOptions | undefined;
  /** Formulário "Adicionar à wantlist" no detalhe da carta. */
  readonly want?: WantAddMode | undefined;
  /** Formulário "Adicionar ao Binder" no detalhe da carta. */
  readonly binder?: BinderAddMode | undefined;
  /** Layout para espaço reduzido (filtros sempre recolhíveis). */
  readonly compact?: boolean;
}

/** Tela de catálogo: aguarda os dados e então exibe busca, filtros e resultados. */
export function CatalogBrowser({ deck, want, binder, compact = false }: CatalogBrowserProps) {
  const { data, phase, message, reload } = useCatalogContext();
  const { m } = useI18n();

  if (!data) {
    return (
      <section className="panel" aria-busy={phase === 'loading'}>
        <h2>{phase === 'error' ? m.catalog.unavailable : m.catalog.loading}</h2>
        {phase === 'loading' && (
          // Ficha pautada se enchendo enquanto o catálogo chega (styles/catalog.css).
          <div className="ruled-loading" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((line) => (
              <span key={line} style={{ ['--line' as string]: line }} />
            ))}
          </div>
        )}
        {message && <p className="muted">{message}</p>}
        {phase === 'error' && (
          <button type="button" className="button" onClick={reload}>
            {m.common.retry}
          </button>
        )}
        {phase === 'error' && <ReportProblemButton />}
      </section>
    );
  }
  return <Browser data={data} deck={deck} want={want} binder={binder} compact={compact} />;
}

function Browser({
  data,
  deck,
  want,
  binder,
  compact,
}: {
  readonly data: CatalogData;
  readonly deck: DeckAddOptions | undefined;
  readonly want: WantAddMode | undefined;
  readonly binder: BinderAddMode | undefined;
  readonly compact: boolean;
}) {
  const [query, setQuery] = useState<CardQuery>(EMPTY_QUERY);
  const [sort, setSort] = useState<CardSort>(DEFAULT_SORT);
  const [limit, setLimit] = useState(PAGE_SIZE);
  // Carta aberta no detalhe e a edição exibida na grade (com filtro de coleção/raridade).
  const [selected, setSelected] = useState<CardSearchResult | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cardSize, setCardSize] = useCardSize();
  const { m, number } = useI18n();
  const t = m.catalog;

  // Mantém a digitação fluida: a filtragem usa o valor "adiado" da consulta.
  const deferredQuery = useDeferredValue(query);
  // Sem resultado exato, tenta tolerando erros de digitação no nome (core/catalog/search.ts).
  const { results, approximate } = useMemo(
    () => searchCatalogTolerant(data.index, deferredQuery, sort),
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

  // "/" leva à busca (como em muitos sites), fora de campos de texto e de diálogos.
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const input = searchInput.current;
      // Oculta (ex.: aba do deck no celular): o atalho não faz nada.
      if (!input || input.offsetParent === null) return;
      if (isTextTarget(event.target) || isDialogOpen()) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const toggleDirection = () =>
    setSort((s) => ({ ...s, direction: s.direction === 'asc' ? 'desc' : 'asc' }));

  return (
    <div className={`catalog-browser${compact ? ' catalog-browser--compact' : ''}`}>
      <div className="catalog-toolbar" role="search">
        <label className="field field--grow">
          <span className="visually-hidden">{t.searchLabel}</span>
          <input
            ref={searchInput}
            type="search"
            placeholder={t.searchPlaceholder}
            value={query.text}
            maxLength={SEARCH_MAX_LENGTH}
            onChange={(e) => updateQuery({ text: e.target.value })}
            onKeyDown={(e) => {
              // Esc limpa a busca (nem todo navegador faz isso em type="search").
              if (e.key === 'Escape' && query.text !== '') {
                e.preventDefault();
                updateQuery({ text: '' });
              }
            }}
            aria-keyshortcuts="/"
            title={t.searchShortcut}
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className="search-shortcut" aria-hidden="true">
            /
          </kbd>
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={query.searchEffect}
            onChange={(e) => updateQuery({ searchEffect: e.target.checked })}
          />
          {t.searchText}
        </label>
        <label className="field">
          <span className="visually-hidden">{t.sortBy}</span>
          <select
            value={sort.key}
            onChange={(e) => {
              setSort((s) => ({ ...s, key: e.target.value as SortKey }));
              setLimit(PAGE_SIZE);
            }}
          >
            {SORT_KEYS.map((key) => (
              <option key={key} value={key}>
                {t.sortOption(t.sorts[key])}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button button--secondary"
          aria-label={sort.direction === 'asc' ? t.ascending : t.descending}
          title={t.invertOrder}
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
          {t.filtersButton(activeFilters)}
        </button>
      </div>

      <div className="catalog-layout" data-filters-open={filtersOpen}>
        <aside className="catalog-filters" aria-label={t.filters}>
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
              {t.results(number(results.length), results.length)}
            </h2>
            {approximate && (
              <p className="results-header__approximate muted small" role="status">
                {t.approximate(deferredQuery.text.trim())}
              </p>
            )}
            <div className="results-header__end">
              {(activeFilters > 0 || query.text !== '') && (
                <button
                  type="button"
                  className="button button--ghost button--compact"
                  onClick={clearAll}
                >
                  {t.clearAll}
                </button>
              )}
              {/* Tamanho das cartas junto da contagem: a barra de busca fica numa linha a menos. */}
              <label className="field card-size-select">
                <span className="visually-hidden">{t.cardSize}</span>
                <select
                  value={cardSize}
                  title={t.cardSize}
                  onChange={(e) => setCardSize(e.target.value as CardSize)}
                >
                  {CARD_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {t.cardSizes[size]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {results.length === 0 ? (
            <div className="empty-state">
              <p>
                {activeFilters === 0 && query.text.trim() !== ''
                  ? t.emptyText(query.text.trim(), query.searchEffect)
                  : t.empty}
              </p>
            </div>
          ) : (
            <CardGrid
              results={results}
              limit={limit}
              imageBaseUrl={data.imageBaseUrl}
              onShowMore={showMore}
              onSelect={(result, source) => openWithCardMorph(source, () => setSelected(result))}
              deck={deck}
              size={cardSize}
            />
          )}
        </section>
      </div>

      <CardDetailDialog
        card={selected?.card ?? null}
        initialEditionId={selected?.edition?.id ?? null}
        data={data}
        deck={deck}
        want={want}
        binder={binder}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
