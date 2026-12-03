/* eslint-disable @typescript-eslint/no-explicit-any -- os casos de leitura editam registros
   JSON arbitrários, como faria quem adultera o armazenamento do navegador. */
import { describe, expect, it } from 'bun:test';
import {
  BINDER_ENTRIES_MAX,
  BINDER_NAME_MAX_LENGTH,
  BINDER_NOTE_MAX_LENGTH,
  BINDER_QUANTITY_MAX,
  BinderOperationError,
  addToBinder,
  changeBinderQuantity,
  countBinderCards,
  countBinderOf,
  countBinderUnique,
  createBinder,
  duplicateBinder,
  mergeBinderEntries,
  moveBinderEntries,
  refreshBinderNameSnapshots,
  removeFromBinder,
  renameBinder,
  setBinderCondition,
  setBinderEdition,
  setBinderFinish,
  setBinderNote,
  setBinderQuantity,
  type Binder,
  type BinderEntry,
  type BinderKey,
} from './binder';
import {
  MemoryBinderRepository,
  parseStoredBinder,
  prepareBinderSave,
  toStoredBinderRecord,
} from './binder-repository';
import { DeckRepositoryError } from './deck-repository';
import { RECORD_LIMITS } from './limits';

// IDs e nomes reais (packages/core/test/fixtures/catalog-cards.json).
const SPIRIT = { cardId: 'LMyKyVC2O9', name: 'Spirit of Fire' };
const SPIRIT_DOA = 'eslfpwkkbb'; // DOA Alter #001
const SPIRIT_ALC = 'gx83sfhvfi'; // ALC #001
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const SLIME_ED = 'm3zkl7lpvn';
const NOW = '2026-12-03T00:00:00.000Z';

const empty = () => createBinder({ id: 'b1', name: '  Trade  binder ', now: NOW });
const spirit = (editionId = SPIRIT_DOA) => ({ ...SPIRIT, editionId });
const key = (over: Partial<BinderKey> = {}): BinderKey => ({
  cardId: SPIRIT.cardId,
  editionId: SPIRIT_DOA,
  finish: 'normal',
  condition: 'NM',
  ...over,
});
/** Ids distintos no formato oficial, só para encher listas. */
const fakeId = (i: number) => `x${i.toString(36).padStart(9, '0')}`;
const fill = (binder: Binder, n: number): Binder => ({
  ...binder,
  entries: Array.from({ length: n }, (_, i) => ({
    cardId: fakeId(i),
    editionId: fakeId(i),
    finish: 'normal',
    condition: 'NM',
    quantity: 1,
    nameSnapshot: 'Card',
    note: '',
  })),
});

describe('createBinder / nome', () => {
  it('cria vazio, com nome normalizado e revisão 0', () => {
    expect(empty()).toMatchObject({ name: 'Trade binder', entries: [], notes: '', revision: 0 });
  });

  it('recusa nome vazio ou longo demais', () => {
    expect(() => createBinder({ id: 'x', name: ' ', now: NOW })).toThrow(BinderOperationError);
    try {
      renameBinder(empty(), 'a'.repeat(BINDER_NAME_MAX_LENGTH + 1));
    } catch (error) {
      expect(error).toMatchObject({ code: 'invalid-name', reason: 'too-long' });
    }
  });

  it('renomear com o mesmo nome devolve o mesmo objeto', () => {
    const b = empty();
    expect(renameBinder(b, 'Trade binder')).toBe(b);
  });
});

