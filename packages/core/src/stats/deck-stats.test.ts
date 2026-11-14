import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets.json';
import catalogFixture from '../../test/fixtures/import-catalog.json';
import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard } from '../domain/card';
import { createCardLookup } from '../interchange/card-lookup';
import { buildImportedDeck, omnidexSections, parseOmnidexText } from '../interchange/omnidex-text';
import validationCards from '../../test/fixtures/validation-cards.json';
import { floatingMemoryKind, zoneStats } from './deck-stats';

const cards = catalogFixture as unknown as CatalogCard[];
const byId = new Map(cards.map((c) => [c.id, c]));
const sections = omnidexSections(rulesetsFixture as unknown as Record<string, DeckRuleset>);
const silvie = await Bun.file(
  new URL('../../test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
).text();

const { deck } = buildImportedDeck({
  preview: parseOmnidexText(silvie, createCardLookup(cards), sections),
  choices: new Map(),
  id: 'x',
  name: 'x',
  format: 'STANDARD',
  now: '2026-11-13T00:00:00.000Z',
});

describe('zoneStats (decklist real)', () => {
  const main = zoneStats(deck.zones.main, (id) => byId.get(id));

  it('total e curva somam todas as cópias com custo', () => {
    expect(main.total).toBe(60);
    expect(main.unknown).toBe(0);
    expect(main.costCurve.reduce((s, b) => s + b.count, 0)).toBe(60);
    expect(main.costCurve.map((b) => b.label)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7+']);
  });

  it('média coerente com a curva', () => {
    const sum = main.costCurve.reduce(
      (s, b) => s + (b.label === '7+' ? 0 : Number(b.label) * b.count),
      0,
    );
    const high = main.costCurve.find((b) => b.label === '7+')?.count ?? 0;
    if (high === 0) expect(main.averageCost).toBeCloseTo(sum / 60, 10);
    expect(main.averageCost).toBeGreaterThan(0);
  });

  it('elementos e tipos contam cópias; ordenados do maior para o menor', () => {
    const elementTotal = main.elements.reduce((s, e) => s + e.count, 0);
    expect(elementTotal).toBeGreaterThanOrEqual(60);
    const counts = main.types.map((t) => t.count);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });

  it('cartas fora do catálogo ficam fora das distribuições', () => {
    const stats = zoneStats(
      [
        ...deck.zones.main,
        { cardId: 'nada000000', quantity: 3, nameSnapshot: 'x', editionId: null },
      ],
      (id) => byId.get(id),
    );
    expect(stats.total).toBe(63);
    expect(stats.unknown).toBe(3);
    expect(stats.costCurve.reduce((s, b) => s + b.count, 0)).toBe(60);
  });
});

describe('Floating Memory (texto oficial das cartas)', () => {
  const pool = validationCards as unknown as CatalogCard[];
  const named = (name: string) => {
    const card = pool.find((c) => c.name === name);
    if (!card) throw new Error(name);
    return card;
  };

  it('distingue palavra-chave incondicional, condicional e menções', () => {
    expect(floatingMemoryKind(named('Ameliorating Mantra'))).toBe('always');
    expect(floatingMemoryKind(named('Angelic Channeling'))).toBe('always');
    expect(floatingMemoryKind(named('Slime Eruption'))).toBe('conditional');
    expect(floatingMemoryKind(named('Limitless Slime'))).toBe('conditional');
    // Menciona "cards with floating memory" e também tem a palavra-chave.
    expect(floatingMemoryKind(named('Lost in Thought'))).toBe('always');
    expect(floatingMemoryKind(named('Spirit of Water'))).toBeNull();
  });

  it('conta cópias no Main Deck do deck real', () => {
    const main = zoneStats(deck.zones.main, (id) => byId.get(id));
    // 4 Slime Eruption + 4 Limitless Slime, ambas com [Class Bonus].
    expect(main.floatingMemory).toEqual({ total: 8, conditional: 8 });
  });
});
