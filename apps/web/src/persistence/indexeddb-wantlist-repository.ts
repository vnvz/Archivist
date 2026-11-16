import {
  prepareWantlistSave,
  toStoredWantlistRecord,
  type StoredWantlistRecord,
  type Wantlist,
  type WantlistId,
  type WantlistRepository,
} from '@ga-deckbuilder/core';
import { messages } from '../i18n/store';
import { IndexedDbRecordStore, createUserDbOpener, type UserDbOptions } from './user-db';

/** Repositório de wantlists em IndexedDB (object store `wantlists`; ver `user-db.ts`). */
export class IndexedDbWantlistRepository implements WantlistRepository {
  private readonly records: IndexedDbRecordStore<Wantlist, StoredWantlistRecord>;

  constructor(options: UserDbOptions & { open?: () => Promise<IDBDatabase> } = {}) {
    this.records = new IndexedDbRecordStore({
      store: 'wantlists',
      open: options.open ?? createUserDbOpener(options),
      toRecord: toStoredWantlistRecord,
      prepareSave: prepareWantlistSave,
      messages: () => messages().wantlistStorage,
    });
  }

  list(): Promise<readonly StoredWantlistRecord[]> {
    return this.records.list();
  }

  get(id: WantlistId): Promise<StoredWantlistRecord | null> {
    return this.records.get(id);
  }

  save(wantlist: Wantlist, expectedRevision: number | null): Promise<Wantlist> {
    return this.records.save(wantlist, expectedRevision);
  }

  delete(id: WantlistId): Promise<void> {
    return this.records.delete(id);
  }
}