describe('addToBinder', () => {
  it('padrão: 1 cópia, Normal, NM, sem observação', () => {
    const b = addToBinder(empty(), spirit());
    expect(b.entries).toEqual([
      {
        cardId: SPIRIT.cardId,
        editionId: SPIRIT_DOA,
        finish: 'normal',
        condition: 'NM',
        quantity: 1,
        nameSnapshot: 'Spirit of Fire',
        note: '',
      },
    ]);
  });

  it('soma na mesma chave e separa edição, acabamento e condição', () => {
    let b = addToBinder(empty(), spirit(), 2);
    b = addToBinder(b, spirit(), 3, 'Japanese');
    b = addToBinder(b, spirit(SPIRIT_ALC));
    b = addToBinder(b, { ...spirit(), finish: 'foil' });
    b = addToBinder(b, { ...spirit(), finish: 'curio-foil', condition: 'LP' });
    expect(b.entries).toHaveLength(4);
    expect(b.entries[0]).toMatchObject({ quantity: 5, note: 'Japanese' });
    expect(countBinderCards(b)).toBe(8);
    expect(countBinderUnique(b)).toBe(1);
    expect(countBinderOf(b, SPIRIT.cardId)).toBe(8);
    expect(countBinderOf(b, SLIME.cardId)).toBe(0);
  });

  it('não passa de 999 ao somar', () => {
    const b = addToBinder(addToBinder(empty(), spirit(), 990), spirit(), 20);
    expect(b.entries[0]?.quantity).toBe(BINDER_QUANTITY_MAX);
  });

  it.each([0, -1, 1.5, 1e15, Number.NaN, BINDER_QUANTITY_MAX + 1])(
    'recusa a quantidade %p',
    (quantity) => {
      expect(() => addToBinder(empty(), spirit(), quantity)).toThrow(BinderOperationError);
    },
  );

  it('recusa observação longa demais', () => {
    expect(() => addToBinder(empty(), spirit(), 1, 'a'.repeat(BINDER_NOTE_MAX_LENGTH + 1))).toThrow(
      BinderOperationError,
    );
  });

  it(`com ${BINDER_ENTRIES_MAX} entradas: soma numa existente, recusa uma nova (binder-full)`, () => {
    const full = addToBinder(fill(empty(), BINDER_ENTRIES_MAX - 1), spirit());
    expect(full.entries).toHaveLength(BINDER_ENTRIES_MAX);
    expect(addToBinder(full, spirit()).entries).toHaveLength(BINDER_ENTRIES_MAX);
    try {
      addToBinder(full, { ...spirit(), finish: 'foil' });
      throw new Error('deveria recusar');
    } catch (error) {
      expect(error).toMatchObject({ code: 'binder-full' });
    }
  });
});

describe('quantidade, remoção e observação', () => {
  const base = () => addToBinder(empty(), spirit(), 3);

  it('setBinderQuantity define e 0 remove', () => {
    expect(setBinderQuantity(base(), key(), 7).entries[0]?.quantity).toBe(7);
    expect(setBinderQuantity(base(), key(), 0).entries).toEqual([]);
    expect(() => setBinderQuantity(base(), key(), -1)).toThrow(BinderOperationError);
  });

  it('changeBinderQuantity soma e remove em 0', () => {
    expect(changeBinderQuantity(base(), key(), 1).entries[0]?.quantity).toBe(4);
    expect(changeBinderQuantity(base(), key(), -5).entries).toEqual([]);
  });

  it('chave inexistente não muda nada', () => {
    const b = base();
    expect(removeFromBinder(b, key({ condition: 'HP' }))).toBe(b);
  });

  it('setBinderNote normaliza espaços', () => {
    expect(setBinderNote(base(), key(), '  Japanese   signed ').entries[0]?.note).toBe(
      'Japanese signed',
    );
  });
});

describe('trocar edição, acabamento e condição', () => {
  it('troca sem destino existente', () => {
    const b = addToBinder(empty(), spirit(), 2);
    expect(setBinderEdition(b, key(), SPIRIT_ALC).entries[0]?.editionId).toBe(SPIRIT_ALC);
    expect(setBinderFinish(b, key(), 'curio-foil').entries[0]?.finish).toBe('curio-foil');
    expect(setBinderCondition(b, key(), 'DMG').entries[0]?.condition).toBe('DMG');
  });

  it('junta com a entrada de destino, somando e mantendo a observação do destino', () => {
    let b = addToBinder(empty(), spirit(), 2, 'origem');
    b = addToBinder(b, { ...spirit(), finish: 'foil' }, 3, 'destino');
    const merged = setBinderFinish(b, key(), 'foil');
    expect(merged.entries).toEqual([
      expect.objectContaining({ finish: 'foil', quantity: 5, note: 'destino' }),
    ]);
    const byCondition = setBinderCondition(
      addToBinder(addToBinder(empty(), spirit(), 1), { ...spirit(), condition: 'LP' }, 1),
      key(),
      'LP',
    );
    expect(byCondition.entries).toEqual([
      expect.objectContaining({ condition: 'LP', quantity: 2 }),
    ]);
  });

  it('mesma chave devolve o mesmo objeto', () => {
    const b = addToBinder(empty(), spirit());
    expect(setBinderEdition(b, key(), SPIRIT_DOA)).toBe(b);
  });
});

