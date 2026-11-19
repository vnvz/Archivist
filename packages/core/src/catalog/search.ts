import {
  getDefaultEdition,
  getFormatLimit,
  resolveDisplayEdition,
  type CardEdition,
  type CatalogCard,
  type FormatId,
} from '../domain/card';

/**
 * Busca, filtros e ordenação do catálogo, executados em memória sobre o
 * snapshot (~2,5 mil cartas). Funções puras, sem dependência de UI.
 *
 * Semântica dos filtros: dentro de um mesmo grupo os valores são combinados
 * com OU (ex.: elemento FIRE ou WATER); grupos diferentes, com E. É a mesma
 * lógica padrão (`*_logic=OR`) da API oficial.
 *
 * Filtros de edição (coleção e raridade) valem para a MESMA edição: "SP2 +
 * raridade 2" só casa com uma carta que tenha uma edição SP2 de raridade 2.
 * A edição que representa a carta no resultado (arte, ordenação) é a padrão
 * * se ela casar; senão, `resolveDisplayEdition` (docs/ARCHITECTURE.md §3.1).
 */

/** Faixas de custo usadas no filtro. `7+` agrupa custos numéricos ≥ 7. */
export const COST_BUCKETS = ['0', '1', '2', '3', '4', '5', '6', '7+', 'X'] as const;
export type CostBucket = (typeof COST_BUCKETS)[number];

export type CostKindFilter = 'any' | 'memory' | 'reserve';

export interface CardQuery {
  /** Texto livre; todas as palavras precisam aparecer (no nome ou, se ativado, no efeito). */
  readonly text: string;
  readonly searchEffect: boolean;
  readonly types: readonly string[];
  readonly elements: readonly string[];
  readonly classes: readonly string[];
  readonly costKind: CostKindFilter;
  readonly costs: readonly CostBucket[];
  /** Raridades numéricas oficiais (filtro de edição: ver `setPrefix`). */
  readonly rarities: readonly number[];
  /**
   * Prefixo do set. Com raridades, casa só se UMA MESMA edição for do set e
   * de uma das raridades.
   */
  readonly setPrefix: string | null;
  /** Oculta cartas com `legality[formato].limit === 0` (banidas) nesse formato. */
  readonly hideBannedIn: FormatId | null;
}

export const EMPTY_QUERY: CardQuery = {
  text: '',
  searchEffect: false,
  types: [],
  elements: [],
  classes: [],
  costKind: 'any',
  costs: [],
  rarities: [],
  setPrefix: null,
  hideBannedIn: null,
};

/** Quantidade de filtros ativos (texto não conta). */
export function countActiveFilters(query: CardQuery): number {
  return (
    query.types.length +
    query.elements.length +
    query.classes.length +
    query.costs.length +
    query.rarities.length +
    (query.costKind === 'any' ? 0 : 1) +
    (query.setPrefix === null ? 0 : 1) +
    (query.hideBannedIn === null ? 0 : 1)
  );
}

export type SortKey = 'name' | 'cost' | 'level' | 'power' | 'life' | 'rarity' | 'set';

export interface CardSort {
  readonly key: SortKey;
  readonly direction: 'asc' | 'desc';
}

export const DEFAULT_SORT: CardSort = { key: 'name', direction: 'asc' };

/**
 * Normaliza texto para busca: minúsculas, sem acentos, apóstrofos e aspas
 * tipográficas unificados e espaços colapsados.
 */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Carta com campos pré-calculados para filtrar e ordenar sem retrabalho. */
export interface IndexedCard {
  readonly card: CatalogCard;
  readonly name: string;
  readonly effect: string;
  /** Raridades e sets de todas as edições: descartam rápido quem não tem nenhuma edição pedida. */
  readonly rarities: ReadonlySet<number>;
  readonly setPrefixes: ReadonlySet<string>;
  readonly costBucket: CostBucket | null;
  /** Edição padrão (`getDefaultEdition`), exibida quando não há filtro de edição. */
  readonly defaultEdition: CardEdition | null;
}

/** Carta encontrada e a edição que a representa (arte, ordenação por coleção e raridade). */
export interface CardSearchResult {
  readonly card: CatalogCard;
  readonly edition: CardEdition | null;
}

export type CardIndex = readonly IndexedCard[];

export function costBucketOf(card: CatalogCard): CostBucket | null {
  if (!card.cost) return null;
  if (card.cost.value === 'X') return 'X';
  return card.cost.value >= 7 ? '7+' : (String(card.cost.value) as CostBucket);
}

export function buildCardIndex(cards: readonly CatalogCard[]): CardIndex {
  return cards.map((card) => ({
    card,
    name: normalizeText(card.name),
    effect: normalizeText(card.effectText ?? ''),
    rarities: new Set(card.editions.map((e) => e.rarity)),
    setPrefixes: new Set(card.editions.map((e) => e.set.prefix)),
    costBucket: costBucketOf(card),
    defaultEdition: getDefaultEdition(card),
  }));
}

