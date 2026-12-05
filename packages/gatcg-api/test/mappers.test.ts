import { describe, expect, it } from 'bun:test';
import { getDefaultEdition, getFormatLimit } from '@ga-deckbuilder/core';
import {
  parseCard,
  parseCost,
  parseDeckRuleset,
  parseOptions,
  parseSearchPage,
} from '../src/mappers';
import { ParseError } from '../src/parse';
import cards202612 from './fixtures/cards-2026-12.sample.json';
import cardsFixture from './fixtures/cards.sample.json';
import rulesetsFixture from './fixtures/decklist-rulesets.json';

const [spiritOfFire, slimeEruption, fatestone, lostInThought] = cardsFixture;

describe('parseCard (respostas reais)', () => {
  it('mapeia um Champion com custo de memória e sem velocidade', () => {
    const card = parseCard(spiritOfFire);
    expect(card.id).toBe('LMyKyVC2O9');
    expect(card.slug).toBe('spirit-of-fire');
    expect(card.name).toBe('Spirit of Fire');
    expect(card.types).toEqual(['CHAMPION']);
    expect(card.classes).toEqual(['SPIRIT']);
    expect(card.elements).toEqual(['FIRE']);
    expect(card.cost).toEqual({ kind: 'memory', value: 0 });
    expect(card.level).toBe(0);
    expect(card.life).toBe(15);
    expect(card.speed).toBeNull();
    expect(card.legality).toBeNull();
    expect(card.editions).toHaveLength(2);
  });

  it('usa a edição padrão indicada pela API', () => {
    const card = parseCard(spiritOfFire);
    const edition = getDefaultEdition(card);
    expect(edition?.id).toBe('eslfpwkkbb');
    expect(edition?.imagePath).toBe('/cards/images/eslfpwkkbb.jpg');
    expect(edition?.set.prefix).toBe('DOA Alter');
    expect(edition?.collectorNumber).toBe('001');
  });

  it('converte speed=true em "fast" e custo de reserva', () => {
    const card = parseCard(slimeEruption);
    expect(card.speed).toBe('fast');
    expect(card.cost).toEqual({ kind: 'reserve', value: 1 });
    expect(card.subtypes).toEqual(['TAMER', 'SLIME', 'SKILL']);
  });

  it('preserva custo X', () => {
    expect(parseCard(lostInThought).cost).toEqual({ kind: 'reserve', value: 'X' });
  });

  it('lê legalidade no formato real { FORMATO: { limit } }', () => {
    const card = parseCard(fatestone);
    expect(card.legality).toEqual({ STANDARD: { limit: 0 } });
    expect(getFormatLimit(card, 'STANDARD')).toBe(0);
    expect(getFormatLimit(card, 'DRAFT')).toBeNull();
  });

  it('mapeia edições dupla-face e a face oposta', () => {
    const edition = parseCard(fatestone).editions[0];
    expect(edition?.configuration).toBe('flip');
    expect(edition?.orientation).toBe('front');
    expect(edition?.otherFaces).toEqual([
      {
        cardId: 'fcfxhkqda6',
        name: 'Seiryuu, Azure Dragon',
        slug: 'seiryuu-azure-dragon',
        editionId: 'tf5f2n38g0',
        imagePath: '/cards/images/tf5f2n38g0.jpg',
      },
    ]);
  });

  it('normaliza título de ruling vazio para null', () => {
    const card = parseCard(lostInThought);
    expect(card.rulings[0]?.title).toBeNull();
    expect(parseCard(fatestone).rulings[0]?.title).toBe('ERRATA');
  });

  it('lança ParseError com o caminho do campo quando o formato muda', () => {
    const broken = { ...slimeEruption, name: 42 };
    expect(() => parseCard(broken)).toThrow(ParseError);
    expect(() => parseCard(broken)).toThrow('card.name');
  });
});

