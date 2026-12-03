import { describe, expect, it } from 'bun:test';
import {
  cardNamed,
  priceCards,
  rarityOptions,
  tcgPrices,
  tcgProducts,
} from '../../test/price-fixtures';
import type { CatalogCard } from '../domain/card';
import { normalizeCollectorNumber, normalizeTcgName } from './infer';
import { matchEditions } from './match';

/** Fixtures reais: TCGCSV de 2026-11-23 e cartas do snapshot `8cdc2dac0020330e`. */
const result = matchEditions({
  cards: priceCards,
  rarityOptions,
  products: tcgProducts,
  prices: tcgPrices,
});

function editionOf(card: CatalogCard, prefix: string, number: string, rarity?: number) {
  const edition = card.editions.find(
    (e) =>
      e.set.prefix === prefix &&
      e.collectorNumber === number &&
      (rarity === undefined || e.rarity === rarity),
  );
  if (!edition) throw new Error(`${card.name}: edição ${prefix} #${number} ausente`);
  return edition.id;
}

const productName = (productId: number | undefined) =>
  tcgProducts.find((p) => p.productId === productId)?.name;

describe('normalização', () => {
  it('número de colecionador sem zeros à esquerda e em maiúsculas', () => {
    expect(normalizeCollectorNumber('001')).toBe('1');
    expect(normalizeCollectorNumber('044a')).toBe('44A');
    expect(normalizeCollectorNumber('000')).toBe('0');
  });

  it('nome sem acentos, sufixos entre parênteses e pontuação das pontas', () => {
    expect(normalizeTcgName('Frostbind (CPR)')).toBe('frostbind');
    expect(normalizeTcgName("  Aella, Zephyr's Hand ")).toBe("aella, zephyr's hand");
    expect(normalizeTcgName('Café  Noir!')).toBe('cafe noir');
  });
});

