import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets.json';
import cardsFixture from '../../test/fixtures/catalog-cards.json';
import validationCardsFixture from '../../test/fixtures/validation-cards.json';
import zoneCardsFixture from '../../test/fixtures/zone-cards.json';
import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard } from '../domain/card';
import { addWant, countWants, createWantlist, type Wantlist } from '../domain/wantlist';
import { parseStoredWantlist } from '../domain/wantlist-repository';
import { exportWantlistText, wantLines } from '../interchange/wantlist-text';
import { autoZoneForCard } from './zone-eligibility';
import { WANT_SECTION_FORMAT, groupWantSections, wantSectionOf } from './want-sections';

// Cartas e rulesets reais (test/fixtures/README.md e gatcg-api/test/fixtures/README.md).
const rulesets = rulesetsFixture as unknown as Record<string, DeckRuleset>;
const standard = rulesets['STANDARD']!;
const cards = [
  ...(cardsFixture as unknown as CatalogCard[]),
  ...(zoneCardsFixture as unknown as CatalogCard[]),
];
const byName = (name: string) => cards.find((c) => c.name === name)!;
const getCard = (id: string) => cards.find((c) => c.id === id);
const NOW = '2026-11-19T00:00:00.000Z';

const ref = (name: string) => ({ cardId: byName(name).id, name });

describe('wantSectionOf (F04)', () => {
  it('Champion e Regalia → Material; Action → Main', () => {
    expect(wantSectionOf(byName('Spirit of Fire'), standard)).toEqual({
      section: 'material',
      doubt: null,
    });
    expect(wantSectionOf(byName('Fabled Azurite Fatestone'), standard).section).toBe('material');
    expect(wantSectionOf(byName('Slime Eruption'), standard)).toEqual({
      section: 'main',
      doubt: null,
    });
  });

  it('mesma regra do deckbuilder (autoZoneForCard no Standard) em 110 cartas reais', () => {
    for (const card of validationCardsFixture as unknown as CatalogCard[]) {
      const zone = autoZoneForCard(card, WANT_SECTION_FORMAT, standard);
      const result = wantSectionOf(card, standard);
      if (zone === 'material' || zone === 'main')
        expect(result).toEqual({ section: zone, doubt: null });
      else expect(result).toEqual({ section: 'main', doubt: 'no-zone' });
    }
  });

  it('sem certeza: Main com o motivo (token, Mastery, fora do catálogo, sem ruleset)', () => {
    expect(wantSectionOf(byName('Atmos Shield'), standard)).toEqual({
      section: 'main',
      doubt: 'no-zone',
    });
    expect(wantSectionOf(byName('Divine Comedy'), standard).doubt).toBe('no-zone');
    expect(wantSectionOf(null, standard)).toEqual({ section: 'main', doubt: 'not-in-catalog' });
    expect(wantSectionOf(byName('Spirit of Fire'), null)).toEqual({
      section: 'main',
      doubt: 'no-ruleset',
    });
  });
});

