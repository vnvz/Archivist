import type { SyncBase, SyncBaseStore, SyncKind } from '@ga-deckbuilder/core';
import { promisifyRequest, transactionDone } from '../lib/idb';
import { SYNC_BASES_STORE } from './user-db';

/**
 * Bases da sincronização em IndexedDB (object store `syncBases` do banco do
 * usuário): para cada conta e registro, a versão da nuvem e a revisão local na
 * última sincronização. Chave `[userId, kind, id]`, índice por `userId`.
 */
export class IndexedDbSyncBaseStore implements SyncBaseStore {
  constructor(private readonly open: () => Promise<IDBDatabase>) {}

  async list(userId: string): Promise<readonly SyncBase[]> {
    const db = await this.open();
    const index = db.transaction(SYNC_BASES_STORE, 'readonly').objectStore(SYNC_BASES_STORE);
    return (await promisifyRequest(index.index('userId').getAll(userId))) as SyncBase[];
  }

  async put(base: SyncBase): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(SYNC_BASES_STORE, 'readwrite');
    tx.objectStore(SYNC_BASES_STORE).put({ ...base });
    await transactionDone(tx);
  }

  /** Esquece todas as bases de uma conta (conta excluída). */
  async clear(userId: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(SYNC_BASES_STORE, 'readwrite');
    const store = tx.objectStore(SYNC_BASES_STORE);
    const keys = await promisifyRequest(store.index('userId').getAllKeys(userId));
    for (const key of keys) store.delete(key);
    await transactionDone(tx);
  }

  async delete(userId: string, kind: SyncKind, id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(SYNC_BASES_STORE, 'readwrite');
    tx.objectStore(SYNC_BASES_STORE).delete([userId, kind, id]);
    await transactionDone(tx);
  }
}
