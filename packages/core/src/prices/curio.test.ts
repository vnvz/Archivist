import { describe, expect, it } from 'bun:test';
import { curioCards, curioPrices, curioProducts, rarityOptions } from '../../test/price-fixtures';
import { addToBinder, createBinder, type BinderFinish } from '../domain/binder';
import type { CatalogCard } from '../domain/card';
import { binderEntryPrice, binderValue } from './binder-price';
import { CURIO_SUFFIXES, matchEditions } from './match';
import { PRICE_SNAPSHOT_SCHEMA_VERSION, type PriceSnapshot } from './types';

/**
 * Curio Foil (spec 12 §7.1) com dados reais: TCGCSV de 2026-12-03 (grupos PTM 24457,
 * RDO 24590, PRD 24713, SP4 24744) e cartas do snapshot `26f4beab4145496c`.
 */
const result = matchEditions({
  cards: curioCards,
  rarityOptions,
  products: curioProducts,
  prices: curioPrices,
});

const card = (name: string): CatalogCard => {
  const found = curioCards.find((c) => c.name === name);
  if (!found) throw new Error(`${name} ausente da fixture`);
  return found;
};
const edition = (name: string, prefix: string) => {
  const found = card(name).editions.find((e) => e.set.prefix === prefix);
  if (!found) throw new Error(`${name} ${prefix} ausente`);
  return found.id;
};

describe('matchEditions: variante Curio Foil', () => {
  it('tabela explícita de sufixos, verificada nos dados reais', () => {
    expect(CURIO_SUFFIXES).toEqual(['Curio Foil', 'Interference Curio Foil']);
  });

  it('Normal/Foil continuam no produto comum; o Curio vem do produto à parte', () => {
    const price = result.editions[edition("Aetherwing's Ward", 'PTM')];
    expect(price).toEqual({
      productId: 665188,
      productName: "Aetherwing's Ward",
      groupId: 24457,
      normal: { market: 0.22, low: 0.1 },
      foil: { market: 1.34, low: 1.41 },
      curio: {
        productId: 665488,
        productName: "Aetherwing's Ward (Curio Foil)",
        row: { market: null, low: 37.31 },
      },
    });
  });

  it('`(Interference Curio Foil)` de Phantom Rush também é curio-foil', () => {
    const price = result.editions[edition('Aenean Flux Generator', 'PRD')];
    expect(price?.curio).toEqual({
      productId: 712387,
      productName: 'Aenean Flux Generator (Interference Curio Foil)',
      row: { market: null, low: 50 },
    });
  });

  it('Curio sem linhas de preço: ligado, mas sem preço', () => {
    const price = result.editions[edition('Baby Slime', 'RDO')];
    expect(price?.curio).toEqual({
      productId: 688092,
      productName: 'Baby Slime (Curio Foil)',
    });
  });

  it('linha única rotulada `Normal` no produto Curio (Bladed Riftseer) é usada', () => {
    const price = result.editions[edition('Bladed Riftseer', 'PTM')];
    expect(price?.curio?.row).toEqual({ market: null, low: 28.27 });
  });

  it('só a edição do mesmo grupo e número recebe o Curio', () => {
    expect(result.editions[edition('Expel the Departed', 'SP4')]?.curio?.productId).toBe(705438);
    expect(result.editions[edition('Armored Valkyrie', 'SP4')]?.curio?.productId).toBe(705429);
    for (const id of [
      edition('Expel the Departed', 'P25'),
      edition('Expel the Departed', 'RDOEVP'),
      edition('Armored Valkyrie', 'ALC'),
    ]) {
      expect(result.editions[id]?.curio).toBeUndefined();
    }
  });

  it('relatório: todos os 9 Curio da fixture ligados, 5 com preço', () => {
    expect(result.report.curio).toEqual({ attached: 9, priced: 5, unattached: [] });
  });

  it('Curio sem impressão comum correspondente vai para o relatório, nunca para outra edição', () => {
    const lonely = matchEditions({
      cards: curioCards,
      rarityOptions,
      products: curioProducts.map((p) => (p.productId === 665488 ? { ...p, number: '999' } : p)),
      prices: curioPrices,
    });
    expect(lonely.editions[edition("Aetherwing's Ward", 'PTM')]?.curio).toBeUndefined();
    expect(lonely.report.curio.unattached).toEqual([
      {
        productId: 665488,
        groupId: 24457,
        name: "Aetherwing's Ward (Curio Foil)",
        number: '999',
        reason: 'no-edition',
      },
    ]);
  });

  it('dois Curio para a mesma impressão: ambíguo, nenhum é usado', () => {
    const twin = curioProducts.find((p) => p.productId === 665488);
    if (!twin) throw new Error('fixture');
    const ambiguous = matchEditions({
      cards: curioCards,
      rarityOptions,
      products: [...curioProducts, { ...twin, productId: 1 }],
      prices: curioPrices,
    });
    expect(ambiguous.editions[edition("Aetherwing's Ward", 'PTM')]?.curio).toBeUndefined();
    expect(ambiguous.report.curio.unattached.map((u) => u.reason)).toEqual([
      'ambiguous',
      'ambiguous',
    ]);
  });

  it('raridade diferente da impressão comum: não liga', () => {
    const other = matchEditions({
      cards: curioCards,
      rarityOptions,
      products: curioProducts.map((p) => (p.productId === 665488 ? { ...p, rarity: 'Rare' } : p)),
      prices: curioPrices,
    });
    expect(other.editions[edition("Aetherwing's Ward", 'PTM')]?.curio).toBeUndefined();
  });
});

