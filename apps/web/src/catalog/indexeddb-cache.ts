import { isCatalogSnapshot, type CatalogCache, type CatalogSnapshot } from '@ga-deckbuilder/core';
import { createDatabaseOpener, promisifyRequest, transactionDone } from '../lib/idb';

/**
 * Cache do snapshot do catálogo em IndexedDB.
 *
 * Banco separado dos dados do usuário (`ga-deckbuilder-user`): apagá-lo nunca
 * afeta decks salvos. Um único registro guarda o snapshot inteiro.
 */
const STORE = 'catalog';
const KEY = 'snapshot';

export class IndexedDbCatalogCache implements CatalogCache {
  private readonly open = createDatabaseOpener({
    name: 'ga-deckbuilder-cache',
    version: 1,
    upgrade: (db) => {
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    },
  });

  async get(): Promise<CatalogSnapshot | null> {
    const db = await this.open();
    const value: unknown = await promisifyRequest(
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
}
