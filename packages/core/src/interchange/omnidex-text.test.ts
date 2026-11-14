import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets.json';
import catalogFixture from '../../test/fixtures/import-catalog.json';
import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard } from '../domain/card';
import { countZone } from '../domain/deck';
import { DeckOperationError } from '../domain/deck-ops';
import { createCardLookup, normalizeCardName } from './card-lookup';
import {
  buildImportedDeck,
  createOmnidexTextImporter,
  omnidexSections,
  parseOmnidexText,
  resolveCandidate,
  suggestedImportFormat,
  zonesMissingInFormat,
} from './omnidex-text';

const silvie = await Bun.file(
  new URL('../../test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
).text();
const cards = catalogFixture as unknown as CatalogCard[];
const lookup = createCardLookup(cards);
const sections = omnidexSections(rulesetsFixture as unknown as Record<string, DeckRuleset>);
const parse = (text: string) => parseOmnidexText(text, lookup, sections);
const codes = (text: string) => parse(text).issues.map((i) => `${i.line ?? '-'}:${i.code}`);
const NOW = '2026-11-13T00:00:00.000Z';

describe('seções', () => {
  it('reconhece os títulos oficiais do ruleset e as zonas do app', () => {
    expect([...sections.entries()].map(([title, zone]) => `${title}=${zone}`).sort()).toEqual([
      'main deck=main',
      'material deck=material',
      'maybeboard=maybeboard',
      'pantheon=pantheon',
      'sideboard=sideboard',
      'tokens=tokens',
    ]);
  });
});

describe('parseOmnidexText — decklist real (silvie-slime.standard.txt)', () => {
  const preview = parse(silvie);

  it('lê as três seções com as quantidades do arquivo', () => {
    const sum = (zone: string) =>
      preview.candidates.filter((c) => c.zone === zone).reduce((s, c) => s + c.quantity, 0);
    expect(sum('material')).toBe(12);
    expect(sum('main')).toBe(60);
    expect(sum('sideboard')).toBe(9);
  });

  it('resolve nomes com vírgula e apóstrofo', () => {
    for (const name of ['Silvie, Wilds Whisperer', "Gaia's Blessing", "Gaia's Songbird"]) {
      const candidate = preview.candidates.find((c) => c.rawName === name);
      expect(candidate?.matches.map((m) => m.name)).toEqual([name]);
    }
  });

  it('único problema: "Reduce to Ashes" (linha 40), com sugestão "Reduce to Ash"', () => {
    expect(preview.issues.map((i) => `${i.line}:${i.code}`)).toEqual(['40:CARD_NOT_FOUND']);
    const missing = preview.candidates.find((c) => c.line === 40);
    expect(missing?.matches).toEqual([]);
    expect(missing?.suggestions[0]?.name).toBe('Reduce to Ash');
  });

  it('o importador detecta o formato', () => {
    expect(createOmnidexTextImporter(sections).detect(silvie)).toBe(true);
    expect(createOmnidexTextImporter(sections).detect('4 Slime Eruption')).toBe(false);
  });
});

describe('parseOmnidexText — regras do formato', () => {
  it('títulos sem espaço após # e em minúsculas; nomes em minúsculas', () => {
    const preview = parse('#main deck\n4 slime eruption');
    expect(preview.issues).toEqual([]);
    expect(preview.candidates[0]).toMatchObject({ zone: 'main', quantity: 4 });
    expect(preview.candidates[0]?.matches[0]?.name).toBe('Slime Eruption');
  });

  it('"4x Nome" e linha sem quantidade são inválidas (como no validador oficial)', () => {
    expect(codes('# Main Deck\n4x Slime Eruption\nSlime Eruption')).toEqual([
      '2:MALFORMED_LINE',
      '3:MALFORMED_LINE',
    ]);
    const message = parse('# Main Deck\n4x Slime Eruption').issues[0]?.message ?? '';
    expect(message).toContain('without the "x"');
    const pt = parseOmnidexText('# Main Deck\n4x Slime Eruption', lookup, sections, 'pt-BR');
    expect(pt.issues[0]?.message).toContain('sem o "x"');
  });

  it('cartas antes de qualquer seção são recusadas', () => {
    expect(codes('4 Slime Eruption\n# Main Deck\n1 Slime King')).toEqual(['1:MISSING_SECTION']);
  });

  it('seção desconhecida: título informado, cartas dela não importadas', () => {
    const preview = parse('# Extras\n4 Slime Eruption\n# Main Deck\n1 Slime King');
    expect(preview.issues.map((i) => `${i.line}:${i.code}`)).toEqual(['1:UNKNOWN_SECTION']);
    expect(preview.candidates.map((c) => c.rawName)).toEqual(['Slime King']);
  });

  it('quantidade zero é inválida', () => {
    expect(codes('# Main Deck\n0 Slime Eruption')).toEqual(['2:INVALID_QUANTITY']);
  });

  it('texto vazio informa que nada foi encontrado', () => {
    expect(codes('\n\n')).toEqual(['-:EMPTY']);
  });

  it('nome ambíguo exige escolha (18 cartas "Nameless Champion")', () => {
    const preview = parse('# Material Deck\n1 Nameless Champion');
    expect(preview.issues.map((i) => i.code)).toEqual(['AMBIGUOUS_NAME']);
    const candidate = preview.candidates[0];
    if (!candidate) throw new Error('sem candidato');
    expect(candidate.matches).toHaveLength(18);
    expect(resolveCandidate(candidate, new Map())).toBeNull();
    const chosen = candidate.matches[3];
    expect(resolveCandidate(candidate, new Map([[2, chosen?.id ?? null]]))?.id).toBe(chosen?.id);
  });

  it('normaliza apóstrofos tipográficos e espaços', () => {
    expect(normalizeCardName('  Gaia’s   Blessing ')).toBe("gaia's blessing");
    expect(parse('# Material Deck\n1 Gaia’s Blessing').issues).toEqual([]);
  });
});

describe('buildImportedDeck', () => {
  it('cria o deck preservando as zonas e somando linhas repetidas', () => {
    const preview = parse(
      '# Main Deck\n3 Slime Eruption\n1 Slime Eruption\n# Material Deck\n1 Spirit of Fire',
    );
    const { deck, skipped } = buildImportedDeck({
      preview,
      choices: new Map(),
      id: 'd1',
      name: 'Importado',
      format: 'STANDARD',
      now: NOW,
    });
    expect(skipped).toEqual([]);
    expect(deck.zones.main).toHaveLength(1);
    expect(countZone(deck, 'main')).toBe(4);
    expect(countZone(deck, 'material')).toBe(1);
    expect(deck.zones.main[0]?.nameSnapshot).toBe('Slime Eruption');
  });

  it('decklist real: linha não reconhecida ignorada, ou substituída pela sugestão escolhida', () => {
    const preview = parse(silvie);
    const base = { preview, id: 'd1', name: 'Silvie', format: 'STANDARD', now: NOW };

    const ignored = buildImportedDeck({ ...base, choices: new Map() });
    expect(ignored.skipped.map((c) => c.rawName)).toEqual(['Reduce to Ashes']);
    expect(countZone(ignored.deck, 'main')).toBe(60);
    expect(countZone(ignored.deck, 'material')).toBe(12);
    expect(countZone(ignored.deck, 'sideboard')).toBe(7);

    const suggestion = preview.candidates.find((c) => c.line === 40)?.suggestions[0];
    const replaced = buildImportedDeck({
      ...base,
      choices: new Map([[40, suggestion?.id ?? null]]),
    });
    expect(replaced.skipped).toEqual([]);
    expect(countZone(replaced.deck, 'sideboard')).toBe(9);
  });

  it('seção Pantheon sugere o formato Pantheon e não cabe em Standard', () => {
    const preview = parse('# Pantheon\n1 Lesser Boon of Agni\n# Main Deck\n1 Slime King');
    expect(suggestedImportFormat(preview, 'STANDARD')).toBe('PANTHEON');
    expect(zonesMissingInFormat(preview, 'STANDARD')).toEqual(['pantheon']);
    expect(zonesMissingInFormat(preview, 'PANTHEON')).toEqual([]);
    expect(() =>
      buildImportedDeck({
        preview,
        choices: new Map(),
        id: 'd',
        name: 'P',
        format: 'STANDARD',
        now: NOW,
      }),
    ).toThrow(DeckOperationError);
  });
});
