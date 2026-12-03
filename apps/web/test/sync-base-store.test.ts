import { describe, expect, it } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import {
  MemorySyncRemote,
  createDeck,
  deckSyncCollection,
  syncAll,
  wantlistSyncCollection,
} from '@ga-deckbuilder/core';
import { IndexedDbDeckRepository } from '../src/persistence/indexeddb-deck-repository';
import { IndexedDbWantlistRepository } from '../src/persistence/indexeddb-wantlist-repository';
import { IndexedDbSyncBaseStore } from '../src/persistence/sync-base-store';
import { createUserDbOpener, USER_DB_NAME } from '../src/persistence/user-db';

const NOW = '2026-11-18T00:00:00.000Z';

/** Cria o banco como a versão 2 do app deixava (só `decks` e `wantlists`). */
async function createV2(factory: IDBFactory, deck: unknown): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = factory.open(USER_DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('decks', { keyPath: 'id' }).put(deck);
      db.createObjectStore('wantlists', { keyPath: 'id' });
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
}

describe('IndexedDbSyncBaseStore', () => {
  it('atualização do banco (2 → 3) mantém os decks e cria o store das bases', async () => {
    const factory = new IDBFactory();
    const deck = {
      ...createDeck({ id: 'd1', name: 'Antigo', format: 'STANDARD', now: NOW }),
      revision: 4,
    };
    await createV2(factory, deck);
    const open = createUserDbOpener({ factory });
    expect(await new IndexedDbDeckRepository({ open }).get('d1')).toEqual({ kind: 'deck', deck });
    const db = await open();
    expect([...db.objectStoreNames].sort()).toEqual([
      'binders',
      'decks',
      'syncBases',
      'tierlists',
      'tournamentPhotos',
      'tournaments',
      'wantlists',
    ]);
  });

  it('grava, lista por conta e exclui', async () => {
    const store = new IndexedDbSyncBaseStore(createUserDbOpener({ factory: new IDBFactory() }));
    await store.put({ userId: 'u1', kind: 'deck', id: 'd1', version: 2, revision: 3 });
    await store.put({ userId: 'u1', kind: 'wantlist', id: 'd1', version: 1, revision: 1 });
    await store.put({ userId: 'u2', kind: 'deck', id: 'd1', version: 7, revision: 3 });
    await store.put({ userId: 'u1', kind: 'deck', id: 'd1', version: 3, revision: 4 });
    expect(await store.list('u1')).toEqual([
      { userId: 'u1', kind: 'deck', id: 'd1', version: 3, revision: 4 },
      { userId: 'u1', kind: 'wantlist', id: 'd1', version: 1, revision: 1 },
    ]);
    await store.delete('u1', 'deck', 'd1');
    expect((await store.list('u1')).map((b) => b.kind)).toEqual(['wantlist']);
    expect(await store.list('u2')).toHaveLength(1);
  });

  it('clear esquece só as bases da conta excluída', async () => {
    const store = new IndexedDbSyncBaseStore(createUserDbOpener({ factory: new IDBFactory() }));
    await store.put({ userId: 'u1', kind: 'deck', id: 'a', version: 1, revision: 1 });
    await store.put({ userId: 'u1', kind: 'wantlist', id: 'b', version: 1, revision: 1 });
    await store.put({ userId: 'u2', kind: 'deck', id: 'a', version: 1, revision: 1 });
    await store.clear('u1');
    expect(await store.list('u1')).toEqual([]);
    expect(await store.list('u2')).toHaveLength(1);
  });

  it('sincroniza os repositórios IndexedDB de dois navegadores', async () => {
    const remote = new MemorySyncRemote();
    const browser = () => {
      const open = createUserDbOpener({ factory: new IDBFactory() });
      const decks = new IndexedDbDeckRepository({ open });
      const wantlists = new IndexedDbWantlistRepository({ open });
      const sync = () =>
        syncAll({
          userId: 'u1',
          remote,
          bases: new IndexedDbSyncBaseStore(open),
          collections: [deckSyncCollection(decks), wantlistSyncCollection(wantlists)],
          newId: () => crypto.randomUUID(),
          copyName: (name) => `${name} (copy)`,
        });
      return { decks, sync };
    };
    const a = browser();
    const b = browser();
    await a.decks.save(createDeck({ id: 'd1', name: 'Fogo', format: 'STANDARD', now: NOW }), null);
    expect((await a.sync()).uploaded).toBe(1);
    expect((await b.sync()).downloaded).toBe(1);
    expect(await b.decks.get('d1')).toMatchObject({ kind: 'deck', deck: { name: 'Fogo' } });
    expect(await a.sync()).toMatchObject({ uploaded: 0, downloaded: 0 });
  });
});
