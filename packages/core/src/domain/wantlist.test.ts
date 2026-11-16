import { describe, expect, it } from 'bun:test';
import cardsFixture from '../../test/fixtures/catalog-cards.json';
import { exportWantlistText } from '../interchange/wantlist-text';
import type { CatalogCard } from './card';
import { createDeck } from './deck';
import { addCard, setEdition } from './deck-ops';
import { DeckRepositoryError } from './deck-repository';
import {
  WANT_NOTE_MAX_LENGTH,
  WANT_QUANTITY_MAX,
  WANTLIST_NAME_MAX_LENGTH,
  WantlistOperationError,
  addDeckToWantlist,
  addWant,
  changeWantQuantity,
  countWants,
  countWantsOf,
  createWantlist,
  duplicateWantlist,
  refreshWantNameSnapshots,
  removeWant,
  renameWantlist,
  setWantEdition,
  setWantNote,
  setWantQuantity,
  type Wantlist,
} from './wantlist';
import {
  MemoryWantlistRepository,
  parseStoredWantlist,
  toStoredWantlistRecord,
} from './wantlist-repository';

// IDs e nomes reais (packages/core/test/fixtures/catalog-cards.json).
const cards = cardsFixture as unknown as CatalogCard[];
const SPIRIT = { cardId: 'LMyKyVC2O9', name: 'Spirit of Fire' };
const SPIRIT_DOA = 'eslfpwkkbb'; // DOA Alter #001
const SPIRIT_ALC = 'gx83sfhvfi'; // ALC #001
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const LOST = { cardId: 'egbscxwjbq', name: 'Lost in Thought' };
const NOW = '2026-11-16T00:00:00.000Z';

const empty = () => createWantlist({ id: 'w1', name: '  Para  trocas ', now: NOW });
const any = (cardId: string) => ({ cardId, editionId: null });

describe('createWantlist / nome', () => {
  it('cria vazia, com nome normalizado e revisão 0', () => {
    const w = empty();
    expect(w).toMatchObject({ name: 'Para trocas', entries: [], notes: '', revision: 0 });
    expect(w.createdAt).toBe(NOW);
  });

  it('recusa nome vazio ou longo demais', () => {
    expect(() => createWantlist({ id: 'x', name: '  ', now: NOW })).toThrow(WantlistOperationError);
    expect(() => renameWantlist(empty(), 'a'.repeat(WANTLIST_NAME_MAX_LENGTH + 1))).toThrow(
      WantlistOperationError,
    );
  });

  it('renomear com o mesmo nome devolve o mesmo objeto', () => {
    const w = empty();
    expect(renameWantlist(w, ' Para trocas ')).toBe(w);
  });
});

describe('addWant', () => {
  it('adiciona como qualquer versão por padrão', () => {
    const w = addWant(empty(), SLIME, 2);
    expect(w.entries).toEqual([
      { cardId: SLIME.cardId, editionId: null, quantity: 2, nameSnapshot: SLIME.name, note: '' },
    ]);
  });

  it('a mesma carta em versões diferentes vira entradas separadas', () => {
    let w = addWant(empty(), SPIRIT);
    w = addWant(w, { ...SPIRIT, editionId: SPIRIT_DOA });
    w = addWant(w, { ...SPIRIT, editionId: SPIRIT_DOA }, 2);
    expect(w.entries.map((e) => [e.editionId, e.quantity])).toEqual([
      [null, 1],
      [SPIRIT_DOA, 3],
    ]);
    expect(countWantsOf(w, SPIRIT.cardId)).toBe(4);
    expect(countWants(w)).toBe(4);
  });

  it('observação: normalizada; ao somar, mantém a existente', () => {
    let w = addWant(empty(), SLIME, 1, '  Foil   NM ');
    expect(w.entries[0]?.note).toBe('Foil NM');
    w = addWant(w, SLIME, 1, 'Japonesa');
    expect(w.entries[0]?.note).toBe('Foil NM');
  });

  it('recusa quantidade inválida e observação longa', () => {
    expect(() => addWant(empty(), SLIME, 0)).toThrow(WantlistOperationError);
    expect(() => addWant(empty(), SLIME, 1.5)).toThrow(WantlistOperationError);
    expect(() => addWant(empty(), SLIME, WANT_QUANTITY_MAX + 1)).toThrow(WantlistOperationError);
    expect(() => addWant(empty(), SLIME, 1, 'x'.repeat(WANT_NOTE_MAX_LENGTH + 1))).toThrow(
      WantlistOperationError,
    );
  });

  it('somar não passa do limite técnico', () => {
    const w = addWant(addWant(empty(), SLIME, WANT_QUANTITY_MAX), SLIME, 5);
    expect(w.entries[0]?.quantity).toBe(WANT_QUANTITY_MAX);
  });
});

