import { getDefaultEdition, type CardCost, type CardId, type CatalogCard } from '../domain/card';
import type { DeckEntry } from '../domain/deck';

/**
 * Estatísticas de um conjunto de entradas (normalmente uma zona), contadas por
 * cópia. Só usa campos do catálogo; cartas fora do catálogo ficam em `unknown`
 * e não entram em nenhuma distribuição (o chamador informa isso ao usuário).
 */
export interface CountItem {
  readonly value: string;
  readonly count: number;
}

export interface CurveBucket {
  /** "0"…"6", "7+" ou "X". */
  readonly label: string;
  readonly count: number;
}

export interface ZoneStats {
  readonly total: number;
  /** Cópias de cartas ausentes do catálogo (fora das distribuições). */
  readonly unknown: number;
  /** Curva por custo impresso (memória ou reserva); cartas sem custo ficam fora. */
  readonly costCurve: readonly CurveBucket[];
  /** Média dos custos numéricos (X fora); `null` sem nenhum custo numérico. */
  readonly averageCost: number | null;
  /** Uma carta com vários elementos/tipos conta em cada um. */
  readonly elements: readonly CountItem[];
  readonly types: readonly CountItem[];
  /**
   * Raridade da edição escolhida em cada entrada (ou a padrão da carta), como
   * o número oficial em texto (`"1"` = Common…), em ordem crescente.
   */
  readonly rarities: readonly CountItem[];
  /** Cartas diferentes (entradas) e quantas têm 1, 2, 3… cópias, em ordem decrescente de cópias. */
  readonly distinct: number;
  readonly copies: readonly { readonly copies: number; readonly cards: number }[];
  /** Tipo de custo das cartas com custo: um só, misto ou nenhum. */
  readonly costKind: CardCost['kind'] | 'mixed' | null;
  readonly floatingMemory: FloatingMemoryCount;
}

const CURVE_MAX = 7;

export function zoneStats(
  entries: readonly DeckEntry[],
  getCard: (id: CardId) => CatalogCard | undefined,
): ZoneStats {
  const curve = new Map<string, number>();
  const elements = new Map<string, number>();
  const types = new Map<string, number>();
  const rarities = new Map<string, number>();
  const copies = new Map<number, number>();
  const costKinds = new Set<CardCost['kind']>();
  let total = 0;
  let unknown = 0;
  let costSum = 0;
  let costCount = 0;
  let floatingMemory: FloatingMemoryCount = { total: 0, conditional: 0 };

  const bump = (map: Map<string, number>, key: string, n: number) =>
    map.set(key, (map.get(key) ?? 0) + n);

  for (const entry of entries) {
    const n = entry.quantity;
    total += n;
    copies.set(n, (copies.get(n) ?? 0) + 1);
    const card = getCard(entry.cardId);
    if (!card) {
      unknown += n;
      continue;
    }
    const edition = card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card);
    if (edition) bump(rarities, String(edition.rarity), n);
    if (card.cost) {
      costKinds.add(card.cost.kind);
      const { value } = card.cost;
      if (value === 'X') bump(curve, 'X', n);
      else {
        bump(curve, value >= CURVE_MAX ? `${CURVE_MAX}+` : String(value), n);
        costSum += value * n;
        costCount += n;
      }
    }
    const fm = floatingMemoryKind(card);
    if (fm)
      floatingMemory = {
        total: floatingMemory.total + n,
        conditional: floatingMemory.conditional + (fm === 'conditional' ? n : 0),
      };
    for (const element of card.elements) bump(elements, element, n);
    for (const type of card.types) bump(types, type, n);
  }

  const labels = [
    ...Array.from({ length: CURVE_MAX }, (_, i) => String(i)),
    `${CURVE_MAX}+`,
    ...(curve.has('X') ? ['X'] : []),
  ];
  const sorted = (map: Map<string, number>) =>
    [...map.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));

  return {
    total,
    unknown,
    costCurve: labels.map((label) => ({ label, count: curve.get(label) ?? 0 })),
    averageCost: costCount > 0 ? costSum / costCount : null,
    elements: sorted(elements),
    types: sorted(types),
    rarities: [...rarities.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => Number(a.value) - Number(b.value)),
    distinct: entries.length,
    copies: [...copies.entries()]
      .map(([n, cards]) => ({ copies: n, cards }))
      .sort((a, b) => b.copies - a.copies),
    costKind: costKinds.size === 0 ? null : costKinds.size > 1 ? 'mixed' : [...costKinds][0]!,
    floatingMemory,
  };
}

export interface FloatingMemoryCount {
  /** Cópias com a palavra-chave Floating Memory no próprio texto. */
  readonly total: number;
  /**
   * Parte de `total` em que a palavra-chave vem depois de uma condição entre
   * colchetes (ex.: "[Class Bonus]", "[Level 2+]", "[Merlin Bonus]"). Não
   * avaliamos se a condição é cumprida: a definição oficial dessas condições
   * ainda não foi confirmada (docs/GAME-RULES.md §4).
   */
  readonly conditional: number;
}

/** Linha que concede Floating Memory à própria carta, com condições opcionais. */
const FLOATING_MEMORY_LINE = /^\s*((?:\[[^\]]+\]\s*)*)Floating Memory\b/i;

/**
 * Como a carta tem Floating Memory, lido do texto oficial (`effect_raw`):
 * `'always'`, `'conditional'` ou `null`. Frases como "a card with floating
 * memory" ou efeitos que concedem a palavra-chave a outras cartas não contam.
 */
export function floatingMemoryKind(card: CatalogCard): 'always' | 'conditional' | null {
  let kind: 'always' | 'conditional' | null = null;
  for (const line of (card.effectText ?? '').split('\n')) {
    const match = FLOATING_MEMORY_LINE.exec(line);
    if (!match) continue;
    if (!match[1]) return 'always';
    kind = 'conditional';
  }
  return kind;
}
