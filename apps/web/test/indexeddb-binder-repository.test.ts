import { describe, expect, it } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import {
  DeckRepositoryError,
  addRound,
  addToBinder,
  addWant,
  createBinder,
  createDeck,
  createTierlist,
  createTournament,
  createWantlist,
  newRound,
} from '@ga-deckbuilder/core';
import { IndexedDbBinderRepository } from '../src/persistence/indexeddb-binder-repository';
import { IndexedDbDeckRepository } from '../src/persistence/indexeddb-deck-repository';
import { IndexedDbTierlistRepository } from '../src/persistence/indexeddb-tierlist-repository';
import { IndexedDbTournamentRepository } from '../src/persistence/indexeddb-tournament-repository';
import { IndexedDbWantlistRepository } from '../src/persistence/indexeddb-wantlist-repository';
import { TournamentPhotoStore } from '../src/persistence/tournament-photo-store';
import {
  SYNC_BASES_STORE,
  TOURNAMENT_PHOTOS_STORE,
  USER_DB_NAME,
  USER_DB_VERSION,
  createUserDbOpener,
} from '../src/persistence/user-db';

const NOW = '2026-12-03T00:00:00.000Z';
// Ids reais (Spirit of Fire, DOA Alter #001; packages/core/test/fixtures/catalog-cards.json).
const SPIRIT = { cardId: 'LMyKyVC2O9', editionId: 'eslfpwkkbb', name: 'Spirit of Fire' };
const sample = () => addToBinder(createBinder({ id: 'b1', name: 'Trade', now: NOW }), SPIRIT, 2);

describe('IndexedDbBinderRepository', () => {
  it('grava, lê, recusa conflito e exclui', async () => {
    const repo = new IndexedDbBinderRepository({ factory: new IDBFactory() });
    const saved = await repo.save(sample(), null);
    expect(saved.revision).toBe(1);
    expect(await repo.get('b1')).toEqual({ kind: 'binder', binder: saved });
    await expect(repo.save(saved, 0)).rejects.toBeInstanceOf(DeckRepositoryError);
    await repo.delete('b1');
    expect(await repo.list()).toEqual([]);
  });

  it('registro ilegível aparece como tal e não é sobrescrito', async () => {
    const open = createUserDbOpener({ factory: new IDBFactory() });
    const db = await open();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('binders', 'readwrite');
      tx.objectStore('binders').put({ ...sample(), schemaVersion: 99, revision: 1 });
      tx.oncomplete = () => resolve();
    });
    const repo = new IndexedDbBinderRepository({ open });
    expect(await repo.get('b1')).toMatchObject({ kind: 'unreadable', problem: 'future-version' });
    await expect(repo.save(sample(), 1)).rejects.toBeInstanceOf(DeckRepositoryError);
  });
});

/** Banco como a versão 5 do app o deixava, com um registro de cada tipo. */
async function seedV5(factory: IDBFactory, records: Record<string, unknown>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = factory.open(USER_DB_NAME, 5);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of ['decks', 'wantlists', 'tierlists', 'tournaments'])
        db.createObjectStore(store, { keyPath: 'id' });
      db.createObjectStore(SYNC_BASES_STORE, { keyPath: ['userId', 'kind', 'id'] }).createIndex(
        'userId',
        'userId',
      );
      db.createObjectStore(TOURNAMENT_PHOTOS_STORE, { keyPath: 'photoId' });
    };
    request.onsuccess = () => {
      const db = request.result;
      const stores = Object.keys(records);
      const tx = db.transaction(stores, 'readwrite');
      for (const store of stores) tx.objectStore(store).put(records[store]);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  });
}

describe('atualização do banco do usuário (v5 → v6)', () => {
  it('cria o store de binders e preserva decks, wantlists, tierlists, torneios, fotos e bases', async () => {
    const factory = new IDBFactory();
    const deck = {
      ...createDeck({ id: 'd1', name: 'Deck', format: 'STANDARD', now: NOW }),
      revision: 2,
    };
    const wantlist = {
      ...addWant(createWantlist({ id: 'w1', name: 'Trocas', now: NOW }), SPIRIT),
      revision: 4,
    };
    const tierlist = {
      ...createTierlist({
        id: 'tl1',
        name: 'Champions',
        subject: { kind: 'champions', filter: null },
        now: NOW,
      }),
      revision: 3,
    };
    const base = createTournament({
      id: 't1',
      name: 'Liga',
      date: '2026-11-20',
      format: 'STANDARD',
      now: NOW,
    });
    const tournament = { ...addRound(base, newRound(base, 'r1')), revision: 5 };
    const syncBase = { userId: 'u1', kind: 'tournament', id: 't1', version: 2, revision: 5 };
    const photo = {
      photoId: 'p1',
      blob: null,
      mime: 'image/webp',
      uploadedFor: [],
      deleteFor: ['u1'],
    };
    await seedV5(factory, {
      decks: deck,
      wantlists: wantlist,
      tierlists: tierlist,
      tournaments: tournament,
      [SYNC_BASES_STORE]: syncBase,
      [TOURNAMENT_PHOTOS_STORE]: photo,
    });

    const open = createUserDbOpener({ factory });
    expect(await new IndexedDbDeckRepository({ open }).get('d1')).toMatchObject({
      kind: 'deck',
      deck: { id: 'd1', revision: 2 },
    });
    expect(await new IndexedDbWantlistRepository({ open }).get('w1')).toEqual({
      kind: 'wantlist',
      wantlist,
    });
    expect(await new IndexedDbTierlistRepository({ open }).get('tl1')).toEqual({
      kind: 'tierlist',
      tierlist,
    });
    expect(await new IndexedDbTournamentRepository({ open }).get('t1')).toMatchObject({
      kind: 'tournament',
      tournament: { id: 't1', revision: 5 },
    });
    expect((await new TournamentPhotoStore(open).get('p1'))?.deleteFor).toEqual(['u1']);
    const binders = new IndexedDbBinderRepository({ open });
    expect(await binders.list()).toEqual([]);
    expect((await binders.save(sample(), null)).revision).toBe(1);

    const db = await open();
    expect(db.version).toBe(USER_DB_VERSION);
    expect(USER_DB_VERSION).toBe(6);
    const kept = await new Promise((resolve) => {
      const request = db.transaction(SYNC_BASES_STORE).objectStore(SYNC_BASES_STORE).getAll();
      request.onsuccess = () => resolve(request.result);
    });
    expect(kept).toEqual([syncBase]);
  });
});