describe('groupWantSections (F04)', () => {
  const wantlist = (): Wantlist => {
    let w = createWantlist({ id: 'w1', name: 'Trocas', now: NOW });
    w = addWant(w, ref('Slime Eruption'), 3);
    w = addWant(w, ref('Spirit of Fire'), 1);
    w = addWant(w, ref('Lost in Thought'), 2, 'Foil');
    w = addWant(w, ref('Atmos Shield'), 1);
    w = addWant(w, { cardId: 'fora-do-catalogo', name: 'Carta Antiga' }, 4);
    return w;
  };

  it('Material primeiro; contagens por seção; nenhuma carta some', () => {
    const lines = wantLines(wantlist(), getCard, 'pt-BR');
    const groups = groupWantSections(lines, standard);
    expect(groups.map((g) => g.section)).toEqual(['material', 'main']);
    expect(groups[0]!.lines.map((l) => l.name)).toEqual(['Spirit of Fire']);
    expect(groups[0]!.count).toBe(1);
    expect(groups[1]!.lines.map((l) => [l.name, l.doubt])).toEqual([
      ['Atmos Shield', 'no-zone'],
      ['Carta Antiga', 'not-in-catalog'],
      ['Lost in Thought', null],
      ['Slime Eruption', null],
    ]);
    expect(groups[1]!.count).toBe(10);
    expect(groups[0]!.count + groups[1]!.count).toBe(countWants(wantlist()));
  });

  it('sem ruleset: tudo no Main, com aviso, sem perder nada', () => {
    const groups = groupWantSections(wantLines(wantlist(), getCard, 'en'), null);
    expect(groups[0]!.lines).toEqual([]);
    expect(groups[1]!.lines).toHaveLength(5);
    expect(groups[1]!.lines.every((l) => l.doubt !== null)).toBe(true);
  });

  it('seções vazias continuam no resultado (contagem 0)', () => {
    const empty = createWantlist({ id: 'w2', name: 'Vazia', now: NOW });
    const groups = groupWantSections(wantLines(empty, getCard, 'en'), standard);
    expect(groups.map((g) => [g.section, g.count])).toEqual([
      ['material', 0],
      ['main', 0],
    ]);
  });

  it('texto exportado separa Material e Main (com ruleset); sem ruleset, lista única', () => {
    expect(exportWantlistText(wantlist(), getCard, 'en', null, standard)).toBe(
      [
        'Trocas',
        '',
        '# Material Deck',
        '1 Spirit of Fire',
        '',
        '# Main Deck',
        '1 Atmos Shield',
        '4 Carta Antiga',
        '2 Lost in Thought (Foil)',
        '3 Slime Eruption',
        '',
      ].join('\n'),
    );
    const flat = exportWantlistText(wantlist(), getCard, 'en');
    expect(flat).not.toContain('#');
    expect(flat.split('\n').filter((l) => /^\d/.test(l))).toHaveLength(5);
    // Seção vazia não aparece.
    let onlyMain = createWantlist({ id: 'w3', name: 'Só Main', now: NOW });
    onlyMain = addWant(onlyMain, ref('Slime Eruption'));
    expect(exportWantlistText(onlyMain, getCard, 'en', null, standard)).toBe(
      'Só Main\n\n# Main Deck\n1 Slime Eruption\n',
    );
  });
});

describe('wantlists já salvas (esquema 1): sem migração, seções na leitura', () => {
  // Registro como gravado pela versão anterior (IndexedDB/nuvem), com IDs reais.
  const legacy = {
    schemaVersion: 1,
    id: 'w-legado',
    name: 'Trocas 2026',
    entries: [
      {
        cardId: byName('Spirit of Fire').id,
        editionId: 'eslfpwkkbb',
        quantity: 2,
        nameSnapshot: 'Spirit of Fire',
        note: 'Foil',
      },
      {
        cardId: byName('Slime Eruption').id,
        editionId: null,
        quantity: 4,
        nameSnapshot: 'Slime Eruption',
        note: '',
      },
      {
        cardId: 'sumiu12345',
        editionId: null,
        quantity: 1,
        nameSnapshot: 'Carta Removida',
        note: '',
      },
    ],
    notes: 'Só trocas',
    createdAt: '2026-11-16T10:00:00.000Z',
    updatedAt: '2026-11-18T10:00:00.000Z',
    revision: 7,
  };

  it('lê sem alterar o registro e todas as cartas aparecem nas seções', () => {
    const result = parseStoredWantlist(structuredClone(legacy));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.migrated).toBe(false);
    expect(result.wantlist.entries).toEqual(legacy.entries);
    const groups = groupWantSections(wantLines(result.wantlist, getCard, 'pt-BR'), standard);
    expect(groups[0]!.lines.map((l) => [l.name, l.entry.quantity])).toEqual([
      ['Spirit of Fire', 2],
    ]);
    expect(groups[1]!.lines.map((l) => [l.name, l.entry.quantity, l.doubt])).toEqual([
      ['Carta Removida', 1, 'not-in-catalog'],
      ['Slime Eruption', 4, null],
    ]);
    expect(groups[0]!.count + groups[1]!.count).toBe(7);
  });

  it('dados corrompidos: problema informado, sem exceção', () => {
    expect(parseStoredWantlist({ ...legacy, entries: 'x' })).toMatchObject({
      ok: false,
      problem: 'invalid',
    });
    expect(
      parseStoredWantlist({ ...legacy, entries: [{ ...legacy.entries[0], quantity: -1 }] }),
    ).toMatchObject({ ok: false, problem: 'invalid' });
    expect(parseStoredWantlist({ ...legacy, schemaVersion: 2 })).toMatchObject({
      ok: false,
      problem: 'future-version',
    });
    expect(parseStoredWantlist(null)).toMatchObject({ ok: false, problem: 'invalid' });
  });
});
