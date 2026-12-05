import { describe, expect, it } from 'bun:test';
import { DECK_SCHEMA_VERSION, countZone, createDeck, type Deck } from './deck';
import { LEGALITY_ZONES, ZONE_IDS, ZONES, isZoneId } from './zones';

const NOW = '2026-11-13T00:00:00.000Z';

describe('createDeck', () => {
  it('cria um deck vazio com todas as zonas e metadados', () => {
    const deck = createDeck({ id: 'd1', name: 'Teste', format: 'STANDARD', now: NOW });

    expect(deck.schemaVersion).toBe(DECK_SCHEMA_VERSION);
    expect(deck.createdAt).toBe(NOW);
    expect(deck.updatedAt).toBe(NOW);
    expect(Object.keys(deck.zones).sort()).toEqual([...ZONE_IDS].sort());
    for (const zone of ZONE_IDS) expect(deck.zones[zone]).toEqual([]);
  });

  it('não compartilha arrays de zona entre decks', () => {
    const a = createDeck({ id: 'a', name: 'A', format: 'STANDARD', now: NOW });
    const b = createDeck({ id: 'b', name: 'B', format: 'STANDARD', now: NOW });
    expect(a.zones.main).not.toBe(b.zones.main);
  });
});

describe('countZone', () => {
  it('soma quantidades apenas da zona pedida', () => {
    const base = createDeck({ id: 'd', name: 'D', format: 'STANDARD', now: NOW });
    const deck: Deck = {
      ...base,
      zones: {
        ...base.zones,
        main: [
          { cardId: 'm3zkl7lpvn', quantity: 4, nameSnapshot: 'Slime Eruption', editionId: null },
          { cardId: 'egbscxwjbq', quantity: 2, nameSnapshot: 'Lost in Thought', editionId: null },
        ],
        maybeboard: [
          { cardId: 'egbscxwjbq', quantity: 3, nameSnapshot: 'Lost in Thought', editionId: null },
        ],
      },
    };
    expect(countZone(deck, 'main')).toBe(6);
    expect(countZone(deck, 'maybeboard')).toBe(3);
    expect(countZone(deck, 'sideboard')).toBe(0);
  });
});

describe('zonas', () => {
  it('Maybeboard não é oficial e não participa da legalidade', () => {
    expect(ZONES.maybeboard.official).toBe(false);
    expect(LEGALITY_ZONES).not.toContain('maybeboard');
    expect(LEGALITY_ZONES).toEqual(['main', 'material', 'sideboard', 'pantheon', 'song']);
  });

  it('isZoneId reconhece apenas zonas conhecidas', () => {
    expect(isZoneId('main')).toBe(true);
    expect(isZoneId('Main Deck')).toBe(false);
    expect(isZoneId(undefined)).toBe(false);
  });
});
