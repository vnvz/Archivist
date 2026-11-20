import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets.json';
import cardsFixture from '../../test/fixtures/validation-cards.json';
import oracle from '../../test/fixtures/validation-oracle.json';
import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard } from '../domain/card';
import { createDeck, type Deck } from '../domain/deck';
import { addCard } from '../domain/deck-ops';
import type { Locale } from '../i18n';
import { createCardLookup } from '../interchange/card-lookup';
import { buildImportedDeck, omnidexSections, parseOmnidexText } from '../interchange/omnidex-text';
import {
  sideboardPointsSummary,
  validateDeck,
  type ValidationIssue,
  type ValidationReport,
} from './validate-deck';

const rulesets = rulesetsFixture as unknown as Record<string, DeckRuleset>;
const cards = cardsFixture as unknown as CatalogCard[];
const byId = new Map(cards.map((c) => [c.id, c]));
const lookup = createCardLookup(cards);
const sections = omnidexSections(rulesets);
const NOW = '2026-11-13T00:00:00.000Z';

const card = (name: string) => {
  const found = cards.find((c) => c.name === name);
  if (!found) throw new Error(`carta ausente da fixture: ${name}`);
  return found;
};

function deckFromText(raw: string, format: string): Deck {
  const preview = parseOmnidexText(raw, lookup, sections);
  const { deck, skipped } = buildImportedDeck({
    preview,
    choices: new Map(),
    id: 'teste',
    name: 'teste',
    format,
    now: NOW,
  });
  if (skipped.length > 0)
    throw new Error(`linhas não importadas: ${skipped.map((s) => s.rawName)}`);
  return deck;
}

const validate = (
  deck: Deck,
  ruleset: DeckRuleset | null = rulesets[deck.format] ?? null,
  locale: Locale = 'en',
) => validateDeck(deck, { ruleset, getCard: (id) => byId.get(id), locale });

/** Erros comparáveis aos do oficial: código + carta (quando o oficial informa) ou zona. */
const CARD_CODES = new Set(['QUANTITY_LIMIT', 'LEGALITY_LIMIT', 'INCORRECT_DECK']);
const ourKeys = (report: ValidationReport) =>
  report.issues
    .filter((i) => i.severity === 'error')
    .map((i: ValidationIssue) => {
      const code = i.code === 'TYPE_COUNT' ? 'QUANTITY_LIMIT' : i.code;
      const ref = CARD_CODES.has(i.code) ? i.cards[0]?.name : i.zone;
      return `${code}|${ref}`;
    })
    .sort();
const officialKeys = (errors: readonly { code: string; deck?: string; card?: string }[]) =>
  errors.map((e) => `${e.code}|${e.card ?? e.deck}`).sort();

describe(`validador oficial como oráculo (${oracle.capturedAt}, ${oracle.cases.length} casos)`, () => {
  for (const c of oracle.cases) {
    it(c.id, () => {
      const report = validate(deckFromText(c.raw, c.format));
      expect(report.status).toBe(c.official.valid ? 'valid' : 'invalid');
      expect(ourKeys(report)).toEqual(officialKeys(c.official.errors));
    });
  }
});

