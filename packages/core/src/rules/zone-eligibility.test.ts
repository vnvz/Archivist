import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets.json';
import cardsFixture from '../../test/fixtures/catalog-cards.json';
import zoneCardsFixture from '../../test/fixtures/zone-cards.json';
import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard } from '../domain/card';
import {
  autoZoneForCard,
  cardZoneEligibility,
  checkZoneMove,
  sideboardHomeZone,
} from './zone-eligibility';

const rulesets = rulesetsFixture as unknown as Record<string, DeckRuleset>;
const STANDARD = rulesets['STANDARD'] as DeckRuleset;
const PANTHEON = rulesets['PANTHEON'] as DeckRuleset;
const DRAFT = rulesets['DRAFT'] as DeckRuleset;

const cards = [...cardsFixture, ...zoneCardsFixture] as unknown as CatalogCard[];
const card = (name: string) => {
  const found = cards.find((c) => c.name === name);
  if (!found) throw new Error(`carta ausente da fixture: ${name}`);
  return found;
};

describe('cardZoneEligibility (ruleset oficial)', () => {
  it('Champion (custo de memória) só no Material', () => {
    const spirit = card('Spirit of Fire');
    expect(cardZoneEligibility(spirit, 'material', STANDARD)).toBe('allowed');
    expect(cardZoneEligibility(spirit, 'main', STANDARD)).toBe('not-allowed');
  });

  it('Regalia (custo de memória) só no Material', () => {
    const regalia = card('Fabled Azurite Fatestone');
    expect(cardZoneEligibility(regalia, 'material', STANDARD)).toBe('allowed');
    expect(cardZoneEligibility(regalia, 'main', STANDARD)).toBe('not-allowed');
  });

  it('Action (custo de reserva) só no Main', () => {
    const action = card('Slime Eruption');
    expect(cardZoneEligibility(action, 'main', STANDARD)).toBe('allowed');
    expect(cardZoneEligibility(action, 'material', STANDARD)).toBe('not-allowed');
  });

  it('Token e Mastery não entram em Main nem Material', () => {
    for (const name of ['Atmos Shield', 'Divine Comedy']) {
      expect(cardZoneEligibility(card(name), 'main', STANDARD)).toBe('not-allowed');
      expect(cardZoneEligibility(card(name), 'material', STANDARD)).toBe('not-allowed');
    }
  });

  it('zona Tokens aceita só TOKEN, MASTERY e STATUS', () => {
    expect(cardZoneEligibility(card('Atmos Shield'), 'tokens', STANDARD)).toBe('allowed');
    expect(cardZoneEligibility(card('Divine Comedy'), 'tokens', STANDARD)).toBe('allowed');
    expect(cardZoneEligibility(card('Slime Eruption'), 'tokens', STANDARD)).toBe('not-allowed');
    expect(cardZoneEligibility(card('Spirit of Fire'), 'tokens', STANDARD)).toBe('not-allowed');
  });

  it('Maybeboard aceita qualquer carta', () => {
    for (const c of cards) expect(cardZoneEligibility(c, 'maybeboard', STANDARD)).toBe('allowed');
  });

  it('Sideboard aceita só cartas de Main ou Material (como o validador oficial)', () => {
    for (const name of ['Slime Eruption', 'Spirit of Fire', 'Fabled Azurite Fatestone']) {
      expect(cardZoneEligibility(card(name), 'sideboard', STANDARD)).toBe('allowed');
      expect(cardZoneEligibility(card(name), 'sideboard', DRAFT)).toBe('allowed');
    }
    for (const name of ['Atmos Shield', 'Divine Comedy']) {
      expect(cardZoneEligibility(card(name), 'sideboard', STANDARD)).toBe('not-allowed');
    }
    expect(sideboardHomeZone(card('Slime Eruption'), STANDARD)).toBe('main');
    expect(sideboardHomeZone(card('Spirit of Fire'), STANDARD)).toBe('material');
    expect(sideboardHomeZone(card('Atmos Shield'), STANDARD)).toBe('none');
  });

  it('Pantheon não tem sideboard', () => {
    expect(cardZoneEligibility(card('Slime Eruption'), 'sideboard', PANTHEON)).toBe('not-allowed');
  });

  it('zona inexistente no ruleset não é permitida', () => {
    expect(cardZoneEligibility(card('Lesser Boon of Agni'), 'pantheon', STANDARD)).toBe(
      'not-allowed',
    );
  });

  it('Boons entram na zona Pantheon do formato Pantheon', () => {
    expect(cardZoneEligibility(card('Lesser Boon of Agni'), 'pantheon', PANTHEON)).toBe('allowed');
    expect(cardZoneEligibility(card('Greater Boon of Astraeus'), 'pantheon', PANTHEON)).toBe(
      'allowed',
    );
    expect(cardZoneEligibility(card('Slime Eruption'), 'pantheon', PANTHEON)).toBe('not-allowed');
  });

  it('chave desconhecida no ruleset ⇒ unknown (não adivinha)', () => {
    const odd: DeckRuleset = {
      ...STANDARD,
      decks: { ...STANDARD.decks, main: { whitelist: [{ rarity: 5 }] } },
    };
    expect(cardZoneEligibility(card('Slime Eruption'), 'main', odd)).toBe('unknown');
  });
});