/** Verdadeiro se nenhum valor foi pedido ou se algum valor pedido está presente. */
function anyOf<T>(wanted: readonly T[], has: (value: T) => boolean): boolean {
  return wanted.length === 0 || wanted.some(has);
}

/** Há filtro que depende da edição (coleção ou raridade)? */
export function hasEditionFilter(query: CardQuery): boolean {
  return query.setPrefix !== null || query.rarities.length > 0;
}

/** A edição atende, ao mesmo tempo, a todos os filtros de edição da busca? */
export function editionMatchesQuery(edition: CardEdition, query: CardQuery): boolean {
  return (
    (query.setPrefix === null || edition.set.prefix === query.setPrefix) &&
    (query.rarities.length === 0 || query.rarities.includes(edition.rarity))
  );
}

/**
 * Edição que representa a carta nesta busca, ou `null` se nenhuma edição
 * atende aos filtros de edição (então a carta fica fora). Sem filtro de
 * edição, a edição padrão.
 */
export function displayEditionFor(entry: IndexedCard, query: CardQuery): CardEdition | null {
  if (!hasEditionFilter(query)) return entry.defaultEdition;
  return resolveDisplayEdition(entry.card, (edition) => editionMatchesQuery(edition, query));
}

/** Filtros que não dependem da combinação na mesma edição (texto, tipo, custo…). */
export function matchesQuery(
  entry: IndexedCard,
  query: CardQuery,
  tokens: readonly string[],
): boolean {
  const { card } = entry;
  if (tokens.length > 0) {
    const haystack = query.searchEffect ? `${entry.name}\n${entry.effect}` : entry.name;
    if (!tokens.every((token) => haystack.includes(token))) return false;
  }
  if (!anyOf(query.types, (t) => card.types.includes(t))) return false;
  if (!anyOf(query.elements, (e) => card.elements.includes(e))) return false;
  if (!anyOf(query.classes, (c) => card.classes.includes(c))) return false;
  if (query.costKind !== 'any' && card.cost?.kind !== query.costKind) return false;
  if (!anyOf(query.costs, (c) => entry.costBucket === c)) return false;
  // Descarte rápido; a combinação na mesma edição é conferida em `displayEditionFor`.
  if (!anyOf(query.rarities, (r) => entry.rarities.has(r))) return false;
  if (query.setPrefix !== null && !entry.setPrefixes.has(query.setPrefix)) return false;
  if (query.hideBannedIn !== null && getFormatLimit(card, query.hideBannedIn) === 0) return false;
  return true;
}

type SortValue = number | string | null;

/** Valor de ordenação; coleção, número e raridade vêm da edição exibida. */
function sortValue(entry: IndexedCard, edition: CardEdition | null, key: SortKey): SortValue {
  const { card } = entry;
  switch (key) {
    case 'name':
      return entry.name;
    case 'cost':
      // Custo X depois de todos os numéricos; sem custo fica no fim (null).
      if (!card.cost) return null;
      return card.cost.value === 'X' ? Number.MAX_SAFE_INTEGER : card.cost.value;
    case 'level':
      return card.level;
    case 'power':
      return card.power;
    case 'life':
      return card.life;
    case 'rarity':
      return edition?.rarity ?? null;
    case 'set': {
      const date = edition?.set.releaseDate ?? null;
      return date === null ? null : `${date}|${edition?.collectorNumber ?? ''}`;
    }
  }
}

function compareValues(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'en');
}

/**
 * Filtra e ordena, com a edição que representa cada carta. Valores ausentes
 * (ex.: carta sem nível) ficam sempre no fim, em qualquer direção; empates são
 * desfeitos por nome e depois por ID.
 */
export function searchCatalog(
  index: CardIndex,
  query: CardQuery,
  sort: CardSort = DEFAULT_SORT,
): CardSearchResult[] {
  const text = normalizeText(query.text);
  const tokens = text === '' ? [] : text.split(' ');
  const direction = sort.direction === 'asc' ? 1 : -1;
  const editionFilter = hasEditionFilter(query);

  const found: { entry: IndexedCard; edition: CardEdition | null; value: SortValue }[] = [];
  for (const entry of index) {
    if (!matchesQuery(entry, query, tokens)) continue;
    const edition = displayEditionFor(entry, query);
    if (editionFilter && edition === null) continue;
    found.push({ entry, edition, value: sortValue(entry, edition, sort.key) });
  }

  return found
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        if (a.value !== b.value) return a.value === null ? 1 : -1;
      } else {
        const primary = compareValues(a.value, b.value) * direction;
        if (primary !== 0) return primary;
      }
      const byName = a.entry.name.localeCompare(b.entry.name, 'en');
      return byName || a.entry.card.id.localeCompare(b.entry.card.id);
    })
    .map(({ entry, edition }) => ({ card: entry.card, edition }));
}

/** Como `searchCatalog`, só com as cartas. */
export function searchCards(
  index: CardIndex,
  query: CardQuery,
  sort: CardSort = DEFAULT_SORT,
): CatalogCard[] {
  return searchCatalog(index, query, sort).map((result) => result.card);
}
