import type { CatalogFacets } from '../catalog/facets';
import type { CardCost, CardEdition } from './card';
import { compareCardsInZone, type OrderableCard } from './card-order';
import type { ZoneId } from './zones';

/**
 * Agrupar e ordenar as cartas de uma zona do deck (spec 05,
 * docs/ARCHITECTURE.md §5.17). É só apresentação: não muda o deck nem as
 * exportações. Usa apenas campos do catálogo e a edição exibida de cada
 * entrada; dados ausentes vão para grupos próprios, ao fim, sem palpites.
 *
 * - Cartas com vários tipos/elementos/classes ficam no grupo da combinação
 *   exata (decisão do usuário, 2026-11-24): cada carta aparece uma vez e as
 *   contagens dos grupos somam o total da zona.
 * - A ordem dos grupos segue as listas oficiais (`/option/search`, via
 *   facetas); os rótulos ficam para a interface, a partir de `GroupLabel`.
 */

export type GroupBy = 'none' | 'type' | 'cost' | 'element' | 'class' | 'rarity' | 'set';
export type SortBy = 'default' | 'name' | 'cost' | 'quantity' | 'rarity' | 'set';

export const GROUP_BY_OPTIONS: readonly GroupBy[] = [
  'none',
  'type',
  'cost',
  'element',
  'class',
  'rarity',
  'set',
];
export const SORT_BY_OPTIONS: readonly SortBy[] = [
  'default',
  'name',
  'cost',
  'quantity',
  'rarity',
  'set',
];

/** Uma entrada já resolvida contra o catálogo (carta e edição exibida). */
export interface GroupableEntry extends OrderableCard {
  readonly cardId: string;
  readonly quantity: number;
  /** Edição exibida (a escolhida no deck ou a padrão); `null` fora do catálogo. */
  readonly edition: CardEdition | null | undefined;
}

/** Dados do título do grupo; a interface monta o texto traduzido. */
export type GroupLabel =
  /** Sem agrupamento: um único grupo com a zona inteira. */
  | { readonly kind: 'all' }
  | { readonly kind: 'type' | 'element' | 'class'; readonly values: readonly string[] }
  | { readonly kind: 'cost'; readonly cost: CardCost }
  | { readonly kind: 'rarity'; readonly rarity: number }
  | { readonly kind: 'set'; readonly prefix: string; readonly name: string }
  /** A carta está no catálogo, mas não tem o atributo (ex.: sem custo, sem elemento). */
  | { readonly kind: 'none'; readonly of: 'type' | 'element' | 'class' | 'cost' }
  /** Sem informação: carta fora do catálogo ou sem edição. */
  | { readonly kind: 'unknown' };

export interface EntryGroup<T> {
  /** Estável, para chaves do React e testes. */
  readonly key: string;
  readonly label: GroupLabel;
  readonly entries: readonly T[];
  /** Soma das cópias do grupo. */
  readonly copies: number;
}

export interface GroupingOptions {
  /** Zona das entradas: a ordenação "Padrão" é a da zona (`compareCardsInZone`). */
  readonly zone: ZoneId;
  /** Ordem oficial dos valores de tipo, elemento e classe. */
  readonly facets: Pick<CatalogFacets, 'types' | 'elements' | 'classes'>;
}

type Rank = readonly (number | string)[];

interface GroupInfo {
  readonly key: string;
  readonly label: GroupLabel;
  readonly rank: Rank;
}

/** Faixas de ordem: grupos com valor, depois "sem o atributo", depois "sem informação". */
const TIER_VALUE = 0;
const TIER_NONE = 1;
const TIER_UNKNOWN = 2;

const UNKNOWN: GroupInfo = { key: 'unknown', label: { kind: 'unknown' }, rank: [TIER_UNKNOWN] };
const ALL: GroupInfo = { key: 'all', label: { kind: 'all' }, rank: [TIER_VALUE] };

const collator = new Intl.Collator('en', { sensitivity: 'base' });

function compareRank(a: Rank, b: Rank): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x) < String(y) ? -1 : 1;
  }
  return a.length - b.length;
}

/** Posição de um valor na lista oficial; fora dela, depois de todos. */
function indexIn(order: readonly { readonly value: string }[], value: string): number {
  const i = order.findIndex((option) => option.value === value);
  return i === -1 ? order.length : i;
}

function combinationGroup(
  kind: 'type' | 'element' | 'class',
  values: readonly string[],
  order: readonly { readonly value: string }[],
): GroupInfo {
  if (values.length === 0)
    return { key: `none-${kind}`, label: { kind: 'none', of: kind }, rank: [TIER_NONE] };
  const sorted = [...new Set(values)].sort(
    (a, b) => indexIn(order, a) - indexIn(order, b) || (a < b ? -1 : a > b ? 1 : 0),
  );
  const positions = sorted.flatMap((value) => [indexIn(order, value), value]);
  // Elementos: os simples antes das combinações (ex.: Fire, Wind, depois Fire / Wind).
  const combo = kind === 'element' ? [sorted.length > 1 ? 1 : 0] : [];
  return {
    key: `${kind}:${sorted.join('/')}`,
    label: { kind, values: sorted },
    rank: [TIER_VALUE, ...combo, ...positions],
  };
}

/** Reserva, memória e aria, nesta ordem; valor crescente; X depois dos números. */
const COST_KIND_ORDER: Readonly<Record<CardCost['kind'], number>> = {
  reserve: 0,
  memory: 1,
  aria: 2,
};