describe('mensagens e detalhes', () => {
  const silvie = oracle.cases.find((c) => c.id === 'standard-valido');
  if (!silvie) throw new Error('caso base ausente');

  it('deck válido não tem erros nem avisos', () => {
    const report = validate(deckFromText(silvie.raw, 'STANDARD'));
    expect(report.issues).toEqual([]);
  });

  const findIn = (locale: Locale) => (id: string) => {
    const c = oracle.cases.find((x) => x.id === id);
    if (!c) throw new Error(id);
    return validate(deckFromText(c.raw, c.format), undefined, locale).issues.filter(
      (i) => i.severity === 'error',
    );
  };

  it('mensagens em inglês (padrão) explicam a regra e citam as cartas', () => {
    const find = findIn('en');
    expect(find('standard-main-59')[0]?.message).toBe(
      'Main Deck has 59 cards; it must have at least 60.',
    );
    expect(find('standard-2-divine-relic')[0]?.message).toBe(
      'Material Deck can have at most 1 card with "Divine Relic" in the text (has 2: Art of War, Imperial Seal).',
    );
    expect(find('standard-sem-spirit-nivel-0')[0]?.message).toBe(
      'Material Deck needs at least 1 level 0 Spirit Champion card (has 0).',
    );
    expect(find('standard-5-copias-main-e-sideboard')[0]?.message).toBe(
      'Slime Eruption: 5 copies (Main Deck + Sideboard); in Main Deck, the maximum is 4.',
    );
    expect(find('standard-banida-no-sideboard')[0]?.message).toBe(
      'Lost in Thought is banned in this format.',
    );
    expect(find('pantheon-dois-lesser-boons').map((i) => i.message)).toEqual([
      'Pantheon needs exactly 1 Lesser Boon card (has 2).',
      'Pantheon needs exactly 1 Greater Boon card (has 0).',
    ]);
    const points = find('standard-sideboard-16-pontos').find((i) => i.code === 'POINTS_LIMIT');
    expect(points?.message).toStartWith('Sideboard adds up to 20 points; the maximum is 15.');
  });

  it('mensagens em português explicam a regra e citam as cartas', () => {
    const find = findIn('pt-BR');
    expect(find('standard-main-59')[0]?.message).toBe(
      'Main Deck tem 59 cartas; deve ter ao menos 60.',
    );
    expect(find('standard-2-divine-relic')[0]?.message).toBe(
      'Material Deck pode ter no máximo 1 carta com "Divine Relic" no texto (há 2: Art of War, Imperial Seal).',
    );
    expect(find('standard-sem-spirit-nivel-0')[0]?.message).toBe(
      'Material Deck precisa de ao menos 1 carta do tipo Champion, da classe Spirit, de nível 0 (há 0).',
    );
    expect(find('standard-5-copias-main-e-sideboard')[0]?.message).toBe(
      'Slime Eruption: 5 cópias (Main Deck + Sideboard); em Main Deck, o máximo é 4.',
    );
    expect(find('standard-banida-no-sideboard')[0]?.message).toBe(
      'Lost in Thought está banida neste formato.',
    );
    expect(find('pantheon-dois-lesser-boons').map((i) => i.message)).toEqual([
      'Pantheon precisa de exatamente 1 carta do tipo Lesser Boon (há 2).',
      'Pantheon precisa de exatamente 1 carta do tipo Greater Boon (há 0).',
    ]);
    const points = find('standard-sideboard-16-pontos').find((i) => i.code === 'POINTS_LIMIT');
    expect(points?.message).toStartWith('Sideboard soma 20 pontos; o máximo é 15.');
  });

  it('Tokens e Maybeboard ficam fora da validação (apenas informados)', () => {
    let deck = deckFromText(silvie.raw, 'STANDARD');
    deck = addCard(
      deck,
      'maybeboard',
      { cardId: card('Lost in Thought').id, name: 'Lost in Thought' },
      9,
    );
    deck = addCard(deck, 'tokens', { cardId: card('Atmos Shield').id, name: 'Atmos Shield' }, 2);
    const report = validate(deck);
    expect(report.status).toBe('valid');
    expect(report.issues.map((i) => `${i.severity}:${i.code}:${i.zone}`)).toEqual([
      'info:EXCLUDED_ZONE:tokens',
      'info:EXCLUDED_ZONE:maybeboard',
    ]);
  });
});

