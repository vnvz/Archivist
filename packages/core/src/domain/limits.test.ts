/* eslint-disable @typescript-eslint/no-explicit-any -- os casos editam registros JSON
   arbitrários, como faria quem adultera o armazenamento do navegador. */
import { describe, expect, it } from 'bun:test';
import { createDeck } from './deck';
import { DeckOperationError, addCard, setNotes, setQuantity } from './deck-ops';
import { parseStoredDeck } from './deck-schema';
import { RECORD_LIMITS } from './limits';
import { createTierlist } from './tierlist';
import { parseStoredTierlist } from './tierlist-repository';
import { addRound, createTournament, newRound } from './tournament-ops';
import { parseStoredTournament } from './tournament-repository';
import { createWantlist } from './wantlist';
import { parseStoredWantlist } from './wantlist-repository';

/*
 * Tetos de sanidade dos registros (spec 10 §9.1): cada leitor aceita o valor no limite e
 * recusa um acima, como "ilegível" (`invalid`), sem descartar nada em silêncio. Os ids de
 * carta e de edição são reais (catálogo oficial, snapshot de 2026-11-29).
 */

const NOW = '2026-11-29T12:00:00.000Z';
const CARD = 'GKEpAulogu'; // Silvie, Loved by All
const EDITION = 'm3zkl7lpvn';
const json = <T>(value: T): Record<string, any> => JSON.parse(JSON.stringify(value));
const text = (n: number) => 'a'.repeat(n);
/** Ids distintos no formato oficial (10 caracteres base62), só para encher listas. */
const fakeId = (i: number) => `x${i.toString(36).padStart(9, '0')}`;

const deck = () => {
  const base = createDeck({ id: 'd1', name: 'Deck', format: 'STANDARD', now: NOW });
  return json(addCard(base, 'main', { cardId: CARD, name: 'Silvie, Loved by All' }, 4));
};
const deckOk = (raw: unknown) => parseStoredDeck(raw).ok;
const entry = (cardId: string, quantity = 1) => ({
  cardId,
  quantity,
  nameSnapshot: 'Carta',
  editionId: null,
});

describe('limites do deck', () => {
  const L = RECORD_LIMITS.deck;

  it('aceita o deck normal e os valores no limite', () => {
    const raw = deck();
    expect(deckOk(raw)).toBe(true);
    raw.name = text(L.name);
    raw.notes = text(L.notes);
    raw.folder = text(L.folder);
    raw.tags = Array.from({ length: L.tags }, (_, i) => `${i}`.padEnd(L.tagLength, 't'));
    raw.zones.main = [entry(CARD, L.quantity)];
    raw.zones.maybeboard = Array.from({ length: L.zoneEntries }, (_, i) => entry(fakeId(i)));
    expect(deckOk(raw)).toBe(true);
  });

  it.each([
    ['nome', (raw: any) => (raw.name = text(L.name + 1))],
    ['notas', (raw: any) => (raw.notes = text(L.notes + 1))],
    ['pasta', (raw: any) => (raw.folder = text(L.folder + 1))],
    [
      'tags demais',
      (raw: any) => (raw.tags = Array.from({ length: L.tags + 1 }, (_, i) => `${i}`)),
    ],
    ['tag longa', (raw: any) => (raw.tags = [text(L.tagLength + 1)])],
    ['zona desconhecida', (raw: any) => (raw.zones.foo = [])],
    [
      'cartas demais numa zona',
      (raw: any) =>
        (raw.zones.main = Array.from({ length: L.zoneEntries + 1 }, (_, i) => entry(fakeId(i)))),
    ],
    ['cardId fora do formato', (raw: any) => (raw.zones.main = [entry('x')])],
    [
      'editionId fora do formato',
      (raw: any) => (raw.zones.main = [{ ...entry(CARD), editionId: '../x' }]),
    ],
    [
      'nome da carta longo',
      (raw: any) =>
        (raw.zones.main = [{ ...entry(CARD), nameSnapshot: text(RECORD_LIMITS.nameSnapshot + 1) }]),
    ],
    ['id longo', (raw: any) => (raw.id = text(RECORD_LIMITS.idLength + 1))],
    ['formato longo', (raw: any) => (raw.format = text(RECORD_LIMITS.format + 1))],
    [
      'versões demais',
      (raw: any) =>
        (raw.versions = Array.from({ length: L.versions + 1 }, (_, i) => ({
          id: `v${i}`,
          label: '',
          createdAt: NOW,
          format: 'STANDARD',
          zones: {},
        }))),
    ],
    [
      'rótulo de versão longo',
      (raw: any) =>
        (raw.versions = [
          {
            id: 'v1',
            label: text(L.versionLabel + 1),
            createdAt: NOW,
            format: 'STANDARD',
            zones: {},
          },
        ]),
    ],
    [
      'versão com carta inválida',
      (raw: any) =>
        (raw.versions = [
          {
            id: 'v1',
            label: '',
            createdAt: NOW,
            format: 'STANDARD',
            zones: { main: [entry(CARD, 1e15)] },
          },
        ]),
    ],
  ])('recusa: %s', (_, mutate) => {
    const raw = deck();
    mutate(raw);
    const result = parseStoredDeck(raw);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problem).toBe('invalid');
  });

  it.each([0, -1, 1.5, 1e15, L.quantity + 1, Number.NaN])('recusa a quantidade %p', (q) => {
    const raw = deck();
    raw.zones.main = [entry(CARD, q)];
    expect(deckOk(raw)).toBe(false);
  });

  it('entradas repetidas que somam mais que o teto são recusadas (nada some)', () => {
    const raw = deck();
    raw.zones.main = [entry(CARD, 60), entry(CARD, 60)];
    expect(deckOk(raw)).toBe(false);
  });

  it('recusa um milhão de entradas antes de ler cada uma', () => {
    const raw = deck();
    // Itens inválidos: se o leitor percorresse a lista, a mensagem seria sobre o item.
    raw.zones.main = new Array(1_000_000).fill(null);
    const started = performance.now();
    const result = parseStoredDeck(raw);
    expect(performance.now() - started).toBeLessThan(50);
    expect(!result.ok && result.message).toContain('more than');
  });
});

