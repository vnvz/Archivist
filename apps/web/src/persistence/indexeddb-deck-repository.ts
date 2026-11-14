import {
  DeckRepositoryError,
  prepareSave,
  toStoredDeckRecord,
  type Deck,
  type DeckId,
  type DeckRepository,
  type StoredDeckRecord,
} from '@ga-deckbuilder/core';
import { messages } from '../i18n/store';
import { createDatabaseOpener, promisifyRequest, transactionDone } from '../lib/idb';

/**
 * Repositório de decks em IndexedDB.
 *
 * Banco `ga-deckbuilder-user`, separado do cache do catálogo. A versão do banco
 * (`DB_VERSION`) cuida apenas da estrutura (object stores); a forma de cada deck
 * é versionada por `schemaVersion` e migrada na leitura (`parseStoredDeck`).
 * Registros ilegíveis nunca são apagados ou sobrescritos automaticamente.
 */
export const USER_DB_NAME = 'ga-deckbuilder-user';
const DB_VERSION = 1;
const STORE = 'decks';

function storageError(message: string, cause: unknown): DeckRepositoryError {
  if (cause instanceof DeckRepositoryError) return cause;
  const detail =
    cause instanceof DOMException && cause.name === 'QuotaExceededError'
      ? messages().storage.quota
      : '';
  return new DeckRepositoryError('storage', message + detail, { cause });
}

export class IndexedDbDeckRepository implements DeckRepository {
  private readonly open: () => Promise<IDBDatabase>;

  constructor(options: { factory?: IDBFactory; name?: string } = {}) {
    this.open = createDatabaseOpener({
      name: options.name ?? USER_DB_NAME,
      version: DB_VERSION,
      factory: options.factory,
      upgrade: (db, oldVersion) => {
        if (oldVersion < 1) db.createObjectStore(STORE, { keyPath: 'id' });
      },
    });
  }

  async list(): Promise<readonly StoredDeckRecord[]> {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const [keys, values] = await Promise.all([
        promisifyRequest(store.getAllKeys()),
        promisifyRequest(store.getAll()),
      ]);
      return values.map((value: unknown, i) => toStoredDeckRecord(String(keys[i]), value));
    } catch (error) {
      throw storageError(messages().storage.readAll, error);
    }
  }

  async get(id: DeckId): Promise<StoredDeckRecord | null> {
    try {
      const db = await this.open();
      const value: unknown = await promisifyRequest(
        db.transaction(STORE, 'readonly').objectStore(STORE).get(id),
      );
      return value === undefined ? null : toStoredDeckRecord(id, value);
    } catch (error) {
      throw storageError(messages().storage.read, error);
    }
  }

  /** Leitura, verificação de revisão e gravação na mesma transação (atômica). */
  async save(deck: Deck, expectedRevision: number | null): Promise<Deck> {
    let db: IDBDatabase;
    try {
      db = await this.open();
    } catch (error) {
      throw storageError(messages().storage.open, error);
    }
    return new Promise<Deck>((resolve, reject) => {
      let saved: Deck | null = null;
      let failure: unknown = null;
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const read = store.get(deck.id);
      read.onsuccess = () => {
        try {
          saved = prepareSave(read.result, deck, expectedRevision);
          store.put(saved);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => {
        if (saved) resolve(saved);
        else reject(storageError(messages().storage.unconfirmed, null));
      };
      const fail = () => reject(storageError(messages().storage.save, failure ?? tx.error));
      tx.onabort = fail;
    });
  }

  async delete(id: DeckId): Promise<void> {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      await transactionDone(tx);
    } catch (error) {
      throw storageError(messages().storage.remove, error);
    }
  }
}
