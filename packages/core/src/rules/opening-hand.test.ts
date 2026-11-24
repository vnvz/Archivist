import { describe, expect, it } from 'bun:test';
import spiritCards from '../../test/fixtures/spirit-cards.json';
import validationCards from '../../test/fixtures/validation-cards.json';
import type { CatalogCard } from '../domain/card';
import { createDeck } from '../domain/deck';
import { addCard } from '../domain/deck-ops';
import { isStartingChampion, openingDrawFor, startingChampions } from './opening-hand';

const spirits = spiritCards as unknown as CatalogCard[];
const byName = (name: string) => {
  const card = spirits.find((c) => c.name === name);
  if (!card) throw new Error(`fixture sem ${name}`);
  return card;
};
const withText = (effectText: string): CatalogCard => ({ ...byName('Spirit of Fire'), effectText });

describe('openingDrawFor (textos reais, snapshot 8cdc2dac0020330e)', () => {
  it('os quatro exemplos da spec', () => {
    expect(openingDrawFor(byName('Spirit of Fire'))).toEqual({
      kind: 'known',
      count: 7,
      destination: 'hand',
      glimpse: null,
    });
    expect(openingDrawFor(byName('Spirit of Fortuitous Fire'))).toEqual({
      kind: 'known',
      count: 7,
      destination: 'memory',
      glimpse: 7,
    });
    expect(openingDrawFor(byName('Spirit of Serene Fire'))).toEqual({
      kind: 'known',
      count: 6,
      destination: 'hand',
      glimpse: 6,
    });
    expect(openingDrawFor(byName('Fragmented Spirit of Fire'))).toEqual({
      kind: 'known',
      count: 6,
      destination: 'hand',
      glimpse: 6,
    });
  });

  it('variações reais: espaço duplo, sem espaço após "On Enter:", glimpse depois, "then" sem ponto', () => {
    expect(openingDrawFor(byName('Miao, Spirit of Water'))).toMatchObject({ count: 7 });
    expect(openingDrawFor(byName('Spirit of Slime'))).toMatchObject({ count: 7 });
    expect(openingDrawFor(byName('Flawless Spirit of Mordred'))).toMatchObject({
      count: 7,
      glimpse: 4,
    });
    expect(openingDrawFor(byName('Prismatic Spirit'))).toMatchObject({ count: 6 });
  });

  it('todos os 31 Spirits nível 0 do snapshot são reconhecidos', () => {
    expect(spirits).toHaveLength(31);
    const results = spirits.map((card) => [card.name, openingDrawFor(card)] as const);
    expect(results.filter(([, r]) => r.kind === 'unknown')).toEqual([]);
    const counts = new Set(results.map(([, r]) => (r.kind === 'known' ? r.count : 0)));
    expect([...counts].sort()).toEqual([6, 7]);
  });

  it('texto não reconhecido vira unknown (nunca palpite)', () => {
    expect(openingDrawFor(withText('On Enter: Draw cards equal to your level.'))).toEqual({
      kind: 'unknown',
      reason: 'unrecognized',
    });
    expect(openingDrawFor(withText('On Enter: Draw seven cards. Draw a card.'))).toEqual({
      kind: 'unknown',
      reason: 'unrecognized',
    });
    expect(openingDrawFor(withText('On Enter: Draw three cards. Draw four cards.'))).toEqual({
      kind: 'unknown',
      reason: 'several-draws',
    });
    expect(openingDrawFor(withText('On Enter: Recover 6.'))).toEqual({
      kind: 'unknown',
      reason: 'no-draw',
    });
    expect(openingDrawFor({ ...byName('Spirit of Fire'), effectText: null })).toEqual({
      kind: 'unknown',
      reason: 'no-on-enter',
    });
  });

  it('compra fora da habilidade On Enter não conta', () => {
    expect(openingDrawFor(withText('Lineage Release — Draw seven cards.'))).toEqual({
      kind: 'unknown',
      reason: 'no-on-enter',
    });
    expect(
      openingDrawFor(withText('On Enter: Draw six cards.\n\nLineage Release — Draw two cards.')),
    ).toMatchObject({ kind: 'known', count: 6 });
  });

  it('números em dígitos também valem', () => {
    expect(openingDrawFor(withText('On Enter: Draw 5 cards.'))).toMatchObject({ count: 5 });
  });
});

describe('startingChampions', () => {
  const others = validationCards as unknown as CatalogCard[];
  const lookup = new Map([...spirits, ...others].map((c) => [c.id, c]));
  const getCard = (id: string) => lookup.get(id);

  it('só Spirits de nível 0 do Material Deck, na ordem do deck, sem repetir', () => {
    const silvie = others.find((c) => c.name.startsWith('Silvie') && c.level !== 0)!;
    let deck = createDeck({ id: 'd', name: 'd', format: 'STANDARD', now: '2026-11-24T00:00:00Z' });
    for (const card of [silvie, byName('Spirit of Water'), byName('Spirit of Fire')])
      deck = addCard(deck, 'material', { cardId: card.id, name: card.name });
    // Um Spirit no Main (fora do lugar) não conta.
    deck = addCard(deck, 'main', { cardId: byName('Spirit of Wind').id, name: 'Spirit of Wind' });
    expect(startingChampions(deck, getCard).map((c) => c.name)).toEqual([
      'Spirit of Water',
      'Spirit of Fire',
    ]);
    expect(isStartingChampion(silvie)).toBe(false);
  });
});
