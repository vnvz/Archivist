import { describe, expect, it } from 'bun:test';
import {
  cardNamed,
  priceCards,
  rarityOptions,
  tcgPrices,
  tcgProducts,
} from '../../test/price-fixtures';
import type { CatalogCard } from '../domain/card';
import type { WantEntry } from '../domain/wantlist';
import { matchEditions } from './match';
import { PRICE_SNAPSHOT_SCHEMA_VERSION, type PriceSnapshot } from './types';
import { wantlistPrice, wantPrice } from './want-price';

/** Preços reais (TCGCSV 2026-11-23) casados com cartas reais do snapshot. */
const match = matchEditions({
  cards: priceCards,
  rarityOptions,
  products: tcgProducts,
  prices: tcgPrices,
});
const prices: PriceSnapshot = {
  schemaVersion: PRICE_SNAPSHOT_SCHEMA_VERSION,
  version: 'test',
  generatedAt: '2026-11-24T06:17:00.000Z',
  source: { tcgcsvUpdatedAt: '2026-11-23T20:05:58+0000', catalogVersion: '8cdc2dac0020330e' },
  currency: 'USD',
  editions: match.editions,
  unmatched: match.unmatched,
  fx: null,
};
const byId = new Map(priceCards.map((c) => [c.id, c]));

function want(card: CatalogCard, quantity: number, prefix: string | null, number?: string) {
  const edition =
    prefix === null
      ? null
      : card.editions.find(
          (e) => e.set.prefix === prefix && (number === undefined || e.collectorNumber === number),
        );
  if (edition === undefined) throw new Error(`${card.name}: ${prefix} ausente`);
  return {
    cardId: card.id,
    editionId: edition?.id ?? null,
    quantity,
    nameSnapshot: card.name,
    note: '',
  } satisfies WantEntry;
}

const editionOf = (card: CatalogCard, id: string) => card.editions.find((e) => e.id === id);

describe('wantPrice', () => {
  it('versão escolhida: o preço dessa edição', () => {
    const card = cardNamed('Break Apart');
    const status = wantPrice(want(card, 1, 'P26'), card, prices);
    expect(status).toMatchObject({ kind: 'priced', price: { cheapest: false } });
    if (status.kind === 'priced') expect(status.price.unit.cents).toBe(863);
  });

  it('qualquer versão: a edição mais barata com preço', () => {
    // Fast Cure: FTC US$ 0,41, PTM US$ 0,17, RDO US$ 0,26, promos bem mais caras.
    const card = cardNamed('Fast Cure');
    const status = wantPrice(want(card, 1, null), card, prices);
    if (status.kind !== 'priced') throw new Error('sem preço');
    expect(status.price.unit.cents).toBe(17);
    expect(status.price.cheapest).toBe(true);
    expect(editionOf(card, status.price.editionId)?.set.prefix).toBe('PTM');
  });

  it('versão escolhida sem preço: não usa outra edição no lugar', () => {
    const halt = cardNamed('Dissuading Halt');
    expect(wantPrice(want(halt, 1, 'P25', '018'), halt, prices)).toEqual({
      kind: 'missing',
      reason: 'not-found',
    });
    const arisanna = cardNamed('Arisanna, Herbalist Prodigy');
    expect(wantPrice(want(arisanna, 1, 'ALC 1st'), arisanna, prices)).toEqual({
      kind: 'missing',
      reason: 'no-price',
    });
  });

  it('carta fora do catálogo ou versão que saiu dele', () => {
    const card = cardNamed('Break Apart');
    expect(wantPrice(want(card, 1, null), undefined, prices)).toEqual({
      kind: 'missing',
      reason: 'unknown-card',
    });
    const gone = { ...want(card, 1, null), editionId: 'edicao-antiga' };
    expect(wantPrice(gone, card, prices)).toEqual({ kind: 'missing', reason: 'not-checked' });
  });
});

describe('wantlistPrice', () => {
  it('soma em centavos, conta as cópias pela mais barata e lista as sem preço', () => {
    const fastCure = cardNamed('Fast Cure');
    const breakApart = cardNamed('Break Apart');
    const halt = cardNamed('Dissuading Halt');
    const result = wantlistPrice(
      [
        want(fastCure, 3, null), // 3 × 0,17 (PTM, a mais barata)
        want(breakApart, 2, 'P26'), // 2 × 8,63
        want(halt, 1, 'P25', '018'), // não encontrada
        { ...want(breakApart, 4, null), cardId: 'fora000000', nameSnapshot: 'Carta removida' },
      ],
      (id) => byId.get(id),
      prices,
    );
    expect(result.totalCents).toBe(3 * 17 + 2 * 863);
    expect(result.pricedCopies).toBe(5);
    expect(result.cheapestCopies).toBe(3);
    expect(result.missingCopies).toBe(5);
    expect(result.missing.map((m) => [m.name, m.reason])).toEqual([
      ['Dissuading Halt', 'not-found'],
      ['Carta removida', 'unknown-card'],
    ]);
  });

  it('wantlist vazia: tudo zero', () => {
    expect(wantlistPrice([], (id) => byId.get(id), prices)).toMatchObject({
      totalCents: 0,
      pricedCopies: 0,
      missingCopies: 0,
    });
  });
});