describe('operações do deck respeitam os mesmos tetos', () => {
  const base = createDeck({ id: 'd1', name: 'Deck', format: 'STANDARD', now: NOW });
  const ref = { cardId: CARD, name: 'Silvie' };

  it('quantidade até 99 por carta numa zona, somando ou definindo', () => {
    const full = addCard(base, 'main', ref, RECORD_LIMITS.deck.quantity);
    expect(() => addCard(full, 'main', ref)).toThrow(DeckOperationError);
    expect(() => setQuantity(full, 'main', CARD, 100)).toThrow(DeckOperationError);
    expect(setQuantity(full, 'main', CARD, 98).zones.main[0]?.quantity).toBe(98);
  });

  it('cartas diferentes por zona', () => {
    let d = base;
    for (let i = 0; i < RECORD_LIMITS.deck.zoneEntries; i++)
      d = addCard(d, 'maybeboard', { cardId: fakeId(i), name: 'c' });
    expect(() => addCard(d, 'maybeboard', { cardId: fakeId(9999), name: 'c' })).toThrow(
      DeckOperationError,
    );
    // Somar cópias de uma carta que já está na zona continua valendo.
    expect(addCard(d, 'maybeboard', { cardId: fakeId(0), name: 'c' })).not.toBe(d);
  });

  it('notas', () => {
    expect(setNotes(base, text(RECORD_LIMITS.deck.notes)).notes.length).toBe(
      RECORD_LIMITS.deck.notes,
    );
    expect(() => setNotes(base, text(RECORD_LIMITS.deck.notes + 1))).toThrow(DeckOperationError);
  });
});

