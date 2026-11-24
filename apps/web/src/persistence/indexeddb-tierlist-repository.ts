import {
  prepareTierlistSave,
  toStoredTierlistRecord,
  type StoredTierlistRecord,
  type Tierlist,
  type TierlistId,
  type TierlistRepository,
} from '@ga-deckbuilder/core';
import { messages } from '../i18n/store';
import { IndexedDbRecordStore, createUserDbOpener, type UserDbOptions } from './user-db';

/** Repositório de tierlists em IndexedDB (object store `tierlists`; ver `user-db.ts`). */
export class IndexedDbTierlistRepository implements TierlistRepository {
  private readonly records: IndexedDbRecordStore<Tierlist, StoredTierlistRecord>;

  constructor(options: UserDbOptions & { open?: () => Promise<IDBDatabase> } = {}) {
    this.records = new IndexedDbRecordStore({
      store: 'tierlists',
      open: options.open ?? createUserDbOpener(options),
      toRecord: toStoredTierlistRecord,
      prepareSave: prepareTierlistSave,
      messages: () => messages().tierlistStorage,
    });
  }

  list(): Promise<readonly StoredTierlistRecord[]> {
    return this.records.list();
  }

  get(id: TierlistId): Promise<StoredTierlistRecord | null> {
    return this.records.get(id);
  }

  save(tierlist: Tierlist, expectedRevision: number | null): Promise<Tierlist> {
    return this.records.save(tierlist, expectedRevision);
  }

  delete(id: TierlistId): Promise<void> {
    return this.records.delete(id);
  }
}
