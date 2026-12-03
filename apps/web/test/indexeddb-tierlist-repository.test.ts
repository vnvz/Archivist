import { describe, expect, it } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import {
  DeckRepositoryError,
  addTierItems,
  createDeck,
  createTierlist,
  createWantlist,
  moveTierItem,
} from '@ga-deckbuilder/core';
import { IndexedDbDeckRepository } from '../src/persistence/indexeddb-deck-repository';
import { IndexedDbTierlistRepository } from '../src/persistence/indexeddb-tierlist-repository';
import { IndexedDbWantlistRepository } from '../src/persistence/indexeddb-wantlist-repository';
import {
  SYNC_BASES_STORE,
  USER_DB_NAME,
  USER_DB_VERSION,
  createUserDbOpener,
} from '../src/persistence/user-db';

const NOW = '2026-11-24T00:00:00.000Z';
// Carta real (packages/core/test/fixtures/catalog-cards.json).
const SPIRIT = { cardId: 'LMyKyVC2O9', name: 'Spirit of Fire' };

const tierlist = moveTierItem(
  addTierItems(
    createTierlist({
      id: 't1',
      name: 'Champions',
      subject: { kind: 'champions', filter: null },
      now: NOW,
    }),
    [SPIRIT],
  ).tierlist,
  SPIRIT.cardId,
  't1',
);

describe('IndexedDbTierlistRepository', () => {
  it('grava, lê, confere a revisão e exclui', async () => {
    const repo = new IndexedDbTierlistRepository({ factory: new IDBFactory() });
    const saved = await repo.save(tierlist, null);
    expect(saved.revision).toBe(1);
    expect(await repo.get('t1')).toEqual({ kind: 'tierlist', tierlist: saved });
    await expect(repo.save(saved, 0)).rejects.toBeInstanceOf(DeckRepositoryError);
    await repo.delete('t1');
    expect(await repo.list()).toEqual([]);
  });

  it('registro corrompido aparece como ilegível e não é sobrescrito', async () => {
    const factory = new IDBFactory();
    const open = createUserDbOpener({ factory });
    const db = await open();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('tierlists', 'readwrite');
      tx.objectStore('tierlists').put({ id: 'quebrada', schemaVersion: 1, tiers: 'x' });
      tx.oncomplete = () => resolve();
    });
    const repo = new IndexedDbTierlistRepository({ open });
    expect((await repo.get('quebrada'))?.kind).toBe('unreadable');
    await expect(repo.save({ ...tierlist, id: 'quebrada' }, null)).rejects.toBeInstanceOf(
      DeckRepositoryError,
    );
  });
});

describe('atualização do banco do usuário (v3 → v4)', () => {
  it('cria o store de tierlists e preserva decks, wantlists e bases de sincronização', async () => {
    const factory = new IDBFactory();
    const deck = {
      ...createDeck({ id: 'd1', name: 'Silvie', format: 'STANDARD', now: NOW }),
      revision: 2,
    };
    const wants = { ...createWantlist({ id: 'w1', name: 'Trocas', now: NOW }), revision: 5 };
    const base = { userId: 'u1', kind: 'deck', id: 'd1', version: 3, revision: 2 };
    // Banco como a versão 3 do app o deixava.
    await new Promise<void>((resolve, reject) => {
      const request = factory.open(USER_DB_NAME, 3);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('decks', { keyPath: 'id' });
        db.createObjectStore('wantlists', { keyPath: 'id' });
        db.createObjectStore(SYNC_BASES_STORE, { keyPath: ['userId', 'kind', 'id'] }).createIndex(
          'userId',
          'userId',
        );
      };
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(['decks', 'wantlists', SYNC_BASES_STORE], 'readwrite');
        tx.objectStore('decks').put(deck);
        tx.objectStore('wantlists').put(wants);
        tx.objectStore(SYNC_BASES_STORE).put(base);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });

    const open = createUserDbOpener({ factory });
    expect(await new IndexedDbDeckRepository({ open }).get('d1')).toEqual({ kind: 'deck', deck });
    expect(await new IndexedDbWantlistRepository({ open }).get('w1')).toEqual({
      kind: 'wantlist',
      wantlist: wants,
    });
    expect(await new IndexedDbTierlistRepository({ open }).list()).toEqual([]);
    const db = await open();
    expect(db.version).toBe(USER_DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual([
      'binders',
      'decks',
      'syncBases',
      'tierlists',
      'tournamentPhotos',
      'tournaments',
      'wantlists',
    ]);
    const kept = await new Promise((resolve) => {
      const request = db.transaction(SYNC_BASES_STORE).objectStore(SYNC_BASES_STORE).getAll();
      request.onsuccess = () => resolve(request.result);
    });
    expect(kept).toEqual([base]);
  });
});