describe('matchEditions', () => {
  it('casamento simples: número e nome iguais, com Normal e Foil', () => {
    const id = editionOf(cardNamed('Break Apart'), 'HVN', '035');
    expect(result.editions[id]).toEqual({
      productId: 622400,
      productName: 'Break Apart',
      groupId: 24070,
      normal: { market: 0.1, low: 0.04 },
      foil: { market: 0.99, low: 0.34 },
    });
  });

  it('1ª edição com produto `(1st Edition)`: cada edição no seu produto', () => {
    const card = cardNamed('Windstrike Soldier');
    const base = result.editions[editionOf(card, 'PRD', '205')];
    const first = result.editions[editionOf(card, 'PRD 1st', '205')];
    expect(productName(base?.productId)).toBe('Windstrike Soldier');
    expect(productName(first?.productId)).toBe('Windstrike Soldier (1st Edition)');
    expect(first?.note).toBeUndefined();
  });

  it('1ª edição sem produto próprio: mesmo produto da unlimited, marcado como compartilhado', () => {
    // Mesmos dados reais, sem o produto "(1st Edition)": o caso comum do TCGplayer.
    const card = cardNamed('Windstrike Soldier');
    const shared = matchEditions({
      cards: [card],
      rarityOptions,
      products: tcgProducts.filter((p) => !p.name.includes('(1st Edition)')),
      prices: tcgPrices,
    });
    const base = shared.editions[editionOf(card, 'PRD', '205')];
    const first = shared.editions[editionOf(card, 'PRD 1st', '205')];
    expect(first?.productId).toBe(base?.productId);
    expect(first?.note).toBe('shared-printing');
    expect(base?.note).toBe('shared-printing');
  });

  it('1ª edição com produto próprio `(ALC1E)` não usa o da unlimited', () => {
    const card = cardNamed('Arisanna, Herbalist Prodigy');
    const first = result.editions[editionOf(card, 'ALC 1st', '004')];
    expect(productName(first?.productId)).toBe('Arisanna, Herbalist Prodigy (CSR) (ALC1E)');
    expect(first?.note).toBeUndefined();
    expect(result.editions[editionOf(card, 'ALC', '004')]?.productId).toBe(523695);
  });

  it('número com sufixo de letra (`048A`, `048B`, `048C`)', () => {
    const card = cardNamed('Break Apart');
    expect(productName(result.editions[editionOf(card, 'RDOPD', '048A')]?.productId)).toBe(
      'Break Apart (048A)',
    );
    expect(productName(result.editions[editionOf(card, 'RDOPD', '048C')]?.productId)).toBe(
      'Break Apart (048C)',
    );
  });

  it('promos: número repetido no grupo único resolvido pelo nome', () => {
    // P23 #018 tem outras cartas no mesmo grupo e número; e variantes de Fast Cure.
    const id = editionOf(cardNamed('Fast Cure'), 'P23', '018', 6);
    expect(productName(result.editions[id]?.productId)).toBe('Fast Cure');
  });

  it('nome divergente no mesmo número: não encontrada (nunca o preço de outra carta)', () => {
    const id = editionOf(cardNamed('Dissuading Halt'), 'P25', '018');
    expect(result.editions[id]).toBeUndefined();
    expect(result.unmatched[id]).toBe('name-mismatch');
  });

  it('empate resolvido pela raridade (PR e CPR no mesmo número)', () => {
    const card = cardNamed('Academy Guide');
    expect(productName(result.editions[editionOf(card, 'P24', '120', 6)]?.productId)).toBe(
      'Academy Guide',
    );
    expect(productName(result.editions[editionOf(card, 'P24', '120', 9)]?.productId)).toBe(
      'Academy Guide (CPR)',
    );
  });

  it('CPR sem produto próprio não herda o preço da PR', () => {
    const card = cardNamed('Acolyte of Cultivation');
    expect(result.editions[editionOf(card, 'P25', '019', 6)]?.productId).toBe(662529);
    expect(result.unmatched[editionOf(card, 'P25', '019', 9)]).toBe('ambiguous');
  });

  it('variante `(Curio Foil)` não impede o casamento da impressão comum', () => {
    const id = editionOf(cardNamed('Acheron Express Officer'), 'PRD', '138');
    expect(productName(result.editions[id]?.productId)).toBe('Acheron Express Officer');
  });

  it('dupla-face: o TCGplayer usa "Frente // Verso"', () => {
    const id = editionOf(cardNamed('Beseeched Fatestone'), 'HVN', '149');
    expect(productName(result.editions[id]?.productId)).toBe(
      'Beseeched Fatestone // Daunting Panda',
    );
  });

  it('produto sem nenhuma linha de preço: encontrado, sem preço', () => {
    const id = editionOf(cardNamed('Cremation Ritual'), 'SLC', '003', 6);
    expect(result.editions[id]).toMatchObject({ productId: 550658 });
    expect(result.editions[id]?.normal).toBeUndefined();
    expect(result.editions[id]?.foil).toBeUndefined();
    expect(result.report.counts['no-price']).toBeGreaterThan(0);
  });

  it('set confirmado sem equivalente no TCGplayer', () => {
    const id = editionOf(cardNamed("Assassin's Ripper"), 'FTCA', '001');
    expect(result.unmatched[id]).toBe('no-tcgplayer-set');
  });

  it('prefixo ausente da tabela vai para o relatório', () => {
    const card = cardNamed('Break Apart');
    const { HVN: _omitted, ...setMap } = { HVN: [24070], RDOPD: [24594], P26: [23133] };
    const partial = matchEditions({
      cards: [card],
      rarityOptions,
      products: tcgProducts,
      prices: tcgPrices,
      setMap,
      groups: [
        { groupId: 24594, name: 'Radiant Origins: Pantheon' },
        { groupId: 24904, name: '.asphodel/cantabile' },
      ],
    });
    expect(partial.unmatched[editionOf(card, 'HVN', '035')]).toBe('unmapped-set');
    expect(partial.report.unmappedPrefixes).toEqual(['HVN']);
    expect(partial.report.unusedGroups).toEqual([{ groupId: 24904, name: '.asphodel/cantabile' }]);
  });

  it('relatório conta todas as edições e é determinístico', () => {
    const total = priceCards.reduce((sum, card) => sum + card.editions.length, 0);
    const counted = Object.values(result.report.counts).reduce((a, b) => a + b, 0);
    expect(result.report.totalEditions).toBe(total);
    expect(counted).toBe(total);
    const again = matchEditions({
      cards: priceCards,
      rarityOptions,
      products: tcgProducts,
      prices: tcgPrices,
    });
    expect(again).toEqual(result);
  });
});
