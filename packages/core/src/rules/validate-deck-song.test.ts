import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets-2026-12.json';
import songCards from '../../test/fixtures/song-cards.json';
import cardsFixture from '../../test/fixtures/validation-cards.json';
import oracle from '../../test/fixtures/validation-oracle.json';
import oracle202612 from '../../test/fixtures/validation-oracle-2026-12.json';
import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard } from '../domain/card';
import type { Deck } from '../domain/deck';
import { createCardLookup } from '../interchange/card-lookup';
import { buildImportedDeck, omnidexSections, parseOmnidexText } from '../interchange/omnidex-text';
import { encodeDeckCode, parseDeckCode } from '../interchange/deck-code';
import { exportOmnidexText, omnidexDefaultZones } from '../interchange/omnidex-text-export';
import { validateDeck, type ValidationReport } from './validate-deck';
import { autoZoneForCard, cardZoneEligibility } from './zone-eligibility';
import { visibleZones, zoneUnlockCards, zoneUnlockState } from './zone-unlock';

/**
 * Ruleset de 2026-12-05, com a zona `song` (Song Deck), que o app ainda não monta.
 * Oráculo: `validation-oracle-2026-12.json` (validador oficial, mesma data).
 */
const rulesets = rulesetsFixture as unknown as Record<string, DeckRuleset>;
const cards = [...cardsFixture, ...songCards] as unknown as CatalogCard[];
const byId = new Map(cards.map((c) => [c.id, c]));
const lookup = createCardLookup(cards);
const sections = omnidexSections(rulesets);
const chromatic = cards.find((c) => c.name === 'Chromatic')!;

function deckFromText(raw: string, format: string): Deck {
  const { deck, skipped } = buildImportedDeck({
    preview: parseOmnidexText(raw, lookup, sections),
    choices: new Map(),
    id: 'teste',
    name: 'teste',
    format,
    now: '2026-12-05T00:00:00.000Z',
  });
  if (skipped.length > 0) throw new Error(`não importadas: ${skipped.map((s) => s.rawName)}`);
  return deck;
}

const validate = (deck: Deck): ValidationReport =>
  validateDeck(deck, {
    ruleset: rulesets[deck.format] ?? null,
    getCard: (id) => byId.get(id),
    locale: 'en',
  });

const errorKeys = (report: ValidationReport) =>
  report.issues
    .filter((i) => i.severity === 'error')
    .map((i) => `${i.code}:${i.cards[0]?.name ?? i.zone}`)
    .sort();

const officialCase = (id: string) => {
  const c = oracle202612.cases.find((x) => x.id === id);
  if (!c) throw new Error(`caso ausente: ${id}`);
  return c;
};

describe('zona song do ruleset (2026-12-05)', () => {
  it('o ruleset oficial tem mesmo a zona song', () => {
    expect(Object.keys(rulesets['STANDARD']!.decks)).toContain('song');
  });

  it('um deck sem Song Deck continua válido, como no validador oficial', () => {
    const c = officialCase('standard-valido-com-song-deck');
    expect(c.official.valid).toBe(true);
    const report = validate(deckFromText(c.raw, c.format));
    expect(report.status).toBe('valid');
    expect(report.issues).toEqual([]);
  });

  it('os 26 casos do oráculo de 2026-11-13 mantêm o status com o ruleset novo', () => {
    for (const c of oracle.cases) {
      const report = validate(deckFromText(c.raw, c.format));
      expect([c.id, report.status]).toEqual([c.id, c.official.valid ? 'valid' : 'invalid']);
    }
  });

  it('Song no Main: os mesmos erros do oficial (zona errada e legalidade)', () => {
    const c = officialCase('song-no-main');
    const report = validate(deckFromText(c.raw, c.format));
    expect(report.status).toBe('invalid');
    expect(errorKeys(report)).toEqual(['INCORRECT_DECK:Chromatic', 'LEGALITY_LIMIT:Chromatic']);
  });

  it('Song no Sideboard: vale os 3 pontos do Song Deck, como no oficial (16/15)', () => {
    const c = officialCase('song-no-sideboard');
    expect(c.official.errors.map((e) => e.code)).toEqual(['POINTS_LIMIT', 'LEGALITY_LIMIT']);
    const report = validate(deckFromText(c.raw, c.format));
    expect(report.status).toBe('invalid');
    expect(errorKeys(report)).toEqual(['LEGALITY_LIMIT:Chromatic', 'POINTS_LIMIT:sideboard']);
    expect(report.issues.find((i) => i.code === 'POINTS_LIMIT')?.message).toContain('16');
    expect(cardZoneEligibility(chromatic, 'sideboard', rulesets['STANDARD']!)).toBe('allowed');
  });

  describe('Song Deck liberado pela Casella, Volant Songstress (Draft, oráculo de 2026-12-05)', () => {
    const draftCases = oracle202612.cases.filter((c) => c.format === 'DRAFT');

    it('há casos de Draft no oráculo', () => {
      expect(draftCases.length).toBe(6);
    });

    for (const c of draftCases) {
      it(`${c.id}: mesmo resultado e mesmos erros do oficial`, () => {
        const deck = deckFromText(c.raw, c.format);
        const report = validate(deck);
        expect(report.status).toBe(c.official.valid ? 'valid' : 'invalid');
        // Erro de zona trancada: o oficial não cita carta; o app aponta as cartas da zona.
        const ours = report.issues
          .filter((i) => i.severity === 'error')
          .map((i) =>
            i.code === 'INCORRECT_DECK' && i.message.includes('Casella')
              ? `${i.code}:${i.zone}`
              : `${i.code}:${i.code === 'QUANTITY_LIMIT' || i.code === 'INCORRECT_DECK' ? i.cards[0]?.name : i.zone}`,
          )
          .sort();
        const official = (c.official.errors as { code: string; deck?: string; card?: string }[])
          .map((e) => `${e.code}:${e.card ?? e.deck}`)
          .sort();
        expect(ours).toEqual(official);
      });
    }

    it('a mensagem da zona trancada diz qual carta libera e onde', () => {
      const report = validate(deckFromText(officialCase('draft-songs-sem-casella').raw, 'DRAFT'));
      const issue = report.issues.find((i) => i.code === 'INCORRECT_DECK');
      expect(issue?.message).toBe(
        'Song Deck can only be used with Casella, Volant Songstress in the Material Deck.',
      );
      expect(issue?.cards.map((c) => c.name)).toEqual(['Chromatic', 'Re:Spark']);
    });
  });

  it('token no Sideboard continua INCORRECT_DECK mesmo com a regra de Song desconhecida', () => {
    const c = officialCase('token-no-sideboard');
    const report = validate(deckFromText(c.raw, c.format));
    expect(report.status).toBe('invalid');
    expect(errorKeys(report)).toEqual(['INCORRECT_DECK:Atmos Shield']);
  });
});

