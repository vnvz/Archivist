import { describe, expect, it } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import { DeckRepositoryError, addCard, createDeck } from '@ga-deckbuilder/core';
import { IndexedDbDeckRepository } from '../src/persistence/indexeddb-deck-repository';

const NOW = '2026-11-13T00:00:00.000Z';
// Carta real (packages/core/test/fixtures/catalog-cards.json).
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const deck = createDeck({ id: 'd1', name: 'Silvie', format: 'STANDARD', now: NOW });

/** Cada teste usa uma fábrica nova: bancos isolados. */
function setup() {
  const factory = new IDBFactory();
  return { factory, repo: new IndexedDbDeckRepository({ factory }) };
}

async function kindOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error instanceof DeckRepositoryError ? error.kind : 'other';
  }
  return null;
}

/** Grava um valor bruto direto no banco (simula dados antigos ou corrompidos). */
async function putRaw(factory: IDBFactory, value: unknown) {
  const repo = new IndexedDbDeckRepository({ factory });
  await repo.list(); // cria o banco e o object store
  await new Promise<void>((resolve, reject) => {
    const open = factory.open('ga-deckbuilder-user');
    open.onsuccess = () => {
      const tx = open.result.transaction('decks', 'readwrite');
      tx.objectStore('decks').put(value);
      tx.oncomplete = () => {
        open.result.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

describe('IndexedDbDeckRepository', () => {
  it('grava e recupera o deck após "reabrir" (nova instância)', async () => {
    const { factory, repo } = setup();
    const saved = await repo.save(addCard(deck, 'main', SLIME, 4), null);
    expect(saved.revision).toBe(1);

    const reopened = new IndexedDbDeckRepository({ factory });
    expect(await reopened.get('d1')).toEqual({ kind: 'deck', deck: saved });
    expect(await reopened.list()).toEqual([{ kind: 'deck', deck: saved }]);
  });

  it('incrementa a revisão e recusa revisão desatualizada', async () => {
    const { repo } = setup();
    const first = await repo.save(deck, null);
    const second = await repo.save(addCard(first, 'main', SLIME, 1), 1);
    expect(second.revision).toBe(2);
    expect(await kindOf(repo.save(first, 1))).toBe('conflict');
    // O conflito não altera o que está gravado.
    expect(await repo.get('d1')).toEqual({ kind: 'deck', deck: second });
  });

  it('recusa criar por cima de um deck existente', async () => {
    const { repo } = setup();
    await repo.save(deck, null);
    expect(await kindOf(repo.save(deck, null))).toBe('conflict');
  });

  it('exclui', async () => {
    const { repo } = setup();
    await repo.save(deck, null);
    await repo.delete('d1');
    expect(await repo.get('d1')).toBeNull();
    expect(await repo.list()).toEqual([]);
  });

  it('migra decks do esquema 1 na leitura', async () => {
    const { factory, repo } = setup();
    const { revision: _revision, ...v1 } = { ...deck, schemaVersion: 1 };
    await putRaw(factory, v1);
    const record = await repo.get('d1');
    expect(record?.kind).toBe('deck');
    if (record?.kind === 'deck') expect(record.deck.revision).toBe(0);
  });

  it('preserva registros ilegíveis e não os sobrescreve', async () => {
    const { factory, repo } = setup();
    await putRaw(factory, { ...deck, schemaVersion: 99 });
    await putRaw(factory, { id: 'lixo', schemaVersion: 2 });
    const records = await repo.list();
    expect(records.map((r) => r.kind)).toEqual(['unreadable', 'unreadable']);
    expect(await kindOf(repo.save(deck, 0))).toBe('not-writable');
    expect(await repo.list()).toHaveLength(2);
  });
});
