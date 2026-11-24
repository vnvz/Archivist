import { isPriceSnapshot, type PriceSnapshot, type VersionedCache } from '@ga-deckbuilder/core';
import { createDatabaseOpener, promisifyRequest, transactionDone } from '../lib/idb';

/**
 * Cache dos preços em IndexedDB, num **banco próprio** (`ga-deckbuilder-prices`):
 * não mexe na versão do banco do catálogo nem nos dados do usuário. Um
 * registro guarda o snapshot inteiro.
 */
export const PRICES_DB_NAME = 'ga-deckbuilder-prices';
const STORE = 'prices';
const KEY = 'snapshot';

export class IndexedDbPriceCache implements VersionedCache<PriceSnapshot> {
  private readonly open: () => Promise<IDBDatabase>;

  constructor(factory?: IDBFactory) {
    this.open = createDatabaseOpener({
      name: PRICES_DB_NAME,
      version: 1,
      factory,
      upgrade: (db) => {
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      },
    });
  }

  async get(): Promise<PriceSnapshot | null> {
    const db = await this.open();
    const value: unknown = await promisifyRequest(
      db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY),
    );
    // Esquema antigo ou dado corrompido: trata como ausente.
    return isPriceSnapshot(value) ? value : null;
  }

  async put(snapshot: PriceSnapshot): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(snapshot, KEY);
    await transactionDone(tx);
  }
}
