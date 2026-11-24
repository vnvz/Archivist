import type { CardId } from '../domain/card';
import type { Deck } from '../domain/deck';

/** Fonte de aleatoriedade em [0, 1), injetável (testes usam uma sequência fixa). */
export type Rng = () => number;

/**
 * Main Deck embaralhado (Mão de exemplo, spec 01): uma posição por cópia,
 * Fisher–Yates com o `rng` dado. Só o Main Deck; as demais zonas não entram.
 */
export function shuffledMainDeck(deck: Deck, rng: Rng): CardId[] {
  const cards = deck.zones.main.flatMap((entry) =>
    Array.from({ length: entry.quantity }, () => entry.cardId),
  );
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
  return cards;
}