describe('binderValue: preço por acabamento da entrada', () => {
  const snapshot: PriceSnapshot = {
    schemaVersion: PRICE_SNAPSHOT_SCHEMA_VERSION,
    version: 'test',
    generatedAt: '2026-12-03T00:00:00.000Z',
    source: { tcgcsvUpdatedAt: null, catalogVersion: 'test' },
    currency: 'USD',
    editions: result.editions,
    unmatched: result.unmatched,
    fx: null,
  };
  const getCard = (id: string) => curioCards.find((c) => c.id === id);
  const priceOf = (name: string, prefix: string, finish: BinderFinish) =>
    binderEntryPrice({ editionId: edition(name, prefix), finish }, card(name), snapshot);

  it('Normal, Foil e Curio Foil cada um no seu produto/linha', () => {
    expect(priceOf("Aetherwing's Ward", 'PTM', 'normal')).toEqual({
      kind: 'priced',
      unit: { cents: 22, basis: 'market' },
      productId: 665188,
    });
    expect(priceOf("Aetherwing's Ward", 'PTM', 'foil')).toEqual({
      kind: 'priced',
      unit: { cents: 134, basis: 'market' },
      productId: 665188,
    });
    expect(priceOf("Aetherwing's Ward", 'PTM', 'curio-foil')).toEqual({
      kind: 'priced',
      unit: { cents: 3731, basis: 'low' },
      productId: 665488,
    });
  });

  it('Curio sem anúncios e edição sem Curio: sem preço, nunca o preço de outro acabamento', () => {
    expect(priceOf('Baby Slime', 'RDO', 'curio-foil')).toEqual({
      kind: 'missing',
      reason: 'no-price',
    });
    expect(priceOf('Armored Valkyrie', 'ALC', 'curio-foil')).toEqual({
      kind: 'missing',
      reason: 'not-found',
    });
  });

  it('soma em centavos; sem preço fica de fora e é contado; condição não muda o preço', () => {
    let binder = createBinder({ id: 'b1', name: 'Test', now: '2026-12-03T00:00:00.000Z' });
    const ward = { cardId: card("Aetherwing's Ward").id, name: "Aetherwing's Ward" };
    const wardEdition = edition("Aetherwing's Ward", 'PTM');
    binder = addToBinder(binder, { ...ward, editionId: wardEdition }, 3);
    binder = addToBinder(binder, { ...ward, editionId: wardEdition, condition: 'DMG' }, 1);
    binder = addToBinder(binder, { ...ward, editionId: wardEdition, finish: 'curio-foil' }, 2);
    binder = addToBinder(
      binder,
      {
        cardId: card('Baby Slime').id,
        editionId: edition('Baby Slime', 'RDO'),
        name: 'Baby Slime',
        finish: 'curio-foil',
      },
      1,
    );
    const value = binderValue(binder, getCard, snapshot);
    expect(value.totalCents).toBe(4 * 22 + 2 * 3731);
    expect(value.pricedCopies).toBe(6);
    expect(value.unpricedCopies).toBe(1);
    expect(value.lowFallbackCopies).toBe(2);
    expect(value.byFinish).toEqual({ normal: 88, 'curio-foil': 7462 });
    expect(value.missing).toEqual([
      {
        cardId: card('Baby Slime').id,
        name: 'Baby Slime',
        finish: 'curio-foil',
        quantity: 1,
        reason: 'no-price',
      },
    ]);
  });

  it('carta fora do catálogo: sem preço (unknown-card)', () => {
    let binder = createBinder({ id: 'b2', name: 'Test', now: '2026-12-03T00:00:00.000Z' });
    binder = addToBinder(
      binder,
      { cardId: 'zzzzzzzzzz', editionId: 'yyyyyyyyyy', name: 'Gone' },
      2,
    );
    expect(binderValue(binder, getCard, snapshot).missing[0]?.reason).toBe('unknown-card');
  });
});