describe('validação incompleta nunca é declarada válida', () => {
  const base = () => {
    const c = oracle.cases.find((x) => x.id === 'standard-valido');
    if (!c) throw new Error('caso base ausente');
    return deckFromText(c.raw, 'STANDARD');
  };

  it('sem ruleset (catálogo não carregado)', () => {
    const report = validate(base(), null);
    expect(report.status).toBe('incomplete');
    expect(report.issues.map((i) => i.code)).toEqual(['NO_RULESET']);
  });

  it('carta fora do catálogo', () => {
    const deck = addCard(base(), 'main', { cardId: 'naoexiste0', name: 'Carta Removida' }, 1);
    const report = validate(deck);
    expect(report.status).toBe('incomplete');
    expect(report.issues[0]).toMatchObject({ code: 'CARD_NOT_FOUND', severity: 'warning' });
    expect(report.issues[0]?.message).toContain('Carta Removida');
  });

  it('chave desconhecida no ruleset', () => {
    const standard = rulesets['STANDARD'] as DeckRuleset;
    const changed: DeckRuleset = {
      ...standard,
      decks: { ...standard.decks, main: { ...standard.decks['main'], novaRegra: true } },
    };
    const report = validate(base(), changed);
    expect(report.status).toBe('incomplete');
    expect(report.issues.map((i) => i.code)).toEqual(['UNKNOWN_RULE']);
  });

  it('chave desconhecida em uma exigência', () => {
    const standard = rulesets['STANDARD'] as DeckRuleset;
    const material = standard.decks['material'] ?? {};
    const changed: DeckRuleset = {
      ...standard,
      decks: {
        ...standard.decks,
        material: { ...material, expect: [{ count: { '>=': 1 }, rarity: 5 }] },
      },
    };
    expect(validate(base(), changed).status).toBe('incomplete');
  });

  it('erros continuam tornando o deck inválido mesmo com lacunas', () => {
    const deck = addCard(
      createDeck({ id: 'x', name: 'x', format: 'STANDARD', now: NOW }),
      'main',
      { cardId: 'naoexiste0', name: 'Carta Removida' },
      1,
    );
    expect(validate(deck).status).toBe('invalid');
  });
});

describe('sideboardPointsSummary (F05: mesma soma da validação)', () => {
  const getCard = (id: string) => byId.get(id);
  const sideboardOnly = (raw: string, format = 'STANDARD') =>
    deckFromText(`# Sideboard\n${raw}`, format);

  it('carta de origem Main vale 1, de origem Material vale 3', () => {
    const deck = sideboardOnly('1 Creative Tinder\n1 Tariff Ring\n');
    expect(sideboardPointsSummary(deck, getCard, rulesets['STANDARD'])).toEqual({
      points: 4,
      limit: 15,
      incomplete: false,
      cards: 2,
    });
  });

  it('o limite vem do ruleset e a soma é a mesma do POINTS_LIMIT oficial (20/15)', () => {
    const c = oracle.cases.find((x) => x.id === 'standard-sideboard-16-pontos')!;
    const deck = deckFromText(c.raw, c.format);
    const summary = sideboardPointsSummary(deck, getCard, rulesets['STANDARD']);
    expect(summary).toMatchObject({ points: 20, limit: 15, cards: 12 });
    const official = c.official.errors.find((e) => e.code === 'POINTS_LIMIT') as {
      message?: string;
    };
    expect(official.message).toBe('20/15');

    const custom = structuredClone(rulesets['STANDARD']!) as {
      decks: Record<string, Record<string, unknown>>;
    };
    custom.decks['sideboard']!['points'] = { '<=': 10 };
    expect(sideboardPointsSummary(deck, getCard, custom as unknown as DeckRuleset)?.limit).toBe(10);
  });

  it('sem limite de pontos (Draft), sem sideboard (Pantheon) ou sem ruleset: null', () => {
    const deck = sideboardOnly('1 Creative Tinder\n');
    expect(sideboardPointsSummary(deck, getCard, rulesets['DRAFT'])).toBeNull();
    expect(sideboardPointsSummary(deck, getCard, rulesets['PANTHEON'])).toBeNull();
    expect(sideboardPointsSummary(deck, getCard, null)).toBeNull();
  });

  it('carta fora do catálogo deixa o resumo incompleto', () => {
    const deck = sideboardOnly('1 Creative Tinder\n');
    const summary = sideboardPointsSummary(deck, () => undefined, rulesets['STANDARD']);
    expect(summary).toMatchObject({ points: 0, incomplete: true, cards: 1 });
  });
});
