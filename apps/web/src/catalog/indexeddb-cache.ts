import { isCatalogSnapshot, type CatalogCache, type CatalogSnapshot } from '@ga-deckbuilder/core';

/**
 * Cache do snapshot do catálogo em IndexedDB.
 *
 * Banco separado dos dados do usuário (decks, Fase 3): apagá-lo nunca afeta
 * decks salvos. Um único registro guarda o snapshot inteiro.
 */
const DB_NAME = 'ga-deckbuilder-cache';
const DB_VERSION = 1;
const STORE = 'catalog';
const KEY = 'snapshot';

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Falha no IndexedDB'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Falha na transação do IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new Error('Transação do IndexedDB abortada'));
  });
}

export class IndexedDbCatalogCache implements CatalogCache {
  private db: Promise<IDBDatabase> | null = null;

  async get(): Promise<CatalogSnapshot | null> {
    const db = await this.open();
    const value: unknown = await promisify(
      db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY),
    );
    // Esquema antigo ou dado corrompido: trata como ausente (será baixado de novo).
    return isCatalogSnapshot(value) ? value : null;
  }

  async put(snapshot: CatalogSnapshot): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(snapshot, KEY);
    await transactionDone(tx);
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB indisponível neste navegador.'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Falha ao abrir o IndexedDB'));
    });
    // Permite nova tentativa se a abertura falhar.
    this.db.catch(() => {
      this.db = null;
    });
    return this.db;
  }
}
