import { describe, expect, it } from 'bun:test';
import optionsFixture from '../../test/fixtures/options.sample.json';
import validationCards from '../../test/fixtures/validation-cards.json';
import statsCards from '../../test/fixtures/stats-cards.json';
import { buildFacets } from '../catalog/facets';
import type { CatalogOptionGroups } from '../catalog/types';
import { getDefaultEdition, type CatalogCard } from './card';
import {
  groupEntries,
  parseListOrganization,
  type GroupableEntry,
  type GroupBy,
  type SortBy,
} from './deck-grouping';

const cards = validationCards as unknown as CatalogCard[];
const facets = buildFacets(optionsFixture as unknown as CatalogOptionGroups, cards);

function card(name: string): CatalogCard {
  const found = cards.find((c) => c.name === name);
  if (!found) throw new Error(`fixture sem ${name}`);
  return found;
}

function entry(name: string, quantity = 1, from: CatalogCard = card(name)): GroupableEntry {
  return {
    cardId: from.id,
    name: from.name,
    quantity,
    card: from,
    edition: getDefaultEdition(from),
  };
}

/** Carta fora do catálogo: só o nome salvo no deck. */
const missing: GroupableEntry = {
  cardId: 'nada000000',
  name: 'Reduce to Ashes',
  quantity: 2,
  card: null,
  edition: null,
};

// Cartas reais (snapshot 2e57d5cd254b5273): custos X e nenhum, vários elementos/tipos/classes.
const sample: GroupableEntry[] = [
  entry('Lost in Thought', 2), // ACTION, WATER, MAGE, reserva X, MRC
  entry('Divine Comedy'), // MASTERY, sem elemento, sem custo, PRD
  entry('Heirloom of Libra'), // REGALIA+ITEM, EXALTED+NORM, memória 0, RDO
  entry('Atmos Shield', 3), // TOKEN+ALLY, NEOS, reserva 1, MRC
  entry('Creative Tinder', 4), // ACTION, FIRE, CLERIC+MAGE, reserva 3, PRD
  entry('Abiding Figures', 2), // ACTION, FIRE, CLERIC, reserva 2, DTR Alter
  entry('Accelerate'), // EXALTED+NORM
  entry('Adept Swordmaster', 4), // ALLY, WIND, reserva 2
  missing,
];

const group = (by: GroupBy, sort: SortBy = 'name', entries = sample) =>
  groupEntries(entries, by, sort, { zone: 'main', facets });

