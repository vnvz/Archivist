import type { CatalogCard } from './card';
import type { ZoneId } from './zones';

/**
 * Ordem de exibição das cartas dentro de cada zona do deck. É apresentação,
 * não regra de jogo: só usa campos do catálogo (elementos, custo, classes,
 * velocidade, nível) e sempre termina no nome, para ser determinística.
 *
 * - Material Deck: Champions primeiro, por nível (Spirit = nível 0, depois
 *   1, 2, 3…); depois as demais cartas por elemento > classe > custo.
 * - Demais zonas (Main, Sideboard, Maybeboard, Tokens, Pantheon):
 *   elemento > custo > classe > velocidade (Slow, Fast, sem velocidade).
 * - Cartas ausentes do catálogo vão para o fim, por nome.
 */
export interface OrderableCard {
  readonly name: string;
  readonly card: CatalogCard | null | undefined;
}

/** Elementos básicos primeiro, na ordem habitual; os avançados depois, em ordem alfabética. */
const BASIC_ELEMENTS = ['NORM', 'FIRE', 'WATER', 'WIND'];

const collator = new Intl.Collator('en', { sensitivity: 'base' });

function elementRank(element: string): number {
  const i = BASIC_ELEMENTS.indexOf(element);
  return i === -1 ? BASIC_ELEMENTS.length : i;
}

/**
 * Elemento que agrupa a carta. Numa carta com vários elementos, Norm é
 * ignorado (ex.: Exalted/Norm fica com as Exalted); entre os restantes, vale o
 * de menor posição na ordem.
 */
function primaryElement(card: CatalogCard): string | null {
  const own = card.elements.filter((e) => e !== 'NORM');
  const pool = own.length > 0 ? own : card.elements;
  return [...pool].sort((a, b) => elementRank(a) - elementRank(b) || a.localeCompare(b))[0] ?? null;
}

function compareElement(a: CatalogCard, b: CatalogCard): number {
  const ea = primaryElement(a);
  const eb = primaryElement(b);
  if (ea === null || eb === null) return ea === eb ? 0 : ea === null ? 1 : -1;
  return (
    elementRank(ea) - elementRank(eb) ||
    ea.localeCompare(eb) ||
    // Elemento único antes de combinações com o mesmo elemento principal.
    a.elements.length - b.elements.length ||
    a.elements.join('/').localeCompare(b.elements.join('/'))
  );
}

/** Custo numérico crescente; X depois dos números; sem custo por último. */
function costKey(card: CatalogCard): number {
  const value = card.cost?.value;
  if (typeof value === 'number') return value;
  return value === 'X' ? 1000 : 2000;
}

function compareCost(a: CatalogCard, b: CatalogCard): number {
  return costKey(a) - costKey(b);
}

/** Por classe (Tamer, Warrior…); cartas sem classe vão depois das que têm. */
function compareClass(a: CatalogCard, b: CatalogCard): number {
  const ca = [...a.classes].sort().join('/');
  const cb = [...b.classes].sort().join('/');
  if (ca === '' || cb === '') return ca === cb ? 0 : ca === '' ? 1 : -1;
  return ca.localeCompare(cb);
}

const SPEED_RANK = { slow: 0, fast: 1 } as const;

function compareSpeed(a: CatalogCard, b: CatalogCard): number {
  const sa = a.speed ? SPEED_RANK[a.speed] : 2;
  const sb = b.speed ? SPEED_RANK[b.speed] : 2;
  return sa - sb;
}

const isChampion = (card: CatalogCard) => card.types.includes('CHAMPION');

/** Champions primeiro, por nível crescente (Spirit = 0); sem nível ao fim dos Champions. */
function compareChampionFirst(a: CatalogCard, b: CatalogCard): number {
  const ca = isChampion(a);
  const cb = isChampion(b);
  if (ca !== cb) return ca ? -1 : 1;
  if (!ca) return 0;
  return (a.level ?? 99) - (b.level ?? 99);
}

type CardComparator = (a: CatalogCard, b: CatalogCard) => number;

const MATERIAL_ORDER: readonly CardComparator[] = [
  compareChampionFirst,
  compareElement,
  compareClass,
  compareCost,
];

const DEFAULT_ORDER: readonly CardComparator[] = [
  compareElement,
  compareCost,
  compareClass,
  compareSpeed,
];

/** Comparador da ordem de exibição para uma zona (usar com `Array.prototype.sort`). */
export function compareCardsInZone(zone: ZoneId): (a: OrderableCard, b: OrderableCard) => number {
  const order = zone === 'material' ? MATERIAL_ORDER : DEFAULT_ORDER;
  return (a, b) => {
    const ca = a.card ?? null;
    const cb = b.card ?? null;
    if (ca && cb) {
      for (const compare of order) {
        const result = compare(ca, cb);
        if (result !== 0) return result;
      }
    } else if (ca || cb) {
      return ca ? -1 : 1;
    }
    return collator.compare(a.name, b.name) || (ca?.id ?? '').localeCompare(cb?.id ?? '');
  };
}
