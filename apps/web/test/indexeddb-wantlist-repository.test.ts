import { describe, expect, it } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import {
  DeckRepositoryError,
  addCard,
  addWant,
  createDeck,
  createWantlist,
  type Wantlist,
} from '@ga-deckbuilder/core';
import { IndexedDbDeckRepository } from '../src/persistence/indexeddb-deck-repository';
import { IndexedDbWantlistRepository } from '../src/persistence/indexeddb-wantlist-repository';
import { RecordSaver } from '../src/persistence/deck-saver';
import { createUserDbOpener, USER_DB_NAME, USER_DB_VERSION } from '../src/persistence/user-db';

const NOW = '2026-11-16T00:00:00.000Z';
// Cartas reais (packages/core/test/fixtures/catalog-cards.json).
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const SPIRIT_DOA = { cardId: 'LMyKyVC2O9', name: 'Spirit of Fire', editionId: 'eslfpwkkbb' };
const wantlist = createWantlist({ id: 'w1', name: 'Trocas', now: NOW });

async function kindOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error instanceof DeckRepositoryError ? error.kind : 'other';
  }
  return null;
}

describe('IndexedDbWantlistRepository', () => {
  it('grava e recupera (nova instância), com versão e observação', async () => {
    const factory = new IDBFactory();
    const repo = new IndexedDbWantlistRepository({ factory });
    const saved = await repo.save(
      addWant(addWant(wantlist, SLIME, 2), SPIRIT_DOA, 1, 'Foil'),
      null,
    );
    expect(saved.revision).toBe(1);
    const reopened = new IndexedDbWantlistRepository({ factory });
    expect(await reopened.get('w1')).toEqual({ kind: 'wantlist', wantlist: saved });
    expect(await reopened.list()).toEqual([{ kind: 'wantlist', wantlist: saved }]);
  });

  it('recusa revisão desatualizada e gravação sobre wantlist excluída', async () => {
    const repo = new IndexedDbWantlistRepository({ factory: new IDBFactory() });
    const first = await repo.save(wantlist, null);
    await repo.save(addWant(first, SLIME), 1);
    expect(await kindOf(repo.save(first, 1))).toBe('conflict');
    await repo.delete('w1');
    expect(await kindOf(repo.save(first, 2))).toBe('conflict');
    expect(await repo.get('w1')).toBeNull();
  });

  it('decks e wantlists ficam em object stores separados da mesma conexão', async () => {
    const open = createUserDbOpener({ factory: new IDBFactory() });
    const decks = new IndexedDbDeckRepository({ open });
    const wants = new IndexedDbWantlistRepository({ open });
    await decks.save(createDeck({ id: 'x', name: 'D', format: 'STANDARD', now: NOW }), null);
    await wants.save(createWantlist({ id: 'x', name: 'W', now: NOW }), null);
    expect((await decks.list()).map((r) => r.kind)).toEqual(['deck']);
    expect((await wants.list()).map((r) => r.kind)).toEqual(['wantlist']);
  });
});

describe('atualização do banco do usuário (v1 → atual)', () => {
  it('cria o store de wantlists e preserva os decks gravados pela versão anterior', async () => {
    const factory = new IDBFactory();
    // Banco como a versão anterior do app o deixava: só o store `decks`, versão 1.
    const deck = addCard(
      createDeck({ id: 'd1', name: 'Silvie', format: 'STANDARD', now: NOW }),
      'main',
      SLIME,
      4,
    );
    await new Promise<void>((resolve, reject) => {
      const request = factory.open(USER_DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('decks', { keyPath: 'id' });
      request.onsuccess = () => {
        const tx = request.result.transaction('decks', 'readwrite');
        tx.objectStore('decks').put({ ...deck, revision: 3 });
        tx.oncomplete = () => {
          request.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });

    const open = createUserDbOpener({ factory });
    const decks = new IndexedDbDeckRepository({ open });
    const wants = new IndexedDbWantlistRepository({ open });
    expect(await decks.get('d1')).toEqual({ kind: 'deck', deck: { ...deck, revision: 3 } });
    expect(await wants.list()).toEqual([]);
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
  });
});

describe('RecordSaver com wantlists', () => {
  it('salva alterações e acusa conflito com outra aba', async () => {
    const repo = new IndexedDbWantlistRepository({ factory: new IDBFactory() });
    const saved = await repo.save(wantlist, null);
    const saver = new RecordSaver<Wantlist>(
      {
        save: (w, expected) => repo.save(w, expected),
        currentRevision: async (id) => {
          const r = await repo.get(id);
          return r?.kind === 'wantlist' ? r.wantlist.revision : null;
        },
      },
      saved.revision,
      { describeError: () => 'conflito' },
    );
    saver.update(addWant(saved, SLIME));
    await saver.flush();
    expect(saver.getStatus()).toMatchObject({ state: 'saved', revision: 2 });

    // Outra aba grava por cima: a próxima gravação daqui detecta o conflito.
    const record = await repo.get('w1');
    if (record?.kind !== 'wantlist') throw new Error('esperava uma wantlist');
    await repo.save(addWant(record.wantlist, SPIRIT_DOA), 2);
    saver.update(addWant(saved, SLIME, 3));
    await saver.flush();
    expect(saver.getStatus()).toMatchObject({ state: 'conflict', message: 'conflito' });

    // "Manter as alterações desta aba" grava por cima da revisão atual.
    await saver.overwrite(addWant(saved, SLIME, 3));
    expect(saver.getStatus()).toMatchObject({ state: 'saved', revision: 4 });
    saver.dispose();
  });
});
