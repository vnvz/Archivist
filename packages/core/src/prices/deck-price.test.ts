import { describe, expect, it } from 'bun:test';
import {
  cardNamed,
  priceCards,
  rarityOptions,
  tcgPrices,
  tcgProducts,
} from '../../test/price-fixtures';
import { getDefaultEdition, type CatalogCard } from '../domain/card';
import { createEmptyZones, type DeckEntry, type DeckZones } from '../domain/deck';
import { deckPrice, editionPriceStatus, unitPrice } from './deck-price';
import { matchEditions } from './match';
import { PRICE_SNAPSHOT_SCHEMA_VERSION, type PriceSnapshot } from './types';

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
  generatedAt: '2026-11-23T21:00:00.000Z',
  source: { tcgcsvUpdatedAt: '2026-11-23T20:05:58+0000', catalogVersion: '8cdc2dac0020330e' },
  currency: 'USD',
  editions: match.editions,
  unmatched: match.unmatched,
  fx: null,
};
const byId = new Map(priceCards.map((c) => [c.id, c]));
const getCard = (id: string) => byId.get(id);

function entry(card: CatalogCard, quantity: number, prefix: string | null, rarity?: number) {
  const edition =
    prefix === null
      ? null
      : card.editions.find(
          (e) => e.set.prefix === prefix && (rarity === undefined || e.rarity === rarity),
        );
  if (edition === undefined) throw new Error(`${card.name}: ${prefix} ausente`);
  return { cardId: card.id, quantity, nameSnapshot: card.name, editionId: edition?.id ?? null };
}

function zones(partial: Partial<Record<keyof DeckZones, DeckEntry[]>>): DeckZones {
  return { ...createEmptyZones(), ...partial };
}

const breakApart = cardNamed('Break Apart');
const acheron = cardNamed('Acheron Express Officer');
const cremation = cardNamed('Cremation Ritual');
const ruby = cardNamed('Fabled Ruby Fatestone');

describe('unitPrice', () => {
  it('Normal pelo preço de mercado; sem mercado, o menor preço; sem Normal, o Foil', () => {
    expect(unitPrice({ productId: 1, normal: { market: 0.1, low: 0.04 } })).toEqual({
      cents: 10,
      finish: 'normal',
      basis: 'market',
    });
    expect(unitPrice({ productId: 1, normal: { market: null, low: 0.34 } })).toEqual({
      cents: 34,
      finish: 'normal',
      basis: 'low',
    });
    expect(unitPrice({ productId: 1, foil: { market: 399.99, low: 499.99 } })).toEqual({
      cents: 39999,
      finish: 'foil',
      basis: 'market',
    });
    expect(unitPrice({ productId: 1 })).toBeNull();
  });
});

describe('deckPrice', () => {
  it('soma em centavos inteiros, sem erro de ponto flutuante', () => {
    const result = deckPrice(
      {
        zones: zones({
          main: [entry(breakApart, 3, 'HVN'), entry(acheron, 3, 'PRD'), entry(cremation, 1, 'SP2')],
        }),
      },
      getCard,
      prices,
    );
    // 3 × 0,10 + 3 × 0,22 + 13,80 = 14,76 (em ponto flutuante daria 14.760000000000002).
    expect(result.zones.main.totalCents).toBe(1476);
    expect(result.total.totalCents).toBe(1476);
    expect(result.total.pricedCopies).toBe(7);
  });

  it('usa a edição escolhida na entrada; sem escolha, a edição padrão', () => {
    const chosen = deckPrice(
      { zones: zones({ main: [entry(breakApart, 1, 'P26')] }) },
      getCard,
      prices,
    );
    expect(chosen.total.totalCents).toBe(863);

    const fallback = deckPrice(
      { zones: zones({ main: [entry(breakApart, 1, null)] }) },
      getCard,
      prices,
    );
    const status = editionPriceStatus(prices, getDefaultEdition(breakApart)?.id ?? '');
    if (status.kind !== 'priced') throw new Error('edição padrão sem preço na fixture');
    expect(fallback.total.totalCents).toBe(status.unit.cents);
  });

  it('sem preço Normal usa o Foil e conta à parte; sem mercado usa o menor preço', () => {
    const result = deckPrice(
      {
        zones: zones({
          main: [entry(ruby, 1, 'HVN 1st', 7)],
          material: [entry(breakApart, 2, 'RDOPD')],
        }),
      },
      getCard,
      prices,
    );
    expect(result.zones.main.totalCents).toBe(39999);
    expect(result.total.foilFallbackCopies).toBe(1);
    expect(result.total.lowFallbackCopies).toBeGreaterThanOrEqual(2);
  });

  it('Tokens e Maybeboard aparecem por zona, fora do total', () => {
    const result = deckPrice(
      {
        zones: zones({
          main: [entry(acheron, 1, 'PRD')],
          maybeboard: [entry(cremation, 2, 'SP2')],
          tokens: [entry(breakApart, 1, 'HVN')],
        }),
      },
      getCard,
      prices,
    );
    expect(result.zones.maybeboard.totalCents).toBe(2760);
    expect(result.zones.tokens.totalCents).toBe(10);
    expect(result.total.totalCents).toBe(22);
  });

  it('cartas sem preço e fora do catálogo ficam listadas, com o motivo', () => {
    const halt = cardNamed('Dissuading Halt');
    const p25_018 = halt.editions.find(
      (e) => e.set.prefix === 'P25' && e.collectorNumber === '018',
    );
    const result = deckPrice(
      {
        zones: zones({
          sideboard: [
            {
              cardId: halt.id,
              quantity: 1,
              nameSnapshot: halt.name,
              editionId: p25_018?.id ?? null,
            },
            entry(cremation, 2, 'SLC', 6),
            { cardId: 'gone000000', quantity: 3, nameSnapshot: 'Carta removida', editionId: null },
          ],
        }),
      },
      getCard,
      prices,
    );
    expect(result.total.missingCopies).toBe(6);
    expect(result.total.missing.map((m) => [m.name, m.reason])).toEqual([
      ['Dissuading Halt', 'not-found'],
      ['Cremation Ritual', 'no-price'],
      ['Carta removida', 'unknown-card'],
    ]);
  });

  it('edição mais nova que os preços conta como não verificada', () => {
    expect(editionPriceStatus(prices, 'nova-edicao')).toEqual({ kind: 'not-checked' });
  });
});