describe('Song Deck como zona do deck', () => {
  const standard = rulesets['STANDARD']!;
  const withCasella = deckFromText(officialCase('draft-casella-com-songs').raw, 'DRAFT');
  const withoutCasella = deckFromText(officialCase('draft-songs-sem-casella').raw, 'DRAFT');
  const casellaOnly = deckFromText(officialCase('draft-casella-sem-songs').raw, 'DRAFT');
  const plain = deckFromText(officialCase('standard-valido-com-song-deck').raw, 'STANDARD');

  it('a importação do texto do Omnidex põe "# Song Deck" na zona song', () => {
    expect(withCasella.zones.song.map((e) => e.nameSnapshot)).toEqual(['Chromatic', 'Re:Spark']);
  });

  it('o editor mostra o Song Deck só com a Casella Lv.1 no Material ou com cartas nele', () => {
    expect(visibleZones(plain, standard)).not.toContain('song');
    expect(visibleZones(casellaOnly, rulesets['DRAFT'])).toContain('song');
    // Sem a Casella, mas com Songs: a zona aparece (carta nunca some); a validação acusa.
    expect(visibleZones(withoutCasella, rulesets['DRAFT'])).toContain('song');
    // Sem ruleset (catálogo não carregado): só com cartas.
    expect(visibleZones(casellaOnly, null)).not.toContain('song');
    expect(visibleZones(withCasella, null)).toContain('song');
    // Pantheon não tem Song Deck.
    expect(
      visibleZones({ ...casellaOnly, format: 'PANTHEON' }, rulesets['PANTHEON']),
    ).not.toContain('song');
  });

  it('a liberação lê o unlock do ruleset (Casella, Volant Songstress no Material)', () => {
    expect(zoneUnlockCards('song', standard)).toEqual(['Casella, Volant Songstress']);
    expect(zoneUnlockState('song', casellaOnly.zones, standard)).toBe('unlocked');
    expect(zoneUnlockState('song', plain.zones, standard)).toBe('locked');
    expect(zoneUnlockState('main', plain.zones, standard)).toBe('unlocked');
  });

  it('"Adicionar ao deck" leva uma Song para o Song Deck', () => {
    expect(autoZoneForCard(chromatic, 'STANDARD', standard)).toBe('song');
    expect(autoZoneForCard(chromatic, 'PANTHEON', rulesets['PANTHEON']!)).toBeNull();
  });

  it('exporta "# Song Deck" para o Omnidex e importa de volta igual', () => {
    const { output } = exportOmnidexText({
      deck: withCasella,
      lookup,
      ruleset: rulesets['DRAFT']!,
      zones: omnidexDefaultZones(withCasella, rulesets['DRAFT']!),
    });
    expect(output).toContain('# Song Deck\n1 Chromatic\n1 Re:Spark');
    const again = deckFromText(output, 'DRAFT');
    expect(again.zones.song).toEqual(withCasella.zones.song);
  });

  it('o código do deck leva a zona song (letra N) ida e volta', () => {
    const code = encodeDeckCode(withCasella);
    expect(code).toMatch(/;N/);
    const preview = parseDeckCode(code, lookup);
    expect(preview.issues).toEqual([]);
    const { deck } = buildImportedDeck({
      preview,
      choices: new Map(),
      id: 'x',
      name: 'x',
      format: 'DRAFT',
      now: '2026-12-05T00:00:00.000Z',
    });
    expect(deck.zones.song).toEqual(withCasella.zones.song);
  });
});