function costRank(cost: CardCost): Rank {
  return [COST_KIND_ORDER[cost.kind], cost.value === 'X' ? Number.POSITIVE_INFINITY : cost.value];
}

/** Data de lançamento crescente (sem data por último), depois o prefixo. */
function setRank(edition: CardEdition): Rank {
  const date = edition.set.releaseDate;
  return [date ? 0 : 1, date ?? '', edition.set.prefix];
}

function groupOf(entry: GroupableEntry, groupBy: GroupBy, options: GroupingOptions): GroupInfo {
  if (groupBy === 'none') return ALL;
  const card = entry.card;
  if (!card) return UNKNOWN;
  switch (groupBy) {
    case 'type':
      return combinationGroup('type', card.types, options.facets.types);
    case 'element':
      return combinationGroup('element', card.elements, options.facets.elements);
    case 'class':
      return combinationGroup('class', card.classes, options.facets.classes);
    case 'cost':
      return card.cost
        ? {
            key: `cost:${card.cost.kind}:${card.cost.value}`,
            label: { kind: 'cost', cost: card.cost },
            rank: [TIER_VALUE, ...costRank(card.cost)],
          }
        : { key: 'none-cost', label: { kind: 'none', of: 'cost' }, rank: [TIER_NONE] };
    case 'rarity':
      return entry.edition
        ? {
            key: `rarity:${entry.edition.rarity}`,
            label: { kind: 'rarity', rarity: entry.edition.rarity },
            rank: [TIER_VALUE, entry.edition.rarity],
          }
        : UNKNOWN;
    case 'set':
      return entry.edition
        ? {
            key: `set:${entry.edition.set.prefix}`,
            label: {
              kind: 'set',
              prefix: entry.edition.set.prefix,
              name: entry.edition.set.name,
            },
            rank: [TIER_VALUE, ...setRank(entry.edition)],
          }
        : UNKNOWN;
  }
}

/** Valor do critério de ordenação; `null` = sem o dado (vai depois dos que têm). */
function sortValue(entry: GroupableEntry, sortBy: SortBy): Rank | null {
  switch (sortBy) {
    case 'cost':
      // Valor antes do tipo de custo: 2 de reserva junto de 2 de memória.
      return entry.card?.cost ? [...costRank(entry.card.cost)].reverse() : null;
    case 'quantity':
      // Mais cópias primeiro.
      return [-entry.quantity];
    case 'rarity':
      return entry.edition ? [entry.edition.rarity] : null;
    case 'set':
      return entry.edition
        ? [...setRank(entry.edition), collectorValue(entry.edition.collectorNumber)]
        : null;
    default:
      return [];
  }
}

function collectorValue(collectorNumber: string): number {
  const value = Number.parseInt(collectorNumber, 10);
  return Number.isNaN(value) ? Number.POSITIVE_INFINITY : value;
}

/** Comparador das entradas dentro de um grupo: critério, depois nome e `cardId`. */
export function compareGroupedEntries(
  sortBy: SortBy,
  zone: ZoneId,
): (a: GroupableEntry, b: GroupableEntry) => number {
  const byName = (a: GroupableEntry, b: GroupableEntry) =>
    collator.compare(a.name, b.name) || (a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0);
  if (sortBy === 'default') {
    const zoneOrder = compareCardsInZone(zone);
    return (a, b) => zoneOrder(a, b) || byName(a, b);
  }
  return (a, b) => {
    const va = sortValue(a, sortBy);
    const vb = sortValue(b, sortBy);
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1;
    } else {
      const result = compareRank(va, vb);
      if (result !== 0) return result;
    }
    return byName(a, b);
  };
}

/**
 * Separa as entradas de uma zona em grupos ordenados, cada um com as entradas
 * já ordenadas. Sem agrupamento (`'none'`), devolve um único grupo (vazio se
 * não houver entradas, nenhum grupo).
 */
export function groupEntries<T extends GroupableEntry>(
  entries: readonly T[],
  groupBy: GroupBy,
  sortBy: SortBy,
  options: GroupingOptions,
): EntryGroup<T>[] {
  const groups = new Map<string, { info: GroupInfo; entries: T[] }>();
  for (const entry of entries) {
    const info = groupOf(entry, groupBy, options);
    const group = groups.get(info.key);
    if (group) group.entries.push(entry);
    else groups.set(info.key, { info, entries: [entry] });
  }
  const compare = compareGroupedEntries(sortBy, options.zone);
  return [...groups.values()]
    .sort((a, b) => compareRank(a.info.rank, b.info.rank))
    .map(({ info, entries: members }) => ({
      key: info.key,
      label: info.label,
      entries: members.sort(compare),
      copies: members.reduce((sum, entry) => sum + entry.quantity, 0),
    }));
}

/** Leitura defensiva de uma preferência salva: valores desconhecidos voltam ao padrão. */
export function parseListOrganization(value: unknown): {
  readonly groupBy: GroupBy;
  readonly sortBy: SortBy;
} {
  const record =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const groupBy = GROUP_BY_OPTIONS.find((option) => option === record['groupBy']) ?? 'none';
  const sortBy = SORT_BY_OPTIONS.find((option) => option === record['sortBy']) ?? 'default';
  return { groupBy, sortBy };
}
