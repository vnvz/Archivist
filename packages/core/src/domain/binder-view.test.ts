import { describe, expect, it } from 'bun:test';
import cardsFixture from '../../test/fixtures/catalog-cards.json';
import { addToBinder, createBinder } from './binder';
import {
  EMPTY_BINDER_FILTER,
  binderLines,
  binderSets,
  filterBinderLines,
  sortBinderLines,
} from './binder-view';
import type { CatalogCard } from './card';

// Cartas reais (packages/core/test/fixtures/catalog-cards.json).
const cards = cardsFixture as unknown as CatalogCard[];
const byId = new Map(cards.map((c) => [c.id, c]));
const NOW = '2026-12-03T00:00:00.000Z';

let binder = createBinder({ id: 'b1', name: 'Coleção', now: NOW });
binder = addToBinder(
  binder,
  { cardId: 'LMyKyVC2O9', editionId: 'eslfpwkkbb', name: 'Spirit of Fire' },
  1,
);
binder = addToBinder(
  binder,
  { cardId: 'LMyKyVC2O9', editionId: 'gx83sfhvfi', name: 'Spirit of Fire', finish: 'foil' },
  3,
);
binder = addToBinder(
  binder,
  { cardId: 'm3zkl7lpvn', editionId: '8do76hac6o', name: 'Slime Eruption', condition: 'LP' },
  2,
);
binder = addToBinder(
  binder,
  { cardId: 'egbscxwjbq', editionId: 'v0lut4793k', name: 'Lost in Thought' },
  1,
);
binder = addToBinder(
  binder,
  { cardId: 'zzzzzzzzzz', editionId: 'zzzzzzzzzz', name: 'Carta fora do catálogo' },
  1,
);
const lines = binderLines(binder, (id) => byId.get(id));
const names = (ls: typeof lines) => ls.map((l) => `${l.name}|${l.edition?.set.prefix ?? '-'}`);

describe('binderLines', () => {
  it('liga carta e edição do catálogo e mantém o nome salvo fora dele', () => {
    expect(lines[0]?.edition?.set.prefix).toBe('DOA Alter');
    const missing = lines.find((l) => l.entry.cardId === 'zzzzzzzzzz');
    expect(missing).toMatchObject({ card: null, edition: null, name: 'Carta fora do catálogo' });
  });
});

describe('filterBinderLines', () => {
  it('sem filtro devolve a mesma lista', () => {
    expect(filterBinderLines(lines, EMPTY_BINDER_FILTER)).toBe(lines);
  });

  it('por nome (sem acentos), set, acabamento e condição, combinados', () => {
    const f = (over: Partial<typeof EMPTY_BINDER_FILTER>) =>
      names(filterBinderLines(lines, { ...EMPTY_BINDER_FILTER, ...over }));
    expect(f({ text: 'SPÍRIT' })).toEqual(['Spirit of Fire|DOA Alter', 'Spirit of Fire|ALC']);
    expect(f({ set: 'ALC' })).toEqual(['Spirit of Fire|ALC']);
    expect(f({ finish: 'foil' })).toEqual(['Spirit of Fire|ALC']);
    expect(f({ condition: 'LP' })).toEqual(['Slime Eruption|ReC-SLM']);
    expect(f({ text: 'spirit', finish: 'normal' })).toEqual(['Spirit of Fire|DOA Alter']);
  });

  it('binderSets lista os sets presentes, sem repetir', () => {
    expect(binderSets(lines)).toEqual(['ALC', 'DOA Alter', 'MRC', 'ReC-SLM']);
  });
});

describe('sortBinderLines', () => {
  it('por nome, com desempate por set', () => {
    expect(names(sortBinderLines(lines, 'name'))).toEqual([
      'Carta fora do catálogo|-',
      'Lost in Thought|MRC',
      'Slime Eruption|ReC-SLM',
      'Spirit of Fire|ALC',
      'Spirit of Fire|DOA Alter',
    ]);
  });

  it('por custo: crescente, X e fora do catálogo no fim', () => {
    expect(names(sortBinderLines(lines, 'cost')).slice(0, 3)).toEqual([
      'Spirit of Fire|ALC',
      'Spirit of Fire|DOA Alter',
      'Slime Eruption|ReC-SLM',
    ]);
  });

  it('por raridade (maior primeiro) e por quantidade', () => {
    expect(names(sortBinderLines(lines, 'rarity'))[0]).toBe('Lost in Thought|MRC');
    expect(names(sortBinderLines(lines, 'quantity'))[0]).toBe('Spirit of Fire|ALC');
  });

  it('por set (sem set no fim)', () => {
    expect(names(sortBinderLines(lines, 'set')).at(-1)).toBe('Carta fora do catálogo|-');
  });
});
