import type { CardId, CatalogCard } from '../domain/card';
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
}

const CURVE_MAX = 7;

export function zoneStats(
  entries: readonly DeckEntry[],
  getCard: (id: CardId) => CatalogCard | undefined,
): ZoneStats {
  const curve = new Map<string, number>();
  const elements = new Map<string, number>();
  const types = new Map<string, number>();
  let total = 0;
  let unknown = 0;
  let costSum = 0;
  let costCount = 0;

  const bump = (map: Map<string, number>, key: string, n: number) =>
    map.set(key, (map.get(key) ?? 0) + n);

  for (const entry of entries) {
    const n = entry.quantity;
    total += n;
    const card = getCard(entry.cardId);
    if (!card) {
      unknown += n;
      continue;
    }
    if (card.cost) {
      const { value } = card.cost;
      if (value === 'X') bump(curve, 'X', n);
      else {
        bump(curve, value >= CURVE_MAX ? `${CURVE_MAX}+` : String(value), n);
        costSum += value * n;
        costCount += n;
      }
    }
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
  };
}
