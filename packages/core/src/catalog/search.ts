import { getDefaultEdition, getFormatLimit, type CatalogCard, type FormatId } from '../domain/card';

/**
 * Busca, filtros e ordenação do catálogo, executados em memória sobre o
 * snapshot (~2,5 mil cartas). Funções puras, sem dependência de UI.
 *
 * Semântica dos filtros: dentro de um mesmo grupo os valores são combinados
 * com OU (ex.: elemento FIRE ou WATER); grupos diferentes, com E. É a mesma
 * lógica padrão (`*_logic=OR`) da API oficial.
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
  /** Raridades numéricas oficiais; casa se alguma edição tiver a raridade. */
  readonly rarities: readonly number[];
  /** Prefixo do set; casa se alguma edição for desse set. */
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
  readonly rarities: ReadonlySet<number>;
  readonly setPrefixes: ReadonlySet<string>;
  readonly costBucket: CostBucket | null;
  /** Data de lançamento do set da edição padrão (ISO) ou `null`. */
  readonly releaseDate: string | null;
  readonly collectorNumber: string;
  readonly defaultRarity: number | null;
}

export type CardIndex = readonly IndexedCard[];

export function costBucketOf(card: CatalogCard): CostBucket | null {
  if (!card.cost) return null;
  if (card.cost.value === 'X') return 'X';
  return card.cost.value >= 7 ? '7+' : (String(card.cost.value) as CostBucket);
}

export function buildCardIndex(cards: readonly CatalogCard[]): CardIndex {
  return cards.map((card) => {
    const edition = getDefaultEdition(card);
    return {
      card,
      name: normalizeText(card.name),
      effect: normalizeText(card.effectText ?? ''),
      rarities: new Set(card.editions.map((e) => e.rarity)),
      setPrefixes: new Set(card.editions.map((e) => e.set.prefix)),
      costBucket: costBucketOf(card),
      releaseDate: edition?.set.releaseDate ?? null,
      collectorNumber: edition?.collectorNumber ?? '',
      defaultRarity: edition?.rarity ?? null,
    };
  });
}

/** Verdadeiro se nenhum valor foi pedido ou se algum valor pedido está presente. */
function anyOf<T>(wanted: readonly T[], has: (value: T) => boolean): boolean {
  return wanted.length === 0 || wanted.some(has);
}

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
  if (!anyOf(query.rarities, (r) => entry.rarities.has(r))) return false;
  if (query.setPrefix !== null && !entry.setPrefixes.has(query.setPrefix)) return false;
  if (query.hideBannedIn !== null && getFormatLimit(card, query.hideBannedIn) === 0) return false;
  return true;
}

type SortValue = number | string | null;

function sortValue(entry: IndexedCard, key: SortKey): SortValue {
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
      return entry.defaultRarity;
    case 'set':
      return entry.releaseDate === null ? null : `${entry.releaseDate}|${entry.collectorNumber}`;
  }
}

function compareValues(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'en');
}

/**
 * Filtra e ordena. Valores ausentes (ex.: carta sem nível) ficam sempre no
 * fim, em qualquer direção; empates são desfeitos por nome e depois por ID.
 */
export function searchCards(
  index: CardIndex,
  query: CardQuery,
  sort: CardSort = DEFAULT_SORT,
): CatalogCard[] {
  const text = normalizeText(query.text);
  const tokens = text === '' ? [] : text.split(' ');
  const direction = sort.direction === 'asc' ? 1 : -1;

  return index
    .filter((entry) => matchesQuery(entry, query, tokens))
    .map((entry) => ({ entry, value: sortValue(entry, sort.key) }))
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
    .map(({ entry }) => entry.card);
}