describe('duplicar, nomes e mover', () => {
  it('duplicateBinder: novo id, nome e revisão 0', () => {
    const b = { ...addToBinder(empty(), spirit()), revision: 4 };
    const copy = duplicateBinder(b, { id: 'b2', name: 'Cópia', now: '2026-12-04T00:00:00Z' });
    expect(copy).toMatchObject({ id: 'b2', name: 'Cópia', revision: 0 });
    expect(copy.entries).toEqual(b.entries);
  });

  it('refreshBinderNameSnapshots só muda o que mudou', () => {
    const b = addToBinder(empty(), spirit());
    expect(refreshBinderNameSnapshots(b, () => undefined)).toBe(b);
    expect(refreshBinderNameSnapshots(b, () => 'Novo').entries[0]?.nameSnapshot).toBe('Novo');
  });

  it('moveBinderEntries leva as chaves escolhidas e soma no destino', () => {
    let from = addToBinder(empty(), spirit(), 2);
    from = addToBinder(from, { ...SLIME, editionId: SLIME_ED }, 1);
    const to = addToBinder(createBinder({ id: 'b2', name: 'Foils', now: NOW }), spirit(), 1);
    const result = moveBinderEntries(from, to, [key()]);
    expect(result.from.entries).toHaveLength(1);
    expect(result.from.entries[0]?.cardId).toBe(SLIME.cardId);
    expect(result.to.entries).toEqual([expect.objectContaining({ quantity: 3 })]);
  });

  it('moveBinderEntries é tudo ou nada com o destino cheio', () => {
    const from = addToBinder(empty(), spirit());
    const to = fill(createBinder({ id: 'b2', name: 'Cheio', now: NOW }), BINDER_ENTRIES_MAX);
    expect(() => moveBinderEntries(from, to, [key()])).toThrow(BinderOperationError);
  });

  it('mergeBinderEntries junta chaves repetidas', () => {
    const entry: BinderEntry = { ...key(), quantity: 2, nameSnapshot: 'Spirit of Fire', note: '' };
    const merged = mergeBinderEntries(empty(), [entry, entry]);
    expect(merged.entries).toEqual([{ ...entry, quantity: 4 }]);
  });
});

describe('parseStoredBinder', () => {
  const stored = (): Record<string, any> =>
    JSON.parse(JSON.stringify({ ...addToBinder(empty(), spirit(), 2, 'JP'), revision: 3 }));

  it('lê um registro válido', () => {
    const result = parseStoredBinder(stored());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.binder.entries[0]).toMatchObject({ quantity: 2, note: 'JP' });
  });

  it('versão mais nova: ilegível (future-version), preservado', () => {
    const raw = { ...stored(), schemaVersion: 2 };
    expect(parseStoredBinder(raw)).toMatchObject({ ok: false, problem: 'future-version' });
    expect(toStoredBinderRecord('b1', raw)).toMatchObject({ kind: 'unreadable', id: 'b1' });
  });

  it.each([
    ['acabamento desconhecido', (r: any) => (r.entries[0].finish = 'holo')],
    ['condição desconhecida', (r: any) => (r.entries[0].condition = 'mint')],
    ['sem edição', (r: any) => (r.entries[0].editionId = null)],
    ['cardId malformado', (r: any) => (r.entries[0].cardId = '../x')],
    ['quantidade 1e15', (r: any) => (r.entries[0].quantity = 1e15)],
    ['quantidade 0', (r: any) => (r.entries[0].quantity = 0)],
    ['quantidade fracionária', (r: any) => (r.entries[0].quantity = 1.5)],
    [
      'observação longa',
      (r: any) => (r.entries[0].note = 'a'.repeat(RECORD_LIMITS.binder.note + 1)),
    ],
    ['nome longo', (r: any) => (r.name = 'a'.repeat(RECORD_LIMITS.binder.name + 1))],
    ['notas longas', (r: any) => (r.notes = 'a'.repeat(RECORD_LIMITS.binder.notes + 1))],
    [
      'entradas demais',
      (r: any) =>
        (r.entries = Array.from({ length: RECORD_LIMITS.binder.entries + 1 }, () => r.entries[0])),
    ],
    ['revisão negativa', (r: any) => (r.revision = -1)],
  ])('%s: ilegível (invalid)', (_label, edit) => {
    const raw = stored();
    edit(raw);
    expect(parseStoredBinder(raw)).toMatchObject({ ok: false, problem: 'invalid' });
  });

  it('entradas repetidas são somadas (migrated), sem perder cópias', () => {
    const raw = stored();
    raw.entries.push({ ...raw.entries[0] });
    const result = parseStoredBinder(raw);
    expect(result).toMatchObject({ ok: true, migrated: true });
    if (result.ok) expect(result.binder.entries[0]?.quantity).toBe(4);
  });
});

describe('repositório (regra de revisão)', () => {
  it('grava com revisão e detecta conflito', async () => {
    const repo = new MemoryBinderRepository();
    const saved = await repo.save(empty(), null);
    expect(saved.revision).toBe(1);
    await expect(repo.save(saved, 0)).rejects.toBeInstanceOf(DeckRepositoryError);
    expect((await repo.save(saved, 1)).revision).toBe(2);
  });

  it('não sobrescreve registro ilegível', () => {
    expect(() => prepareBinderSave({ schemaVersion: 99 }, empty(), 1)).toThrow(DeckRepositoryError);
  });

  it('excluído em outra aba é conflito', () => {
    expect(() => prepareBinderSave(undefined, empty(), 2)).toThrow(DeckRepositoryError);
  });
});
