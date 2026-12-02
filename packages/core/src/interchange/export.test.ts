import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets.json';
import importCatalog from '../../test/fixtures/import-catalog.json';
import cardsFixture from '../../test/fixtures/validation-cards.json';
import oracle from '../../test/fixtures/validation-oracle.json';
import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard } from '../domain/card';
import type { Deck } from '../domain/deck';
import { addCard, setEdition, setNotes } from '../domain/deck-ops';
import { ZONE_IDS } from '../domain/zones';
import { createCardLookup } from './card-lookup';
import {
  DECK_CODE_PREFIX,
  encodeDeckBackup,
  encodeDeckCode,
  isDeckCode,
  parseDeckCode,
  splitDeckCodes,
} from './deck-code';
import {
  buildImportedDeck,
  omnidexSections,
  parseOmnidexText,
  suggestedImportFormat,
} from './omnidex-text';
import { exportOmnidexText, omnidexDefaultZones, omnidexExportZones } from './omnidex-text-export';
import type { ImportPreview } from './types';

const rulesets = rulesetsFixture as unknown as Record<string, DeckRuleset>;
// Cartas reais: as do oráculo de validação + as do importador (inclui as 18 "Nameless Champion").
const cards = [
  ...new Map(
    [...cardsFixture, ...importCatalog].map((c) => [c.id, c as unknown as CatalogCard]),
  ).values(),
];
const lookup = createCardLookup(cards);
const sections = omnidexSections(rulesets);
const NOW = '2026-11-13T00:00:00.000Z';
const silvie = await Bun.file(
  new URL('../../test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
).text();

const build = (preview: ImportPreview, format: string, name = 'teste') =>
  buildImportedDeck({ preview, choices: new Map(), id: 'id', name, format, now: NOW });

const fromText = (raw: string, format: string): Deck => {
  const { deck, skipped } = build(parseOmnidexText(raw, lookup, sections), format);
  expect(skipped).toEqual([]);
  return deck;
};

/** Composição comparável: zona → "quantidade×id" ordenado. */
const contents = (deck: Deck) =>
  Object.fromEntries(
    ZONE_IDS.map((z) => [z, deck.zones[z].map((e) => `${e.quantity}x${e.cardId}`).sort()]),
  );

const ruleset = (format: string) => rulesets[format] ?? null;

const omnidex = (deck: Deck, zones = omnidexDefaultZones(deck, ruleset(deck.format))) =>
  exportOmnidexText({ deck, lookup, ruleset: ruleset(deck.format), zones });

describe('exportação no formato do Omnidex', () => {
  const deck = fromText(silvie.replace('Reduce to Ashes', 'Reduce to Ash'), 'STANDARD');

  it('gera as seções oficiais na ordem do ruleset, com "quantidade nome"', () => {
    const { output, warnings } = omnidex(deck);
    expect(warnings).toEqual([]);
    const lines = output.split('\n');
    expect(lines.filter((l) => l.startsWith('#'))).toEqual([
      '# Material Deck',
      '# Main Deck',
      '# Sideboard',
    ]);
    expect(lines).toContain("1 Gaia's Blessing");
    expect(lines).toContain('1 Silvie, Wilds Whisperer');
    expect(lines).toContain('4 Slime Eruption');
    expect(output.endsWith('\n')).toBe(true);
  });

  it('ida e volta preserva zonas e quantidades (todas as decklists do oráculo)', () => {
    for (const c of oracle.cases) {
      const original = fromText(c.raw, c.format);
      const zones = omnidexExportZones(original, ruleset(c.format));
      const again = fromText(omnidex(original, zones).output, c.format);
      expect(contents(again)).toEqual(contents(original));
    }
  });

  it('Tokens e Maybeboard só entram se escolhidos, com aviso', () => {
    let withExtras = addCard(deck, 'maybeboard', { cardId: cards[0]?.id ?? '', name: 'x' }, 1);
    const token = cards.find((c) => c.name === 'Atmos Shield');
    if (!token) throw new Error('fixture');
    withExtras = addCard(withExtras, 'tokens', { cardId: token.id, name: token.name }, 2);
    expect(omnidex(withExtras).output).not.toContain('# Maybeboard');
    expect(omnidex(withExtras).output).not.toContain('# Tokens');
    const all = omnidex(withExtras, omnidexExportZones(withExtras, ruleset('STANDARD')));
    expect(all.output).toContain('# Tokens\n2 Atmos Shield');
    expect(all.output).toContain('# Maybeboard');
    expect(all.warnings.map((w) => w.zone)).toEqual(['tokens', 'maybeboard']);
  });

  it('avisa sobre nomes ambíguos e cartas fora do catálogo', () => {
    const nameless = cards.find((c) => c.name === 'Nameless Champion');
    if (!nameless) throw new Error('fixture');
    let d = addCard(deck, 'material', { cardId: nameless.id, name: nameless.name }, 1);
    d = addCard(d, 'main', { cardId: 'naoexiste0', name: 'Carta Antiga' }, 2);
    const { output, warnings } = omnidex(d);
    expect(output).toContain('2 Carta Antiga');
    expect(warnings.map((w) => w.code).sort()).toEqual(['ambiguous-name', 'card-not-in-catalog']);
  });

  it('deck vazio gera texto vazio', () => {
    const empty = fromText('# Main Deck\n1 Slime Eruption', 'STANDARD');
    expect(omnidex(empty, []).output).toBe('');
  });
});

describe('código do deck', () => {
  const base = fromText(silvie.replace('Reduce to Ashes', 'Reduce to Ash'), 'STANDARD');
  const spirit = cards.find((c) => c.name === 'Spirit of Fire');
  if (!spirit) throw new Error('fixture');
  const altEdition = spirit.editions[0]?.id ?? '';

  it('ida e volta preserva zonas, quantidades, edições, nome e formato', () => {
    let deck = setEdition(base, 'material', spirit.id, altEdition);
    deck = addCard(deck, 'maybeboard', { cardId: spirit.id, name: spirit.name }, 3);
    deck = { ...deck, name: 'Silvie; "Slime" ção' };
    const code = encodeDeckCode(deck);
    expect(code.startsWith(`${DECK_CODE_PREFIX};`)).toBe(true);
    expect(isDeckCode(`  ${code}\n`)).toBe(true);
    const preview = parseDeckCode(code, lookup);
    expect(preview.issues).toEqual([]);
    expect(preview.deckName).toBe('Silvie; "Slime" ção');
    expect(suggestedImportFormat(preview, 'DRAFT')).toBe('STANDARD');
    const { deck: again } = build(preview, 'STANDARD');
    expect(contents(again)).toEqual(contents(deck));
    expect(again.zones.material.find((e) => e.cardId === spirit.id)?.editionId).toBe(altEdition);
  });

  it('backup de vários decks: um código por linha, ida e volta', () => {
    const other = { ...base, name: 'Outro deck' };
    const backup = encodeDeckBackup([base, other]);
    const codes = splitDeckCodes(`texto solto
${backup}

`);
    expect(codes).toEqual([encodeDeckCode(base), encodeDeckCode(other)]);
    expect(parseDeckCode(codes[1] ?? '', lookup).deckName).toBe('Outro deck');
    expect(splitDeckCodes('1 Slime Eruption')).toEqual([]);
  });

  it('é compacto e ignora espaços e quebras de linha', () => {
    const code = encodeDeckCode(setNotes(base, 'notas longas '.repeat(50)));
    expect(code.length).toBeLessThan(500);
    const wrapped = code.replace(/(.{60})/g, '$1\n ');
    expect(contents(build(parseDeckCode(wrapped, lookup), 'STANDARD').deck)).toEqual(
      contents(base),
    );
  });

  it('carta fora do catálogo aparece como não reconhecida (não some)', () => {
    const preview = parseDeckCode(
      `${DECK_CODE_PREFIX};x;STANDARD;Dnaoexiste04,${spirit.id}1`,
      lookup,
    );
    expect(preview.issues.map((i) => `${i.line}:${i.code}`)).toEqual(['1:CARD_NOT_FOUND']);
    const { deck, skipped } = build(preview, 'STANDARD');
    expect(skipped.map((s) => s.rawName)).toEqual(['Unknown card (naoexiste0)']);
    expect(deck.zones.main.map((e) => e.cardId)).toEqual([spirit.id]);
  });

  it('códigos inválidos dão erro claro, sem cartas', () => {
    for (const [code, message, ptMessage] of [
      ['GADB9;x;STANDARD;D', 'version', 'versão'],
      ['nada', 'Invalid', 'inválido'],
      ['GADB1;x;;Dabc', 'missing format', 'formato ausente'],
      ['GADB1;x;STANDARD;Qabcdefghij1', 'zone', 'zona'],
      ['GADB1;x;STANDARD;Dabc1', 'entry', 'entrada'],
      ['GADB1;x;STANDARD;Dabcdefghij0', 'entry', 'entrada'],
      ['GADB1;%E0%A4%A;STANDARD', 'corrupted', 'corrompido'],
    ] as const) {
      const preview = parseDeckCode(code, lookup);
      expect(preview.candidates).toEqual([]);
      expect(preview.issues[0]?.severity).toBe('error');
      expect(preview.issues[0]?.message).toContain(message);
      expect(parseDeckCode(code, lookup, 'pt-BR').issues[0]?.message).toContain(ptMessage);
    }
  });
});
