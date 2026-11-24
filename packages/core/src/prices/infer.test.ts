import { describe, expect, it } from 'bun:test';
import {
  cardNamed,
  priceCards,
  rarityOptions,
  tcgPrices,
  tcgProducts,
} from '../../test/price-fixtures';
import { inferSetMap } from './infer';
import { matchEditions } from './match';
import { GA_SET_TO_TCGPLAYER_GROUPS } from './set-map';

/**
 * Dados reais (TCGCSV de 2026-11-23, catálogo `8cdc2dac0020330e`). O set KSP
 * (8 edições, grupo 23132 "Kickstarter Promotional Cards") está completo nas
 * fixtures: tirando-o da tabela, ele faz o papel de um set novo.
 */
const KSP_GROUP = 23132;
const { KSP: _ksp, ...withoutKsp } = GA_SET_TO_TCGPLAYER_GROUPS;
const kspCards = priceCards.filter((c) => c.editions.some((e) => e.set.prefix === 'KSP'));

describe('inferSetMap', () => {
  it('set novo num grupo que nenhum set usa: inferido', () => {
    const { setMap, inferred } = inferSetMap({
      cards: priceCards,
      products: tcgProducts,
      setMap: withoutKsp,
    });
    expect(setMap['KSP']).toEqual([KSP_GROUP]);
    expect(inferred).toEqual([
      { prefix: 'KSP', groupIds: [KSP_GROUP], matched: 8, total: 8, basis: 'free-group' },
    ]);
  });

  it('a tabela manda: sets mapeados não são inferidos de novo', () => {
    const { setMap, inferred } = inferSetMap({
      cards: priceCards,
      products: tcgProducts,
      setMap: GA_SET_TO_TCGPLAYER_GROUPS,
    });
    expect(inferred).toEqual([]);
    expect(setMap).toBe(GA_SET_TO_TCGPLAYER_GROUPS);
  });

  it('grupo já usado por outro set nunca é adotado', () => {
    // Mesmo com 8 de 8 casando, o grupo pertence a outro prefixo.
    const { setMap, inferred } = inferSetMap({
      cards: kspCards,
      products: tcgProducts,
      setMap: { ...withoutKsp, OUTRO: [KSP_GROUP] },
    });
    expect(setMap['KSP']).toBeUndefined();
    expect(inferred).toEqual([]);
  });

  it('menos da metade das edições casando: não infere', () => {
    // O TCGplayer listou só 3 dos 8 produtos (como no começo de um lançamento).
    const partial = tcgProducts.filter(
      (p) => p.groupId !== KSP_GROUP || ['001', '002', '003'].includes(p.number ?? ''),
    );
    const { inferred } = inferSetMap({ cards: priceCards, products: partial, setMap: withoutKsp });
    expect(inferred).toEqual([]);
  });

  it('poucas edições (menos de 3): não infere', () => {
    // Break Apart tem 1 edição HVN nas fixtures: casaria, mas é pouco para decidir.
    const { HVN: _hvn, ...withoutHvn } = GA_SET_TO_TCGPLAYER_GROUPS;
    const { setMap } = inferSetMap({
      cards: [cardNamed('Break Apart')],
      products: tcgProducts,
      setMap: withoutHvn,
    });
    expect(setMap['HVN']).toBeUndefined();
  });

  it('1ª edição usa os grupos do set base (da tabela ou inferido)', () => {
    const { 'PRD 1st': _first, ...withoutFirst } = GA_SET_TO_TCGPLAYER_GROUPS;
    const { setMap, inferred } = inferSetMap({
      cards: [cardNamed('Windstrike Soldier')],
      products: tcgProducts,
      setMap: withoutFirst,
    });
    expect(setMap['PRD 1st']).toEqual([24713]);
    expect(inferred).toEqual([
      { prefix: 'PRD 1st', groupIds: [24713], matched: 1, total: 1, basis: 'first-edition' },
    ]);
  });
});

describe('matchEditions com set inferido', () => {
  it('casa os preços do set novo e o relata para confirmar', () => {
    const result = matchEditions({
      cards: kspCards,
      rarityOptions,
      products: tcgProducts,
      prices: tcgPrices,
      setMap: withoutKsp,
    });
    const ksp = kspCards.flatMap((c) => c.editions.filter((e) => e.set.prefix === 'KSP'));
    expect(ksp.every((e) => result.editions[e.id]?.productId !== undefined)).toBe(true);
    expect(result.report.unmappedPrefixes).not.toContain('KSP');
    expect(result.report.inferredSets.map((s) => s.prefix)).toEqual(['KSP']);
  });

  it('inferNewSets: false mantém o comportamento só com a tabela', () => {
    const result = matchEditions({
      cards: kspCards,
      rarityOptions,
      products: tcgProducts,
      prices: tcgPrices,
      setMap: withoutKsp,
      inferNewSets: false,
    });
    expect(result.report.unmappedPrefixes).toContain('KSP');
    expect(result.report.inferredSets).toEqual([]);
  });
});
