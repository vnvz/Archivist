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
 *
 * Texto livre: cada palavra precisa aparecer no nome (trecho de palavra; no
 * efeito também, se `searchEffect`) OU ser uma palavra inteira de um tipo,
 * classe ou subtipo da carta (ex.: `ally`, `guardian`, `spell`). Os valores
 * vêm da API em inglês, então a busca por tipo é em inglês em qualquer idioma.
 */

/** Faixas de custo usadas no filtro. `7+` agrupa custos numéricos ≥ 7. */
export const COST_BUCKETS = ['0', '1', '2', '3', '4', '5', '6', '7+', 'X'] as const;
export type CostBucket = (typeof COST_BUCKETS)[number];

export type CostKindFilter = 'any' | 'memory' | 'reserve';

export interface CardQuery {
  /**
   * Texto livre; cada palavra precisa aparecer no nome (ou, se ativado, no
   * efeito) ou ser uma palavra inteira de tipo, classe ou subtipo.
   */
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
  /** Palavras de tipos, classes e subtipos (`GREATER BOON` → `greater`, `boon`). */
  readonly tags: ReadonlySet<string>;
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
    tags: new Set(
      [...card.types, ...card.classes, ...card.subtypes].flatMap((value) =>
        normalizeText(value).split(' '),
      ),
    ),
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

/**
 * Como o texto casa com a carta: `name` = todas as palavras no nome (ou no
 * efeito, se ativado), inclusive sem texto; `tags` = alguma palavra só casou
 * como tipo/classe/subtipo (palavra inteira); `null` = não casa.
 */
export function textMatch(
  entry: IndexedCard,
  query: CardQuery,
  tokens: readonly string[],
): 'name' | 'tags' | null {
  const haystack = query.searchEffect ? `${entry.name}\n${entry.effect}` : entry.name;
  let byTag = false;
  for (const token of tokens) {
    if (haystack.includes(token)) continue;
    if (!entry.tags.has(token)) return null;
    byTag = true;
  }
  return byTag ? 'tags' : 'name';
}

/** Filtros que não dependem da combinação na mesma edição (texto, tipo, custo…). */
export function matchesQuery(
  entry: IndexedCard,
  query: CardQuery,
  tokens: readonly string[],
): boolean {
  return textMatch(entry, query, tokens) !== null && matchesFilters(entry, query);
}

/** Filtros sem o texto livre. */
function matchesFilters(entry: IndexedCard, query: CardQuery): boolean {
  const { card } = entry;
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
 * desfeitos por nome e depois por ID. Na ordenação padrão (`DEFAULT_SORT`),
 * cartas cujo nome casa com o texto vêm antes das que casam só por
 * tipo/classe/subtipo; outra ordenação escolhida é respeitada como está.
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

  const nameFirst = sort.key === DEFAULT_SORT.key && sort.direction === DEFAULT_SORT.direction;

  const found: {
    entry: IndexedCard;
    edition: CardEdition | null;
    value: SortValue;
    rank: number;
  }[] = [];
  for (const entry of index) {
    const match = textMatch(entry, query, tokens);
    if (match === null || !matchesFilters(entry, query)) continue;
    const edition = displayEditionFor(entry, query);
    if (editionFilter && edition === null) continue;
    const rank = nameFirst && match === 'tags' ? 1 : 0;
    found.push({ entry, edition, value: sortValue(entry, edition, sort.key), rank });
  }

  return found
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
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