describe('quantidades e remoção', () => {
  const base = () => addWant(addWant(empty(), SLIME, 2), { ...SPIRIT, editionId: SPIRIT_DOA });

  it('setWantQuantity: muda, 0 remove, igual devolve o mesmo objeto', () => {
    const w = base();
    expect(setWantQuantity(w, any(SLIME.cardId), 2)).toBe(w);
    expect(setWantQuantity(w, any(SLIME.cardId), 4).entries[0]?.quantity).toBe(4);
    expect(setWantQuantity(w, any(SLIME.cardId), 0).entries).toHaveLength(1);
  });

  it('a chave inclui a versão: "qualquer versão" não remove a específica', () => {
    const w = base();
    expect(removeWant(w, any(SPIRIT.cardId))).toBe(w);
    expect(removeWant(w, { cardId: SPIRIT.cardId, editionId: SPIRIT_DOA }).entries).toHaveLength(1);
  });

  it('changeWantQuantity: soma e remove ao chegar a 0', () => {
    let w = changeWantQuantity(base(), any(SLIME.cardId), 1);
    expect(w.entries[0]?.quantity).toBe(3);
    w = changeWantQuantity(w, any(SLIME.cardId), -5);
    expect(w.entries.some((e) => e.cardId === SLIME.cardId)).toBe(false);
  });
});

describe('setWantEdition', () => {
  it('troca a versão de uma entrada', () => {
    const w = setWantEdition(addWant(empty(), SPIRIT, 2), any(SPIRIT.cardId), SPIRIT_ALC);
    expect(w.entries).toMatchObject([{ editionId: SPIRIT_ALC, quantity: 2 }]);
  });

  it('se a versão de destino já existe, junta as entradas', () => {
    let w = addWant(empty(), SPIRIT, 2, 'Foil');
    w = addWant(w, { ...SPIRIT, editionId: SPIRIT_ALC }, 1);
    w = setWantEdition(w, any(SPIRIT.cardId), SPIRIT_ALC);
    expect(w.entries).toEqual([
      {
        cardId: SPIRIT.cardId,
        editionId: SPIRIT_ALC,
        quantity: 3,
        nameSnapshot: SPIRIT.name,
        note: 'Foil',
      },
    ]);
  });

  it('mesma versão ou entrada inexistente: nada muda', () => {
    const w = addWant(empty(), SPIRIT);
    expect(setWantEdition(w, any(SPIRIT.cardId), null)).toBe(w);
    expect(setWantEdition(w, any(SLIME.cardId), SPIRIT_ALC)).toBe(w);
  });
});

describe('observação, duplicar e nomes', () => {
  it('setWantNote normaliza e não muda se igual', () => {
    const w = setWantNote(addWant(empty(), SLIME), any(SLIME.cardId), ' Foil ');
    expect(w.entries[0]?.note).toBe('Foil');
    expect(setWantNote(w, any(SLIME.cardId), 'Foil')).toBe(w);
  });

  it('duplicar: novo id, nome e datas; revisão zerada; mesmas cartas', () => {
    const w = { ...addWant(empty(), SLIME), revision: 7 };
    const copy = duplicateWantlist(w, { id: 'w2', name: 'Cópia', now: '2026-11-17T00:00:00Z' });
    expect(copy).toMatchObject({ id: 'w2', name: 'Cópia', revision: 0, entries: w.entries });
    expect(copy.createdAt).toBe('2026-11-17T00:00:00Z');
  });

  it('refreshWantNameSnapshots atualiza só nomes que mudaram', () => {
    const w = addWant(empty(), { cardId: SLIME.cardId, name: 'Nome antigo' });
    const names = (id: string) => (id === SLIME.cardId ? SLIME.name : undefined);
    const refreshed = refreshWantNameSnapshots(w, names);
    expect(refreshed.entries[0]?.nameSnapshot).toBe(SLIME.name);
    expect(refreshWantNameSnapshots(refreshed, names)).toBe(refreshed);
  });
});

