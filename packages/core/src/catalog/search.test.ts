import { describe, expect, it } from 'bun:test';
import { getDefaultEdition, resolveDisplayEdition, type CatalogCard } from '../domain/card';
import cardsFixture from '../../test/fixtures/catalog-cards.json';
import editionCardsFixture from '../../test/fixtures/catalog-edition-cards.json';
import importCatalog from '../../test/fixtures/import-catalog.json';
import optionsFixture from '../../test/fixtures/options.sample.json';
import { buildFacets, facetLabel } from './facets';
import { resolveImageUrl } from './images';
import {
  EMPTY_QUERY,
  buildCardIndex,
  costBucketOf,
  countActiveFilters,
  editDistance,
  normalizeText,
  searchCards,
  searchCatalog,
  searchCatalogTolerant,
  typoAllowance,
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

// ---------- Edição exibida com filtros de edição (coleção/raridade) ----------
// Cartas reais do snapshot 8cdc2dac0020330e (API oficial, 2026-11-18), com todas as edições.
const editionCards = editionCardsFixture as unknown as CatalogCard[];
const editionIndex = buildCardIndex(editionCards);
const results = (query: Partial<CardQuery>, sort?: CardSort) =>
  searchCatalog(editionIndex, { ...EMPTY_QUERY, ...query }, sort);
const shown = (query: Partial<CardQuery>, sort?: CardSort) =>
  results(query, sort).map(
    ({ card, edition }) => `${card.name} ${edition?.set.prefix}#${edition?.collectorNumber}`,
  );
const editionOf = (name: string, query: Partial<CardQuery>) =>
  results(query).find((r) => r.card.name === name)?.edition ?? null;

describe('searchCatalog: edição exibida', () => {
  it('filtro SP2: Aesan Protector aparece com a edição SP2 #001 (arte própria), não a DOA Alter', () => {
    const edition = editionOf('Aesan Protector', { setPrefix: 'SP2' });
    expect(edition?.id).toBe('41t70u4bzz');
    expect(edition?.imagePath).toBe('/cards/images/41t70u4bzz.jpg');
  });

  it('sem filtro: edição padrão (comportamento anterior)', () => {
    expect(editionOf('Aesan Protector', {})?.id).toBe('437wrwhqq1');
    for (const { card, edition } of results({})) expect(edition).toBe(getDefaultEdition(card));
  });

  it('coleção e raridade valem para a MESMA edição', () => {
    // Aesan Protector: SP2 só em raridade 3; raridade 2 só fora do SP2.
    expect(editionOf('Aesan Protector', { setPrefix: 'SP2', rarities: [2] })).toBeNull();
    expect(shown({ setPrefix: 'SP2', rarities: [2] })).toEqual(['Cell Assembler SP2#003']);
    expect(editionOf('Aesan Protector', { setPrefix: 'SP2', rarities: [3] })?.id).toBe(
      '41t70u4bzz',
    );
  });

  it('só raridade: edição padrão se casar; senão a que casa', () => {
    // Raridade 2: padrão (DOA Alter, r2) casa.
    expect(editionOf('Aesan Protector', { rarities: [2] })?.id).toBe('437wrwhqq1');
    // Raridade 3: só a SP2.
    expect(editionOf('Aesan Protector', { rarities: [3] })?.set.prefix).toBe('SP2');
  });

  it('desempate: padrão fora da coleção → menor número de colecionador (018 antes de 041)', () => {
    const halt = editionOf('Dissuading Halt', { setPrefix: 'P25' });
    expect(halt?.collectorNumber).toBe('018');
    expect(halt).toBe(
      resolveDisplayEdition(
        editionCards.find((c) => c.name === 'Dissuading Halt')!,
        (e) => e.set.prefix === 'P25',
      ),
    );
  });

  it('padrão dentro da coleção vence o menor número', () => {
    // Carter: padrão ALC #203; ALC Alter também #203.
    expect(editionOf('Carter, Synthetic Reaper', { setPrefix: 'ALC' })?.id).toBe(
      getDefaultEdition(editionCards.find((c) => c.name === 'Carter, Synthetic Reaper')!)?.id,
    );
  });

  it('ordenação por coleção usa o número da edição exibida', () => {
    expect(shown({ setPrefix: 'SP2' }, { key: 'set', direction: 'asc' })).toEqual([
      'Aesan Protector SP2#001',
      'Carter, Synthetic Reaper SP2#002',
      'Cell Assembler SP2#003',
      'Corhazi Arsonist SP2#006',
    ]);
    expect(shown({ setPrefix: 'SP2' }, { key: 'set', direction: 'desc' })[0]).toBe(
      'Corhazi Arsonist SP2#006',
    );
  });

  it('ordenação por raridade usa a raridade da edição exibida', () => {
    // No SP2: Carter r7, Aesan r3, Corhazi r3, Cell r2 (padrões seriam r5, r2, r2, r1).
    expect(shown({ setPrefix: 'SP2' }, { key: 'rarity', direction: 'desc' })).toEqual([
      'Carter, Synthetic Reaper SP2#002',
      'Aesan Protector SP2#001',
      'Corhazi Arsonist SP2#006',
      'Cell Assembler SP2#003',
    ]);
  });

  it('dupla-face: a edição exibida da coleção traz a própria face de trás', () => {
    const fatestone = editionOf('Companion Fatestone', { setPrefix: 'P25' });
    expect(fatestone?.configuration).toBe('flip');
    expect(fatestone?.orientation).toBe('front');
    expect(fatestone?.set.prefix).toBe('P25');
    expect(fatestone?.otherFaces[0]?.imagePath).toBeTruthy();
    const standard = editionOf('Companion Fatestone', {});
    expect(fatestone?.otherFaces[0]?.imagePath).not.toBe(standard?.otherFaces[0]?.imagePath);
  });

  it('searchCards devolve as mesmas cartas, na mesma ordem', () => {
    const query = { ...EMPTY_QUERY, setPrefix: 'SP2', rarities: [3] };
    expect(searchCards(editionIndex, query).map((c) => c.id)).toEqual(
      searchCatalog(editionIndex, query).map((r) => r.card.id),
    );
  });
});

describe('busca por tipo, classe e subtipo (F02)', () => {
  // Cartas reais (fixture catalog-edition-cards.json e import-catalog.json).
  const tagIndex = buildCardIndex([
    ...editionCards,
    ...(importCatalog as unknown as CatalogCard[]),
  ]);
  const found = (query: Partial<CardQuery>, sort?: CardSort) =>
    searchCards(tagIndex, { ...EMPTY_QUERY, ...query }, sort).map((card) => card.name);
  const cardsFor = (query: Partial<CardQuery>) =>
    searchCards(tagIndex, { ...EMPTY_QUERY, ...query });

  it('uma palavra casa com o tipo, sem diferenciar maiúsculas', () => {
    const allies = cardsFor({ text: 'ALLY' });
    expect(allies.length).toBeGreaterThan(0);
    for (const card of allies) expect(card.types).toContain('ALLY');
    expect(allies.map((c) => c.name)).toContain('Aesan Protector');
  });

  it('casa com classe e subtipo', () => {
    for (const card of cardsFor({ text: 'guardian' })) {
      expect([...card.classes, ...card.subtypes]).toContain('GUARDIAN');
    }
    expect(found({ text: 'automaton' })).toContain('Cell Assembler');
  });

  it('várias palavras: cada uma no nome ou em tipo/classe/subtipo (E)', () => {
    const result = cardsFor({ text: 'guardian ally' });
    expect(result.map((c) => c.name)).toContain('Aesan Protector');
    expect(result.map((c) => c.name)).toContain('Cell Assembler');
    for (const card of result) {
      expect(card.types).toContain('ALLY');
      expect([...card.classes, ...card.subtypes]).toContain('GUARDIAN');
    }
    // Nome + tipo na mesma busca.
    expect(found({ text: 'aesan ally' })).toEqual(['Aesan Protector']);
    expect(found({ text: 'aesan action' })).toEqual([]);
  });

  it('tipo/classe/subtipo só por palavra inteira; nome continua por trecho', () => {
    expect(found({ text: 'guard' })).toEqual([]); // GUARDIAN não casa com "guard"
    expect(found({ text: 'all' })).not.toContain('Aesan Protector'); // ALLY não casa com "all"
    expect(found({ text: 'protec' })).toEqual(['Aesan Protector', 'Viridian Protective Trinket']);
    // Tipo de duas palavras: cada palavra é inteira.
    expect(found({ text: 'boon' })).toContain('Lesser Boon of Agni');
  });

  it('combina com os filtros', () => {
    const result = found({ text: 'ally', classes: ['ASSASSIN'] });
    expect(result).toEqual(['Corhazi Arsonist']);
  });

  it('ordem padrão: quem casa pelo nome vem antes de quem casa só pelo tipo', () => {
    const result = found({ text: 'slime' });
    const byName = result.filter((name) => name.toLowerCase().includes('slime'));
    expect(byName.length).toBeGreaterThan(0);
    expect(result.slice(0, byName.length)).toEqual(byName);
    // "spirit": Spirit of Fire (nome) antes de Lesser Boon of Agni (subtipo SPIRIT).
    const spirit = found({ text: 'spirit' });
    expect(spirit.indexOf('Spirit of Fire')).toBeLessThan(spirit.indexOf('Lesser Boon of Agni'));
  });

  it('ordenação escolhida pelo usuário é respeitada', () => {
    const spirit = found({ text: 'spirit' }, { key: 'name', direction: 'desc' });
    expect(spirit).toEqual([...spirit].sort((a, b) => b.localeCompare(a, 'en')));
  });
});

describe('busca tolerante a erros de digitação', () => {
  const tolerant = (text: string, query: Partial<CardQuery> = {}) => {
    const { results, approximate } = searchCatalogTolerant(index, {
      ...EMPTY_QUERY,
      ...query,
      text,
    });
    return { names: results.map((r) => r.card.name), approximate };
  };

  it('distância conta troca, inserção, remoção e letras vizinhas invertidas', () => {
    expect(editDistance('slime', 'slime')).toBe(0);
    expect(editDistance('slmie', 'slime')).toBe(1);
    expect(editDistance('spirt', 'spirit')).toBe(1);
    expect(editDistance('fyre', 'fire')).toBe(1);
    expect(editDistance('eruptoin', 'eruption')).toBe(1);
    expect(editDistance('abc', 'xyzabc', 2)).toBe(3);
  });

  it('tolerância: nada até 3 letras, 1 erro até 7, 2 a partir de 8', () => {
    expect(typoAllowance('fir')).toBe(0);
    expect(typoAllowance('fire')).toBe(1);
    expect(typoAllowance('fatestone')).toBe(2);
  });

  it('acha com um erro de digitação e avisa que é aproximado', () => {
    expect(tolerant('slmie eruption')).toEqual({ names: ['Slime Eruption'], approximate: true });
    expect(tolerant('spirt of fyre')).toEqual({ names: ['Spirit of Fire'], approximate: true });
    expect(tolerant('fabled azurtie fatsetone')).toEqual({
      names: ['Fabled Azurite Fatestone'],
      approximate: true,
    });
  });

  it('acha quem ainda está digitando a palavra com erro (começo da palavra)', () => {
    expect(tolerant('erupt1').names).toEqual(['Slime Eruption']);
  });

  it('busca que já acha algo não muda (nem fica aproximada)', () => {
    const exact = searchCatalog(index, { ...EMPTY_QUERY, text: 'fire' }).map((r) => r.card.name);
    expect(tolerant('fire')).toEqual({ names: exact, approximate: false });
  });

  it('palavras curtas não toleram erro; texto sem nada parecido não acha', () => {
    expect(tolerant('fyr')).toEqual({ names: [], approximate: false });
    expect(tolerant('zzzzzzzz')).toEqual({ names: [], approximate: false });
  });

  it('os filtros continuam valendo nos aproximados', () => {
    const slime = cards.find((c) => c.name === 'Slime Eruption')!;
    const otherType = cards.find((c) => !c.types.some((t) => slime.types.includes(t)))!;
    expect(tolerant('slmie', { types: [otherType.types[0]!] }).names).toEqual([]);
  });
});
