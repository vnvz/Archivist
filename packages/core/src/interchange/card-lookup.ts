import type { CatalogCard } from '../domain/card';
import type { CardLookup } from './types';

/**
 * Normaliza um nome de carta para comparação na importação: ignora maiúsculas
 * (o validador oficial aceita `4 slime eruption`), espaços repetidos e
 * apóstrofos tipográficos (comuns ao copiar de editores de texto).
 */
export function normalizeCardName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[’‘`´]/g, "'")
    .toLowerCase();
}

/** Distância de edição (Levenshtein), com corte antecipado acima de `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      current.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  return previous[b.length] ?? max + 1;
}

/** Busca de cartas em memória para importação (por id, nome exato e nomes parecidos). */
export function createCardLookup(cards: readonly CatalogCard[]): CardLookup {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const byName = new Map<string, CatalogCard[]>();
  for (const card of cards) {
    const key = normalizeCardName(card.name);
    const list = byName.get(key);
    if (list) list.push(card);
    else byName.set(key, [card]);
  }

  return {
    getById: (id) => byId.get(id),
    findByName: (name) => byName.get(normalizeCardName(name)) ?? [],
    suggest: (name, limit = 5) => {
      const target = normalizeCardName(name);
      if (target === '') return [];
      const max = Math.max(2, Math.floor(target.length / 4));
      const scored: { distance: number; cards: CatalogCard[] }[] = [];
      for (const [key, list] of byName) {
        const contains =
          Math.min(key.length, target.length) >= 4 &&
          (key.includes(target) || target.includes(key));
        const distance = contains ? Math.abs(key.length - target.length) / 100 : 0;
        const score = contains ? distance : editDistance(target, key, max);
        if (score <= max) scored.push({ distance: score, cards: list });
      }
      scored.sort((a, b) => a.distance - b.distance);
      return scored.flatMap((s) => s.cards).slice(0, limit);
    },
  };
}
