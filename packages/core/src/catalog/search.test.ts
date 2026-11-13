import { describe, expect, it } from 'bun:test';
import type { CatalogCard } from '../domain/card';
import cardsFixture from '../../test/fixtures/catalog-cards.json';
import optionsFixture from '../../test/fixtures/options.sample.json';
import { buildFacets, facetLabel } from './facets';
import { resolveImageUrl } from './images';
import {
  EMPTY_QUERY,
  buildCardIndex,
  costBucketOf,
  countActiveFilters,
  normalizeText,
  searchCards,
  type CardQuery,
  type CardSort,
} from './search';

const cards = cardsFixture as unknown as CatalogCard[];
const index = buildCardIndex(cards);
const names = (query: Partial<CardQuery>, sort?: CardSort) =>
  searchCards(index, { ...EMPTY_QUERY, ...query }, sort).map((card) => card.name);

describe('normalizeText', () => {
  it('ignora maiúsculas, acentos, apóstrofos tipográficos e espaços extras', () => {
    expect(normalizeText('  Gaia’s   BLESSING ')).toBe("gaia's blessing");
    expect(normalizeText('Éter')).toBe('eter');
  });
});

describe('searchCards', () => {
  it('sem filtros retorna tudo em ordem alfabética', () => {
    expect(names({})).toEqual([
      'Fabled Azurite Fatestone',
      'Lost in Thought',
      'Slime Eruption',
      'Spirit of Fire',
    ]);
  });

  it('busca por todas as palavras do nome, sem diferenciar maiúsculas', () => {
    expect(names({ text: 'FIRE spirit' })).toEqual(['Spirit of Fire']);
    expect(names({ text: 'slime' })).toEqual(['Slime Eruption']);
    expect(names({ text: 'inexistente' })).toEqual([]);
  });

  it('busca no texto de efeito apenas quando ativado', () => {
    expect(names({ text: 'graveyard' })).toEqual([]);
    expect(names({ text: 'graveyard', searchEffect: true })).toEqual([
      'Lost in Thought',
      'Slime Eruption',
    ]);
  });

  it('combina valores do mesmo grupo com OU e grupos diferentes com E', () => {
    expect(names({ elements: ['FIRE', 'WATER'] })).toEqual([
      'Lost in Thought',
      'Slime Eruption',
      'Spirit of Fire',
    ]);
    expect(names({ elements: ['FIRE', 'WATER'], types: ['ACTION'] })).toEqual([
      'Lost in Thought',
      'Slime Eruption',
    ]);
    expect(names({ classes: ['SPIRIT'] })).toEqual(['Spirit of Fire']);
  });

  it('filtra por tipo de custo e faixas de custo (inclui X e 7+)', () => {
    expect(names({ costKind: 'memory' })).toEqual(['Fabled Azurite Fatestone', 'Spirit of Fire']);
    expect(names({ costs: ['X'] })).toEqual(['Lost in Thought']);
    expect(names({ costs: ['7+'] })).toEqual(['Fabled Azurite Fatestone']);
    expect(names({ costs: ['0', '1'] })).toEqual(['Slime Eruption', 'Spirit of Fire']);
  });

  it('filtra por raridade e set de qualquer edição', () => {
    expect(names({ rarities: [5, 3] })).toEqual(['Fabled Azurite Fatestone', 'Lost in Thought']);
    expect(names({ rarities: [1, 2] })).toEqual(['Slime Eruption', 'Spirit of Fire']);
    expect(names({ setPrefix: 'ALC' })).toEqual(['Spirit of Fire']);
  });

  it('oculta cartas banidas no formato escolhido', () => {
    expect(names({ hideBannedIn: 'STANDARD' })).toEqual(['Slime Eruption', 'Spirit of Fire']);
    expect(names({ hideBannedIn: 'DRAFT' })).toHaveLength(4);
  });

  it('ordena por custo com X depois dos numéricos', () => {
    expect(names({}, { key: 'cost', direction: 'asc' })).toEqual([
      'Spirit of Fire',
      'Slime Eruption',
      'Fabled Azurite Fatestone',
      'Lost in Thought',
    ]);
  });

  it('mantém valores ausentes no fim em qualquer direção', () => {
    const asc = names({}, { key: 'level', direction: 'asc' });
    const desc = names({}, { key: 'level', direction: 'desc' });
    expect(asc[0]).toBe('Spirit of Fire');
    expect(desc[0]).toBe('Spirit of Fire');
    expect(asc.slice(1)).toEqual(desc.slice(1));
  });

  it('ordena por set (data de lançamento, depois número de coleção da edição padrão)', () => {
    // Slime Eruption (ReC-SLM #021) e Lost in Thought (MRC #122) saíram no mesmo dia.
    expect(names({}, { key: 'set', direction: 'asc' })).toEqual([
      'Spirit of Fire',
      'Slime Eruption',
      'Lost in Thought',
      'Fabled Azurite Fatestone',
    ]);
  });
});

describe('auxiliares', () => {
  it('costBucketOf agrupa custos', () => {
    expect(cards.map(costBucketOf)).toEqual(['0', '1', '7+', 'X']);
  });

  it('countActiveFilters conta filtros, não o texto', () => {
    expect(countActiveFilters(EMPTY_QUERY)).toBe(0);
    expect(
      countActiveFilters({
        ...EMPTY_QUERY,
        text: 'abc',
        elements: ['FIRE', 'WATER'],
        costKind: 'memory',
        hideBannedIn: 'STANDARD',
      }),
    ).toBe(4);
  });

  it('resolveImageUrl junta base e caminho', () => {
    expect(resolveImageUrl('https://api.gatcg.com/', '/cards/images/x.jpg')).toBe(
      'https://api.gatcg.com/cards/images/x.jpg',
    );
    expect(resolveImageUrl('https://api.gatcg.com', 'cards/images/x.jpg')).toBe(
      'https://api.gatcg.com/cards/images/x.jpg',
    );
  });
});

describe('buildFacets', () => {
  const facets = buildFacets(optionsFixture, cards);

  it('usa rótulos oficiais e converte raridades para número', () => {
    expect(facets.elements.find((f) => f.value === 'FIRE')?.label).toBe('Fire');
    expect(facets.rarities[0]).toEqual({ value: 1, label: 'Common', short: 'C' });
    expect(facetLabel(facets.types, 'GREATER BOON')).toBe('Greater Boon');
    expect(facets.formats.map((f) => f.value)).toEqual(['STANDARD', 'DRAFT', 'PANTHEON']);
  });

  it('lista apenas sets presentes no catálogo, em ordem alfabética', () => {
    expect(facets.sets.map((s) => s.value)).toEqual(['ALC', 'MRC']);
  });

  it('inclui valores usados pelas cartas mesmo fora das listas oficiais', () => {
    const custom = buildFacets({ element: [] }, cards);
    expect(custom.elements).toEqual([
      { value: 'ARCANE', label: 'ARCANE', short: null },
      { value: 'FIRE', label: 'FIRE', short: null },
      { value: 'WATER', label: 'WATER', short: null },
    ]);
  });
});
