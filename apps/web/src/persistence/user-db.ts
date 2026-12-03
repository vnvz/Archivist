import { DeckRepositoryError } from '@ga-deckbuilder/core';
import { messages } from '../i18n/store';
import { createDatabaseOpener, promisifyRequest, transactionDone } from '../lib/idb';

/**
 * Banco local dos dados do usuário (`ga-deckbuilder-user`), separado do cache
 * do catálogo. A versão do banco cuida só da estrutura (object stores); a forma
 * de cada registro é versionada pelo próprio `schemaVersion` e migrada na
 * leitura. Registros ilegíveis nunca são apagados ou sobrescritos sozinhos.
 *
 * Versões do banco:
 * - 1: `decks`.
 * - 2: `wantlists` (2026-11-16).
 * - 3: `syncBases` (2026-11-18): estado da última sincronização de cada registro
 *   com a conta na nuvem (ver `sync-base-store.ts`). Não guarda dados do usuário.
 * - 4: `tierlists` (2026-11-24). Os stores anteriores ficam intactos.
 * - 5: `tournaments` e `tournamentPhotos` (2026-11-27, spec 09): torneios e as fotos das
 *   listas usadas (o arquivo fica aqui; o registro do torneio guarda só os metadados).
 * - 6: `binders` (2026-12-03, spec 12): coleção pessoal. Os stores anteriores ficam intactos.
 */
export const USER_DB_NAME = 'ga-deckbuilder-user';
export const USER_DB_VERSION = 6;

export type UserStore = 'decks' | 'wantlists' | 'tierlists' | 'tournaments' | 'binders';

export const TOURNAMENT_PHOTOS_STORE = 'tournamentPhotos';

export const SYNC_BASES_STORE = 'syncBases';

export function upgradeUserDb(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) db.createObjectStore('decks', { keyPath: 'id' });
  if (oldVersion < 2) db.createObjectStore('wantlists', { keyPath: 'id' });
  if (oldVersion < 3) {
    const bases = db.createObjectStore(SYNC_BASES_STORE, { keyPath: ['userId', 'kind', 'id'] });
    bases.createIndex('userId', 'userId');
  }
  if (oldVersion < 4) db.createObjectStore('tierlists', { keyPath: 'id' });
  if (oldVersion < 5) {
    db.createObjectStore('tournaments', { keyPath: 'id' });
    db.createObjectStore(TOURNAMENT_PHOTOS_STORE, { keyPath: 'photoId' });
  }
  if (oldVersion < 6) db.createObjectStore('binders', { keyPath: 'id' });
}

export interface UserDbOptions {
  readonly factory?: IDBFactory | undefined;
  readonly name?: string | undefined;
}

export function createUserDbOpener(options: UserDbOptions = {}): () => Promise<IDBDatabase> {
  return createDatabaseOpener({
    name: options.name ?? USER_DB_NAME,
    version: USER_DB_VERSION,
    factory: options.factory,
    upgrade: upgradeUserDb,
  });
}

/** Textos de erro do armazenamento (no idioma atual) de um tipo de registro. */
export interface StoreMessages {
  readonly readAll: string;
  readonly read: string;
  readonly save: string;
  readonly remove: string;
}

function storageError(message: string, cause: unknown): DeckRepositoryError {
  if (cause instanceof DeckRepositoryError) return cause;
  const detail =
    cause instanceof DOMException && cause.name === 'QuotaExceededError'
      ? messages().storage.quota
      : '';
  return new DeckRepositoryError('storage', message + detail, { cause });
}

export interface RecordStoreConfig<T, R> {
  readonly store: UserStore;
  readonly open: () => Promise<IDBDatabase>;
  /** Converte o valor armazenado em registro (válido ou ilegível). */
  readonly toRecord: (id: string, value: unknown) => R;
  /** Verifica a revisão e devolve o que gravar, ou lança `DeckRepositoryError`. */
  readonly prepareSave: (current: unknown, value: T, expectedRevision: number | null) => T;
  readonly messages: () => StoreMessages;
}

/**
 * Operações comuns de um object store de registros com revisão (decks,
 * wantlists). A gravação lê, confere a revisão e grava na mesma transação.
 */
export class IndexedDbRecordStore<T extends { readonly id: string }, R> {
  constructor(private readonly config: RecordStoreConfig<T, R>) {}

  async list(): Promise<readonly R[]> {
    const { store: name, open, toRecord } = this.config;
    try {
      const db = await open();
      const store = db.transaction(name, 'readonly').objectStore(name);
      const [keys, values] = await Promise.all([
        promisifyRequest(store.getAllKeys()),
        promisifyRequest(store.getAll()),
      ]);
      return values.map((value: unknown, i) => toRecord(String(keys[i]), value));
    } catch (error) {
      throw storageError(this.config.messages().readAll, error);
    }
  }

  async get(id: string): Promise<R | null> {
    const { store: name, open, toRecord } = this.config;
    try {
      const db = await open();
      const value: unknown = await promisifyRequest(
        db.transaction(name, 'readonly').objectStore(name).get(id),
      );
      return value === undefined ? null : toRecord(id, value);
    } catch (error) {
      throw storageError(this.config.messages().read, error);
    }
  }

  async save(value: T, expectedRevision: number | null): Promise<T> {
    const { store: name, open, prepareSave } = this.config;
    let db: IDBDatabase;
    try {
      db = await open();
    } catch (error) {
      throw storageError(messages().storage.open, error);
    }
    return new Promise<T>((resolve, reject) => {
      let saved: T | null = null;
      let failure: unknown = null;
      const tx = db.transaction(name, 'readwrite');
      const store = tx.objectStore(name);
      const read = store.get(value.id);
      read.onsuccess = () => {
        try {
          saved = prepareSave(read.result, value, expectedRevision);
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
      tx.onabort = () => reject(storageError(this.config.messages().save, failure ?? tx.error));
    });
  }

  async delete(id: string): Promise<void> {
    const { store: name, open } = this.config;
    try {
      const db = await open();
      const tx = db.transaction(name, 'readwrite');
      tx.objectStore(name).delete(id);
      await transactionDone(tx);
    } catch (error) {
      throw storageError(this.config.messages().remove, error);
    }
  }
}