describe('groupEntries', () => {
  it('sem agrupamento: um grupo com tudo; sem entradas, nenhum grupo', () => {
    const groups = group('none');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.label).toEqual({ kind: 'all' });
    expect(groups[0]!.entries).toHaveLength(sample.length);
    expect(group('none', 'name', [])).toEqual([]);
  });

  it('as contagens somam o total da zona em todo critério (carta aparece uma vez)', () => {
    const total = sample.reduce((sum, e) => sum + e.quantity, 0);
    for (const by of ['none', 'type', 'cost', 'element', 'class', 'rarity', 'set'] as const) {
      const groups = group(by);
      expect(groups.reduce((sum, g) => sum + g.copies, 0)).toBe(total);
      expect(groups.flatMap((g) => g.entries)).toHaveLength(sample.length);
    }
  });

  it('elemento: combinação exata, simples antes das combinações, sem elemento e fora do catálogo por último', () => {
    const groups = group('element');
    expect(groups.map((g) => g.key)).toEqual([
      'element:FIRE',
      'element:NEOS',
      'element:WATER',
      'element:WIND',
      'element:EXALTED/NORM',
      'none-element',
      'unknown',
    ]);
    const exalted = groups.find((g) => g.key === 'element:EXALTED/NORM')!;
    expect(exalted.label).toEqual({ kind: 'element', values: ['EXALTED', 'NORM'] });
    expect(exalted.entries.map((e) => e.name)).toEqual(['Accelerate', 'Heirloom of Libra']);
    expect(groups.find((g) => g.key === 'element:FIRE')!.copies).toBe(6);
  });

  it('tipo: combinação na ordem oficial (Ally antes de Token)', () => {
    const keys = group('type').map((g) => g.key);
    expect(keys).toEqual([
      'type:ACTION',
      'type:ALLY',
      'type:ALLY/TOKEN',
      'type:ITEM/REGALIA',
      'type:MASTERY',
      'unknown',
    ]);
  });

  it('classe: combinação exata (Cleric + Mage é um grupo próprio)', () => {
    const groups = group('class');
    expect(groups.map((g) => g.key)).toContain('class:CLERIC/MAGE');
    expect(groups.find((g) => g.key === 'class:CLERIC/MAGE')!.entries.map((e) => e.name)).toEqual([
      'Creative Tinder',
    ]);
  });

  it('custo: reserva antes de memória, valor crescente, X depois dos números, sem custo à parte', () => {
    const groups = group('cost');
    expect(groups.map((g) => g.key)).toEqual([
      'cost:reserve:1',
      'cost:reserve:2',
      'cost:reserve:3',
      'cost:reserve:X',
      'cost:memory:0',
      'none-cost',
      'unknown',
    ]);
    expect(groups[3]!.label).toEqual({ kind: 'cost', cost: { kind: 'reserve', value: 'X' } });
    expect(groups.at(-2)!.label).toEqual({ kind: 'none', of: 'cost' });
  });

  it('raridade: pela edição exibida, em ordem numérica', () => {
    const slime = (statsCards as unknown as CatalogCard[])[0]!;
    const promo = slime.editions.find((e) => e.rarity === 6)!;
    const groups = group('rarity', 'name', [
      entry('Lost in Thought'),
      { ...entry(slime.name, 1, slime), edition: promo },
      entry('Divine Comedy'),
    ]);
    expect(groups.map((g) => g.key)).toEqual(['rarity:1', 'rarity:3', 'rarity:6']);
  });

  it('coleção: pela data de lançamento do set', () => {
    const groups = group('set');
    expect(groups.at(-1)!.key).toBe('unknown');
    const dates = groups.slice(0, -1).map((g) => g.entries[0]!.edition!.set.releaseDate!);
    expect(dates).toEqual([...dates].sort());
    expect(groups.map((g) => g.key)).toContain('set:DTR Alter');
    expect(groups.find((g) => g.key === 'set:MRC')!.label).toEqual({
      kind: 'set',
      prefix: 'MRC',
      name: card('Lost in Thought').editions[0]!.set.name,
    });
  });

  it('carta fora do catálogo: grupo "sem informação", ordenada pelo nome salvo', () => {
    const groups = group('type');
    expect(groups.at(-1)!.label).toEqual({ kind: 'unknown' });
    expect(groups.at(-1)!.entries).toEqual([missing]);
    const byName = group('none', 'name')[0]!.entries.map((e) => e.name);
    expect(byName.indexOf('Reduce to Ashes')).toBeGreaterThan(byName.indexOf('Lost in Thought'));
  });

  it('ordenação: critério, desempate por nome; dados ausentes por último', () => {
    const byQuantity = group('none', 'quantity')[0]!.entries.map((e) => e.name);
    expect(byQuantity.slice(0, 3)).toEqual([
      'Adept Swordmaster',
      'Creative Tinder',
      'Atmos Shield',
    ]);
    const byCost = group('none', 'cost')[0]!.entries.map((e) => e.name);
    expect(byCost.slice(0, 2)).toEqual(['Heirloom of Libra', 'Atmos Shield']);
    expect(byCost.slice(-3)).toEqual(['Lost in Thought', 'Divine Comedy', 'Reduce to Ashes']);
  });

  it('ordenação determinística: mesma saída para qualquer ordem de entrada', () => {
    const reversed = [...sample].reverse();
    for (const sort of ['default', 'name', 'cost', 'quantity', 'rarity', 'set'] as const) {
      const a = group('element', sort).map((g) => g.entries.map((e) => e.cardId));
      const b = group('element', sort, reversed).map((g) => g.entries.map((e) => e.cardId));
      expect(b).toEqual(a);
    }
  });
});

describe('parseListOrganization', () => {
  it('aceita valores conhecidos e volta ao padrão nos inválidos', () => {
    expect(parseListOrganization({ groupBy: 'cost', sortBy: 'name' })).toEqual({
      groupBy: 'cost',
      sortBy: 'name',
    });
    expect(parseListOrganization({ groupBy: 'banana', sortBy: 3 })).toEqual({
      groupBy: 'none',
      sortBy: 'default',
    });
    expect(parseListOrganization(null)).toEqual({ groupBy: 'none', sortBy: 'default' });
  });
});
