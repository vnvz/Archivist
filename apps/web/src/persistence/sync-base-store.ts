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

  async delete(userId: string, kind: SyncKind, id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(SYNC_BASES_STORE, 'readwrite');
    tx.objectStore(SYNC_BASES_STORE).delete([userId, kind, id]);
    await transactionDone(tx);
  }
}