describe('parseCard (respostas reais de 2026-12-05)', () => {
  const [chromatic, dielectricPrelate] = cards202612;

  it('lê uma Song Unlockable com custo de aria', () => {
    const card = parseCard(chromatic);
    expect(card.types).toEqual(['UNLOCKABLE', 'ACTION']);
    expect(card.subtypes).toEqual(['CLERIC', 'SKILL', 'SONG']);
    expect(card.cost).toEqual({ kind: 'aria', value: 2 });
    expect(getFormatLimit(card, 'STANDARD')).toBe(0);
  });

  it('trata uma legalidade nula por formato como formato sem limite próprio', () => {
    const card = parseCard(dielectricPrelate);
    expect(card.legality).toEqual({ STANDARD: { limit: 0 } });
    expect(getFormatLimit(card, 'DRAFT')).toBeNull();
  });
});

describe('parseCost', () => {
  it('retorna null para custo do tipo none', () => {
    expect(parseCost({ type: 'none', value: null }, 'cost')).toBeNull();
  });

  it('aceita o custo de aria (cartas Song, 2026-12-05)', () => {
    expect(parseCost({ type: 'aria', value: '2' }, 'cost')).toEqual({ kind: 'aria', value: 2 });
  });

  it('rejeita valores não numéricos diferentes de X', () => {
    expect(() => parseCost({ type: 'memory', value: '2a' }, 'cost')).toThrow(ParseError);
    expect(() => parseCost({ type: 'other', value: '1' }, 'cost')).toThrow(ParseError);
  });
});

describe('parseSearchPage', () => {
  // Wrapper com os campos reais de `/cards/search?page_size=50&page=1` (2026-11-13);
  // `data` substituído pelas cartas de amostra.
  const wrapper = {
    has_more: true,
    order: 'ASC',
    page: 1,
    page_size: 50,
    paginated_cards_count: 50,
    sort: 'collector_number',
    total_cards: 2535,
    total_pages: 51,
  };

  it('lê paginação e cartas', () => {
    const page = parseSearchPage({ ...wrapper, data: cardsFixture });
    expect(page.cards.map((c) => c.slug)).toEqual([
      'spirit-of-fire',
      'slime-eruption',
      'fabled-azurite-fatestone',
      'lost-in-thought',
    ]);
    expect(page.rejected).toEqual([]);
    expect(page.totalCards).toBe(2535);
    expect(page.totalPages).toBe(51);
    expect(page.hasMore).toBe(true);
  });

  it('registra cartas inválidas sem descartar a página inteira', () => {
    const page = parseSearchPage({
      ...wrapper,
      data: [spiritOfFire, { ...slimeEruption, editions: 'x' }],
    });
    expect(page.cards).toHaveLength(1);
    expect(page.rejected).toHaveLength(1);
    expect(page.rejected[0]?.slug).toBe('slime-eruption');
    expect(page.rejected[0]?.reason).toContain('editions');
  });

  it('falha se o wrapper estiver inválido', () => {
    expect(() => parseSearchPage({ data: [] })).toThrow(ParseError);
  });
});

describe('parseOptions', () => {
  it('lê grupos em lista e ignora grupos que não são listas', () => {
    const options = parseOptions({
      element: [{ text: 'Fire', value: 'FIRE' }],
      rarity: [{ text: 'Common', value: '1', display: 'C' }],
      future: { something: true },
    });
    expect(options['element']).toEqual([{ text: 'Fire', value: 'FIRE' }]);
    expect(options['rarity']).toEqual([{ text: 'Common', value: '1', display: 'C' }]);
    expect(options['future']).toBeUndefined();
  });
});

describe('parseDeckRuleset (respostas reais)', () => {
  it.each(['STANDARD', 'DRAFT', 'PANTHEON'] as const)('lê o ruleset %s', (format) => {
    const ruleset = parseDeckRuleset(rulesetsFixture[format]);
    expect(ruleset.metadata.format).toBe(format);
    expect(Object.keys(ruleset.decks)).toContain('main');
    expect(Object.keys(ruleset.decks)).toContain('material');
  });

  it('expõe a zona Pantheon apenas no formato PANTHEON', () => {
    expect(parseDeckRuleset(rulesetsFixture.PANTHEON).decks['pantheon']).toBeDefined();
    expect(parseDeckRuleset(rulesetsFixture.STANDARD).decks['pantheon']).toBeUndefined();
  });
});
