import { describe, expect, it } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import {
  DeckRepositoryError,
  addRound,
  createTierlist,
  createTournament,
  newRound,
} from '@ga-deckbuilder/core';
import { IndexedDbTierlistRepository } from '../src/persistence/indexeddb-tierlist-repository';
import { IndexedDbTournamentRepository } from '../src/persistence/indexeddb-tournament-repository';
import { TournamentPhotoStore } from '../src/persistence/tournament-photo-store';
import {
  SYNC_BASES_STORE,
  USER_DB_NAME,
  USER_DB_VERSION,
  createUserDbOpener,
} from '../src/persistence/user-db';

const NOW = '2026-11-27T00:00:00.000Z';
const sample = () => {
  const t = createTournament({
    id: 't1',
    name: 'Liga',
    date: '2026-11-20',
    format: 'STANDARD',
    now: NOW,
  });
  return addRound(t, { ...newRound(t, 'r1'), games: { wins: 2, losses: 0, draws: 0 } });
};

describe('IndexedDbTournamentRepository', () => {
  it('grava, lê, recusa conflito e exclui', async () => {
    const repo = new IndexedDbTournamentRepository({ factory: new IDBFactory() });
    const saved = await repo.save(sample(), null);
    expect(saved.revision).toBe(1);
    expect(await repo.get('t1')).toEqual({ kind: 'tournament', tournament: saved });
    await expect(repo.save(saved, 0)).rejects.toBeInstanceOf(DeckRepositoryError);
    await repo.delete('t1');
    expect(await repo.list()).toEqual([]);
  });
});

describe('TournamentPhotoStore', () => {
  it('guarda o arquivo; remover depois de enviado deixa a pendência na conta', async () => {
    const open = createUserDbOpener({ factory: new IDBFactory() });
    const photos = new TournamentPhotoStore(open);
    const blob = new Blob(['x'], { type: 'image/webp' });
    await photos.put('p1', blob, 'image/webp');
    expect((await photos.get('p1'))?.uploadedFor).toEqual([]);
    // Só local: remover apaga de vez.
    await photos.remove('p1');
    expect(await photos.get('p1')).toBeNull();

    await photos.put('p2', blob, 'image/webp');
    await photos.markUploaded('p2', 'u1');
    await photos.remove('p2');
    const pending = await photos.get('p2');
    expect(pending?.blob).toBeNull();
    expect(pending?.deleteFor).toEqual(['u1']);
    await photos.clearDeletion('p2', 'u1');
    expect(await photos.get('p2')).toBeNull();
  });
});

describe('atualização do banco do usuário (v4 → v5)', () => {
  it('cria os stores de torneios e de fotos e preserva as tierlists e as bases', async () => {
    const factory = new IDBFactory();
    const tierlist = {
      ...createTierlist({
        id: 'tl1',
        name: 'Champions',
        subject: { kind: 'champions', filter: null },
        now: NOW,
      }),
      revision: 3,
    };
    const base = { userId: 'u1', kind: 'tierlist', id: 'tl1', version: 1, revision: 3 };
    // Banco como a versão 4 do app o deixava.
    await new Promise<void>((resolve, reject) => {
      const request = factory.open(USER_DB_NAME, 4);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('decks', { keyPath: 'id' });
        db.createObjectStore('wantlists', { keyPath: 'id' });
        db.createObjectStore(SYNC_BASES_STORE, { keyPath: ['userId', 'kind', 'id'] }).createIndex(
          'userId',
          'userId',
        );
        db.createObjectStore('tierlists', { keyPath: 'id' });
      };
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(['tierlists', SYNC_BASES_STORE], 'readwrite');
        tx.objectStore('tierlists').put(tierlist);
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
    expect(await new IndexedDbTierlistRepository({ open }).get('tl1')).toEqual({
      kind: 'tierlist',
      tierlist,
    });
    expect(await new IndexedDbTournamentRepository({ open }).list()).toEqual([]);
    expect(await new TournamentPhotoStore(open).list()).toEqual([]);
    const db = await open();
    expect(db.version).toBe(USER_DB_VERSION);
    expect(USER_DB_VERSION).toBeGreaterThanOrEqual(5);
    const kept = await new Promise((resolve) => {
      const request = db.transaction(SYNC_BASES_STORE).objectStore(SYNC_BASES_STORE).getAll();
      request.onsuccess = () => resolve(request.result);
    });
    expect(kept).toEqual([base]);
  });
});