describe('autoZoneForCard', () => {
  it('direciona cada carta para a zona que o ruleset aceita', () => {
    expect(autoZoneForCard(card('Spirit of Fire'), 'STANDARD', STANDARD)).toBe('material');
    expect(autoZoneForCard(card('Fabled Azurite Fatestone'), 'DRAFT', DRAFT)).toBe('material');
    expect(autoZoneForCard(card('Slime Eruption'), 'STANDARD', STANDARD)).toBe('main');
  });

  it('Boons: Main no Standard, zona Pantheon no Pantheon', () => {
    expect(autoZoneForCard(card('Lesser Boon of Agni'), 'STANDARD', STANDARD)).toBe('main');
    expect(autoZoneForCard(card('Lesser Boon of Agni'), 'PANTHEON', PANTHEON)).toBe('pantheon');
  });

  it('Token e Mastery vão para a zona Tokens', () => {
    expect(autoZoneForCard(card('Atmos Shield'), 'STANDARD', STANDARD)).toBe('tokens');
    expect(autoZoneForCard(card('Divine Comedy'), 'PANTHEON', PANTHEON)).toBe('tokens');
  });
});

describe('checkZoneMove', () => {
  it('bloqueia Main ↔ Material mesmo sem carta ou ruleset', () => {
    expect(checkZoneMove(null, 'main', 'material', null)).toBe('main-material');
    expect(checkZoneMove(null, 'material', 'main', null)).toBe('main-material');
    expect(checkZoneMove(card('Slime Eruption'), 'main', 'material', STANDARD)).toBe(
      'main-material',
    );
    expect(checkZoneMove(card('Spirit of Fire'), 'material', 'main', STANDARD)).toBe(
      'main-material',
    );
  });

  it('permite Main/Material ↔ Sideboard e Maybeboard', () => {
    expect(checkZoneMove(card('Slime Eruption'), 'main', 'sideboard', STANDARD)).toBe('allowed');
    expect(checkZoneMove(card('Spirit of Fire'), 'material', 'sideboard', STANDARD)).toBe(
      'allowed',
    );
    expect(checkZoneMove(card('Spirit of Fire'), 'sideboard', 'material', STANDARD)).toBe(
      'allowed',
    );
    expect(checkZoneMove(card('Slime Eruption'), 'material', 'maybeboard', STANDARD)).toBe(
      'allowed',
    );
  });

  it('do Sideboard/Maybeboard/catálogo segue a elegibilidade do ruleset', () => {
    expect(checkZoneMove(card('Spirit of Fire'), 'sideboard', 'main', STANDARD)).toBe(
      'not-allowed',
    );
    expect(checkZoneMove(card('Slime Eruption'), 'maybeboard', 'material', STANDARD)).toBe(
      'not-allowed',
    );
    expect(checkZoneMove(card('Slime Eruption'), null, 'main', STANDARD)).toBe('allowed');
    expect(checkZoneMove(card('Spirit of Fire'), null, 'main', STANDARD)).toBe('not-allowed');
    expect(checkZoneMove(card('Spirit of Fire'), null, 'sideboard', STANDARD)).toBe('allowed');
  });

  it('mesma zona não é movimentação', () => {
    expect(checkZoneMove(card('Slime Eruption'), 'main', 'main', STANDARD)).toBe('same-zone');
  });
});
