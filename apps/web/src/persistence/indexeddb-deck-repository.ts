import {
  prepareSave,
  toStoredDeckRecord,
  type Deck,
  type DeckId,
  type DeckRepository,
  type StoredDeckRecord,
} from '@ga-deckbuilder/core';
import { messages } from '../i18n/store';
import { IndexedDbRecordStore, createUserDbOpener, type UserDbOptions } from './user-db';

export { USER_DB_NAME } from './user-db';

/**
 * Repositório de decks em IndexedDB (object store `decks` do banco do
 * usuário; ver `user-db.ts`). A forma de cada deck é versionada por
 * `schemaVersion` e migrada na leitura (`parseStoredDeck`).
 */
export class IndexedDbDeckRepository implements DeckRepository {
  private readonly records: IndexedDbRecordStore<Deck, StoredDeckRecord>;

  constructor(options: UserDbOptions & { open?: () => Promise<IDBDatabase> } = {}) {
    this.records = new IndexedDbRecordStore({
      store: 'decks',
      open: options.open ?? createUserDbOpener(options),
      toRecord: toStoredDeckRecord,
      prepareSave,
      messages: () => messages().storage,
    });
  }

  list(): Promise<readonly StoredDeckRecord[]> {
    return this.records.list();
  }

  get(id: DeckId): Promise<StoredDeckRecord | null> {
    return this.records.get(id);
  }

  save(deck: Deck, expectedRevision: number | null): Promise<Deck> {
    return this.records.save(deck, expectedRevision);
  }

  delete(id: DeckId): Promise<void> {
    return this.records.delete(id);
  }
}