describe('limites da wantlist', () => {
  const L = RECORD_LIMITS.wantlist;
  const want = () => {
    const raw = json(createWantlist({ id: 'w1', name: 'Procuro', now: NOW }));
    raw.entries = [
      { cardId: CARD, editionId: EDITION, quantity: 2, nameSnapshot: 'Silvie', note: 'Foil' },
    ];
    return raw;
  };

  it('aceita a normal e no limite', () => {
    const raw = want();
    expect(parseStoredWantlist(raw).ok).toBe(true);
    raw.name = text(L.name);
    raw.notes = text(L.notes);
    raw.entries[0].note = text(L.note);
    expect(parseStoredWantlist(raw).ok).toBe(true);
  });

  it.each([
    ['nome', (raw: any) => (raw.name = text(L.name + 1))],
    ['notas', (raw: any) => (raw.notes = text(L.notes + 1))],
    ['observação', (raw: any) => (raw.entries[0].note = text(L.note + 1))],
    ['cardId', (raw: any) => (raw.entries[0].cardId = 'x')],
    ['editionId', (raw: any) => (raw.entries[0].editionId = 'curto')],
    ['quantidade fracionária', (raw: any) => (raw.entries[0].quantity = 1.5)],
    ['entradas demais', (raw: any) => (raw.entries = new Array(L.entries + 1).fill(null))],
  ])('recusa: %s', (_, mutate) => {
    const raw = want();
    mutate(raw);
    expect(parseStoredWantlist(raw).ok).toBe(false);
  });
});

describe('limites da tierlist', () => {
  const L = RECORD_LIMITS.tierlist;
  const tier = () => {
    const raw = json(
      createTierlist({
        id: 'tl1',
        name: 'Champions',
        subject: { kind: 'champions', filter: null },
        now: NOW,
      }),
    );
    raw.placements.t1 = [{ cardId: CARD, nameSnapshot: 'Silvie', editionId: null }];
    return raw;
  };

  it('aceita a normal', () => {
    expect(parseStoredTierlist(tier()).ok).toBe(true);
  });

  it.each([
    ['nome', (raw: any) => (raw.name = text(L.name + 1))],
    ['descrição', (raw: any) => (raw.description = text(L.description + 1))],
    ['rótulo do tier', (raw: any) => (raw.tiers[0].label = text(L.tierLabel + 1))],
    [
      'cardId',
      (raw: any) => (raw.unranked = [{ cardId: 'fora', nameSnapshot: 'x', editionId: null }]),
    ],
    ['cartas demais', (raw: any) => (raw.unranked = new Array(L.items + 1).fill(null))],
    [
      'cartas demais somando as listas',
      (raw: any) => {
        raw.unranked = new Array(L.items).fill(null);
        raw.placements.t2 = [null];
      },
    ],
  ])('recusa: %s', (_, mutate) => {
    const raw = tier();
    mutate(raw);
    expect(parseStoredTierlist(raw).ok).toBe(false);
  });
});

describe('limites do torneio', () => {
  const L = RECORD_LIMITS.tournament;
  const sample = () => {
    const t = createTournament({
      id: 't1',
      name: 'Liga',
      date: '2026-11-20',
      format: 'STANDARD',
      now: NOW,
    });
    return json(
      addRound(t, { ...newRound(t, 'r1'), opponentChampion: { cardId: CARD, name: 'Silvie' } }),
    );
  };

  it('aceita o normal', () => {
    expect(parseStoredTournament(sample()).ok).toBe(true);
  });

  it.each([
    ['nome', (raw: any) => (raw.name = text(L.name + 1))],
    ['local', (raw: any) => (raw.location = text(L.location + 1))],
    ['notas', (raw: any) => (raw.notes = text(L.notes + 1))],
    ['data', (raw: any) => (raw.date = 'ontem')],
    ['jogadores', (raw: any) => (raw.playerCount = L.playerCount + 1)],
    ['comentário', (raw: any) => (raw.rounds[0].comment = text(L.comment + 1))],
    ['Champion com cardId inválido', (raw: any) => (raw.rounds[0].opponentChampion.cardId = 'x')],
    [
      'código da lista',
      (raw: any) =>
        (raw.list = { kind: 'decklist', code: text(L.code + 1), sourceDeckId: null, savedAt: NOW }),
    ],
    [
      'foto grande demais',
      (raw: any) =>
        (raw.list = {
          kind: 'photo',
          photoId: 'p1',
          mime: 'image/webp',
          width: 10,
          height: 10,
          bytes: L.photoBytes + 1,
          savedAt: NOW,
        }),
    ],
    ['rodadas demais', (raw: any) => (raw.rounds = new Array(L.rounds + 1).fill(null))],
  ])('recusa: %s', (_, mutate) => {
    const raw = sample();
    mutate(raw);
    expect(parseStoredTournament(raw).ok).toBe(false);
  });
});