describe('addDeckToWantlist', () => {
  const deck = () => {
    let d = createDeck({ id: 'd1', name: 'Deck', format: 'STANDARD', now: NOW });
    d = addCard(d, 'main', SLIME, 3);
    d = addCard(d, 'sideboard', SLIME, 1);
    d = addCard(d, 'material', SPIRIT, 1);
    d = setEdition(d, 'material', SPIRIT.cardId, SPIRIT_DOA);
    d = addCard(d, 'maybeboard', LOST, 2);
    return d;
  };

  it('soma as zonas escolhidas por carta; sem versões, tudo como qualquer versão', () => {
    const { wantlist, changed } = addDeckToWantlist(empty(), deck(), {
      zones: ['main', 'material', 'sideboard'],
      keepEditions: false,
    });
    expect(changed).toBe(2);
    expect(wantlist.entries.map((e) => [e.cardId, e.editionId, e.quantity])).toEqual([
      [SLIME.cardId, null, 4],
      [SPIRIT.cardId, null, 1],
    ]);
  });

  it('com versões: usa a versão escolhida no deck', () => {
    const { wantlist } = addDeckToWantlist(empty(), deck(), {
      zones: ['material'],
      keepEditions: true,
    });
    expect(wantlist.entries).toMatchObject([{ cardId: SPIRIT.cardId, editionId: SPIRIT_DOA }]);
  });

  it('fica com o maior valor: reenviar o deck não dobra; quantidade maior é mantida', () => {
    const options = { zones: ['main', 'sideboard'] as const, keepEditions: false };
    const first = addDeckToWantlist(empty(), deck(), options).wantlist;
    const again = addDeckToWantlist(first, deck(), options);
    expect(again.changed).toBe(0);
    expect(again.wantlist).toBe(first);
    const more = setWantQuantity(first, any(SLIME.cardId), 9);
    expect(addDeckToWantlist(more, deck(), options).wantlist.entries[0]?.quantity).toBe(9);
  });
});

describe('parseStoredWantlist', () => {
  const stored = (): Wantlist => ({ ...addWant(empty(), SLIME, 2, 'Foil'), revision: 3 });

  it('lê um registro válido sem migração', () => {
    const result = parseStoredWantlist(structuredClone(stored()));
    expect(result).toEqual({ ok: true, wantlist: stored(), migrated: false });
  });

  it('junta entradas repetidas sem perder cópias', () => {
    const raw = structuredClone(stored()) as unknown as { entries: unknown[] };
    raw.entries.push({ ...(raw.entries[0] as object), quantity: 1, note: '' });
    const result = parseStoredWantlist(raw);
    expect(result.ok && result.wantlist.entries).toMatchObject([{ quantity: 3, note: 'Foil' }]);
    expect(result.ok && result.migrated).toBe(true);
  });

  it('versão mais nova e dados inválidos viram problemas, sem exceção', () => {
    expect(parseStoredWantlist({ ...stored(), schemaVersion: 99 })).toMatchObject({
      ok: false,
      problem: 'future-version',
    });
    expect(
      parseStoredWantlist({ ...stored(), entries: [{ cardId: 'x', quantity: 0 }] }),
    ).toMatchObject({ ok: false, problem: 'invalid' });
    expect(parseStoredWantlist('lixo')).toMatchObject({ ok: false, problem: 'invalid' });
    expect(toStoredWantlistRecord('w9', null)).toMatchObject({ kind: 'unreadable', id: 'w9' });
  });
});

describe('MemoryWantlistRepository (revisões)', () => {
  it('grava, incrementa a revisão e detecta conflitos', async () => {
    const repo = new MemoryWantlistRepository();
    const saved = await repo.save(empty(), null);
    expect(saved.revision).toBe(1);
    const again = await repo.save(addWant(saved, SLIME), 1);
    expect(again.revision).toBe(2);
    await expect(repo.save(addWant(saved, LOST), 1)).rejects.toThrow(DeckRepositoryError);
    await repo.delete('w1');
    await expect(repo.save(again, 2)).rejects.toMatchObject({
      kind: 'conflict',
      reason: 'deleted',
    });
  });

  it('não sobrescreve um registro ilegível', async () => {
    const repo = new MemoryWantlistRepository([['w1', { schemaVersion: 99 }]]);
    await expect(repo.save(empty(), 0)).rejects.toMatchObject({ kind: 'not-writable' });
  });
});

describe('exportWantlistText', () => {
  const getCard = (id: string) => cards.find((c) => c.id === id);

  it('nome, linha em branco e cartas por nome; versão entre colchetes e observação', () => {
    let w = addWant(empty(), SLIME, 2);
    w = addWant(w, { ...SPIRIT, editionId: SPIRIT_DOA }, 1, 'Foil');
    w = addWant(w, SPIRIT, 3);
    w = addWant(w, LOST);
    expect(exportWantlistText(w, getCard, 'en')).toBe(
      [
        'Para trocas',
        '',
        '1 Lost in Thought',
        '2 Slime Eruption',
        '3 Spirit of Fire',
        '1 Spirit of Fire [DOA Alter #001] (Foil)',
        '',
      ].join('\n'),
    );
  });

  it('versão que não está no catálogo é indicada, não omitida', () => {
    const w = addWant(empty(), { ...SLIME, editionId: 'sumiu12345' });
    expect(exportWantlistText(w, getCard, 'pt-BR')).toContain(
      '1 Slime Eruption [versão fora do catálogo]',
    );
  });

  it('wantlist vazia gera texto vazio', () => {
    expect(exportWantlistText(empty(), getCard, 'en')).toBe('');
  });
});
