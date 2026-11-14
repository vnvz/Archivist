import { describe, expect, it } from 'bun:test';
import { DECK_SCHEMA_VERSION, createDeck } from './deck';
import { addCard } from './deck-ops';
import { DeckRepositoryError, MemoryDeckRepository } from './deck-repository';
import { parseStoredDeck } from './deck-schema';

const NOW = '2026-11-13T00:00:00.000Z';
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };

const SLIME_ENTRY = {
  cardId: SLIME.cardId,
  quantity: 4,
  nameSnapshot: 'Slime Eruption',
  editionId: null,
};

/** Deck como era gravado no esquema 1 (antes de `revision`). */
const v1 = {
  schemaVersion: 1,
  id: 'd1',
  name: 'Antigo',
  format: 'STANDARD',
  zones: {
    main: [SLIME_ENTRY],
    material: [],
    sideboard: [],
    pantheon: [],
    maybeboard: [],
  },
  notes: '',
  createdAt: NOW,
  updatedAt: NOW,
};

describe('parseStoredDeck', () => {
  it('aceita o esquema atual sem marcar migração', () => {
    const deck = addCard(
      createDeck({ id: 'd', name: 'D', format: 'STANDARD', now: NOW }),
      'main',
      SLIME,
      4,
    );
    const result = parseStoredDeck(structuredClone(deck));
    expect(result).toEqual({ ok: true, deck, migrated: false });
  });

  it('migra o esquema 1 para o atual (revision 0), preservando as cartas', () => {
    const result = parseStoredDeck(v1);
    if (!result.ok) throw new Error(result.message);
    expect(result.migrated).toBe(true);
    expect(result.deck.schemaVersion).toBe(DECK_SCHEMA_VERSION);
    expect(result.deck.revision).toBe(0);
    expect(result.deck.zones.main).toEqual(v1.zones.main);
  });

  it('migra o esquema 2 até o atual (zona tokens vazia), preservando revisão e cartas', () => {
    const v2 = { ...v1, schemaVersion: 2, revision: 7 };
    const result = parseStoredDeck(v2);
    if (!result.ok) throw new Error(result.message);
    expect(result.deck.schemaVersion).toBe(DECK_SCHEMA_VERSION);
    expect(result.deck.revision).toBe(7);
    expect(result.deck.zones.tokens).toEqual([]);
    expect(result.deck.zones.main).toEqual(v1.zones.main);
    expect(result.migrated).toBe(true);
  });

  it('migra o esquema 3 para o 4: deck não favorito, resto intacto', () => {
    const v3 = { ...v1, schemaVersion: 3, revision: 2, zones: { ...v1.zones, tokens: [] } };
    const result = parseStoredDeck(v3);
    if (!result.ok) throw new Error(result.message);
    expect(result.deck.schemaVersion).toBe(4);
    expect(result.deck.favorite).toBe(false);
    expect(result.deck.revision).toBe(2);
    expect(result.deck.zones.main).toEqual(v1.zones.main);
    expect(result.migrated).toBe(true);
  });

  it('rejeita favorite inválido no esquema atual', () => {
    const current = { ...v1, schemaVersion: DECK_SCHEMA_VERSION, revision: 0, favorite: 'sim' };
    const result = parseStoredDeck(current);
    expect(result.ok).toBe(false);
  });

  it('completa zonas ausentes com listas vazias', () => {
    const zones = { main: v1.zones.main, material: [], sideboard: [] };
    const result = parseStoredDeck({ ...v1, zones });
    if (!result.ok) throw new Error(result.message);
    expect(result.deck.zones.maybeboard).toEqual([]);
    expect(result.migrated).toBe(true);
  });

  it('junta entradas repetidas da mesma carta sem perder cópias', () => {
    const entry = SLIME_ENTRY;
    const result = parseStoredDeck({ ...v1, zones: { ...v1.zones, main: [entry, entry] } });
    if (!result.ok) throw new Error(result.message);
    expect(result.deck.zones.main).toEqual([{ ...entry, quantity: 8 }]);
  });

  it('recusa versões mais novas que a suportada', () => {
    const result = parseStoredDeck({ ...v1, schemaVersion: DECK_SCHEMA_VERSION + 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem).toBe('future-version');
  });

  it.each([
    ['não objeto', 'texto'],
    ['sem schemaVersion', { ...v1, schemaVersion: undefined }],
    ['zona desconhecida (perderia cartas)', { ...v1, zones: { ...v1.zones, extra: [] } }],
    [
      'quantidade inválida',
      { ...v1, zones: { ...v1.zones, main: [{ ...SLIME_ENTRY, quantity: 0 }] } },
    ],
    ['sem id', { ...v1, id: '' }],
  ])('marca como inválido: %s', (_label, value) => {
    const result = parseStoredDeck(value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem).toBe('invalid');
  });
});

describe('MemoryDeckRepository', () => {
  const deck = createDeck({ id: 'd1', name: 'D', format: 'STANDARD', now: NOW });
  const kindOf = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (error) {
      return error instanceof DeckRepositoryError ? error.kind : 'other';
    }
    return null;
  };

  it('grava, incrementa a revisão e lê de volta', async () => {
    const repo = new MemoryDeckRepository();
    const first = await repo.save(deck, null);
    expect(first.revision).toBe(1);
    const second = await repo.save(addCard(first, 'main', SLIME, 4), 1);
    expect(second.revision).toBe(2);
    expect(await repo.get('d1')).toEqual({ kind: 'deck', deck: second });
  });

  it('detecta conflito de revisão (edição em outra aba)', async () => {
    const repo = new MemoryDeckRepository();
    await repo.save(deck, null);
    expect(await kindOf(repo.save(deck, null))).toBe('conflict');
    expect(await kindOf(repo.save(deck, 0))).toBe('conflict');
  });

  it('detecta exclusão em outra aba', async () => {
    const repo = new MemoryDeckRepository();
    const saved = await repo.save(deck, null);
    await repo.delete('d1');
    expect(await kindOf(repo.save(saved, 1))).toBe('conflict');
  });

  it('lista registros ilegíveis sem descartá-los e não os sobrescreve', async () => {
    const repo = new MemoryDeckRepository([
      ['d1', { ...v1, schemaVersion: 99 }],
      ['d2', v1],
    ]);
    const records = await repo.list();
    expect(records.map((r) => r.kind)).toEqual(['unreadable', 'deck']);
    expect(await kindOf(repo.save(deck, 0))).toBe('not-writable');
  });

  it('migra ao gravar um deck lido no esquema antigo', async () => {
    const repo = new MemoryDeckRepository([['d1', v1]]);
    const record = await repo.get('d1');
    if (record?.kind !== 'deck') throw new Error('esperado deck');
    const saved = await repo.save(record.deck, record.deck.revision);
    expect(saved.revision).toBe(1);
    expect(saved.schemaVersion).toBe(DECK_SCHEMA_VERSION);
  });
});
