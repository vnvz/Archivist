import { describe, expect, it } from 'bun:test';
import { createDeck } from '../domain/deck';
import { addCard } from '../domain/deck-ops';
import { shuffledMainDeck } from './sample-hand';

/** Sequência fixa em [0, 1), repetida. */
function fixedRng(values: readonly number[]) {
  let i = 0;
  return () => values[i++ % values.length]!;
}

let deck = createDeck({ id: 'd', name: 'd', format: 'STANDARD', now: '2026-11-24T00:00:00Z' });
deck = addCard(deck, 'main', { cardId: 'aaaaaaaaaa', name: 'A' }, 3);
deck = addCard(deck, 'main', { cardId: 'bbbbbbbbbb', name: 'B' }, 2);
deck = addCard(deck, 'sideboard', { cardId: 'cccccccccc', name: 'C' }, 4);
deck = addCard(deck, 'material', { cardId: 'dddddddddd', name: 'D' });

describe('shuffledMainDeck', () => {
  it('expande as quantidades e usa só o Main Deck', () => {
    const order = shuffledMainDeck(deck, Math.random);
    expect(order).toHaveLength(5);
    expect(order.filter((id) => id === 'aaaaaaaaaa')).toHaveLength(3);
    expect(order.filter((id) => id === 'bbbbbbbbbb')).toHaveLength(2);
  });

  it('Rng fixo dá ordem determinística', () => {
    const a = shuffledMainDeck(deck, fixedRng([0.1, 0.7, 0.3, 0.9]));
    const b = shuffledMainDeck(deck, fixedRng([0.1, 0.7, 0.3, 0.9]));
    expect(a).toEqual(b);
    // rng sempre ~1: Fisher–Yates troca cada posição com ela mesma (ordem original).
    expect(shuffledMainDeck(deck, () => 0.999999)).toEqual([
      'aaaaaaaaaa',
      'aaaaaaaaaa',
      'aaaaaaaaaa',
      'bbbbbbbbbb',
      'bbbbbbbbbb',
    ]);
  });

  it('Main Deck vazio: lista vazia', () => {
    const empty = createDeck({
      id: 'e',
      name: 'e',
      format: 'STANDARD',
      now: '2026-11-24T00:00:00Z',
    });
    expect(shuffledMainDeck(empty, Math.random)).toEqual([]);
  });
});
