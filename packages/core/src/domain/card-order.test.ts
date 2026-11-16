import { describe, expect, it } from 'bun:test';
import catalogFixture from '../../test/fixtures/import-catalog.json';
import type { CatalogCard } from './card';
import { compareCardsInZone, type OrderableCard } from './card-order';
import type { ZoneId } from './zones';

const cards = catalogFixture as unknown as CatalogCard[];

function byName(name: string): OrderableCard {
  const card = cards.find((c) => c.name === name);
  if (!card) throw new Error(`carta ausente da fixture: ${name}`);
  return { name, card };
}

function order(zone: ZoneId, names: readonly string[], extra: readonly OrderableCard[] = []) {
  return [...names.map(byName), ...extra].sort(compareCardsInZone(zone)).map((e) => e.name);
}

describe('compareCardsInZone — Main Deck (elemento > custo > classe > velocidade)', () => {
  it('agrupa por elemento: básicos (Norm, Fire…) antes dos avançados, em ordem alfabética', () => {
    expect(
      order('main', [
        'Ghastly Slime',
        'Tera Sight',
        'Storm Slime',
        'Inferno Slime',
        'Dungeon Guide',
      ]),
    ).toEqual(['Dungeon Guide', 'Inferno Slime', 'Storm Slime', 'Tera Sight', 'Ghastly Slime']);
  });

  it('dentro do elemento, ordena por custo crescente', () => {
    expect(order('main', ['Inferno Slime', 'Baby Red Slime', 'Slime Eruption'])).toEqual([
      'Slime Eruption',
      'Baby Red Slime',
      'Inferno Slime',
    ]);
  });

  it('mesmo elemento e custo: por classe', () => {
    // Fire, custo 3: Mage (Cremation Ritual) antes de Tamer (Inferno Slime).
    expect(order('main', ['Inferno Slime', 'Cremation Ritual'])).toEqual([
      'Cremation Ritual',
      'Inferno Slime',
    ]);
    // Norm, custo 3: Mage, Ranger, Tamer.
    expect(order('main', ['Limitless Slime', 'Escape the Wreckage', 'Dungeon Guide'])).toEqual([
      'Dungeon Guide',
      'Escape the Wreckage',
      'Limitless Slime',
    ]);
  });

  it('mesma classe: Slow antes de Fast, e cartas sem velocidade por último', () => {
    expect(order('main', ['Reduce to Ash', 'Cremation Ritual', 'Creative Shock'])).toEqual([
      'Cremation Ritual',
      'Creative Shock',
      'Reduce to Ash',
    ]);
  });

  it('carta com vários elementos fica no elemento que não é Norm', () => {
    expect(order('main', ['Heirloom of Libra', 'Tera Sight', 'Tariff Ring'])).toEqual([
      'Tariff Ring',
      'Heirloom of Libra',
      'Tera Sight',
    ]);
  });

  it('cartas fora do catálogo vão para o fim, por nome', () => {
    expect(
      order(
        'main',
        ['Ghastly Slime', 'Dungeon Guide'],
        [
          { name: 'Zeta Missing', card: null },
          { name: 'Alpha Missing', card: undefined },
        ],
      ),
    ).toEqual(['Dungeon Guide', 'Ghastly Slime', 'Alpha Missing', 'Zeta Missing']);
  });

  it('Sideboard e Maybeboard usam a mesma regra do Main Deck', () => {
    const names = ['Ghastly Slime', 'Inferno Slime', 'Slime Eruption', 'Dungeon Guide'];
    expect(order('sideboard', names)).toEqual(order('main', names));
    expect(order('maybeboard', names)).toEqual(order('main', names));
  });
});

describe('compareCardsInZone — Material Deck', () => {
  it('Champions primeiro (Spirit > nível 1 > 2 > 3), depois elemento > classe > custo', () => {
    expect(
      order('material', [
        "Gaia's Blessing",
        'Silvie, Slime Sovereign',
        'Beastbond Boots',
        'Nullifying Lantern',
        'Silvie, With the Pack',
        'Spirit of Fire',
        'Verdant Scepter',
        'Silvie, Wilds Whisperer',
        'Stonescale Band',
      ]),
    ).toEqual([
      'Spirit of Fire',
      'Silvie, Wilds Whisperer',
      'Silvie, With the Pack',
      'Silvie, Slime Sovereign',
      // Norm: Cleric antes de Tamer.
      'Nullifying Lantern',
      'Beastbond Boots',
      // Tera: Mage/Tamer antes de Tamer; mesma classe e custo, por nome.
      'Verdant Scepter',
      "Gaia's Blessing",
      'Stonescale Band',
    ]);
  });

  it('é determinística mesmo com cartas de mesmo nome (desempate pelo id)', () => {
    const nameless = cards
      .filter((c) => c.name === 'Nameless Champion')
      .map((card) => ({ name: card.name, card }));
    const a = [...nameless].sort(compareCardsInZone('material')).map((e) => e.card.id);
    const b = [...nameless]
      .reverse()
      .sort(compareCardsInZone('material'))
      .map((e) => e.card.id);
    expect(a).toEqual(b);
  });
});
