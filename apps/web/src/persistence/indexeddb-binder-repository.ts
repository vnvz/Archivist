import {
  prepareBinderSave,
  toStoredBinderRecord,
  type Binder,
  type BinderId,
  type BinderRepository,
  type StoredBinderRecord,
} from '@ga-deckbuilder/core';
import { messages } from '../i18n/store';
import { IndexedDbRecordStore, createUserDbOpener, type UserDbOptions } from './user-db';

/** Repositório de binders em IndexedDB (object store `binders`; ver `user-db.ts`). */
export class IndexedDbBinderRepository implements BinderRepository {
  private readonly records: IndexedDbRecordStore<Binder, StoredBinderRecord>;

  constructor(options: UserDbOptions & { open?: () => Promise<IDBDatabase> } = {}) {
    this.records = new IndexedDbRecordStore({
      store: 'binders',
      open: options.open ?? createUserDbOpener(options),
      toRecord: toStoredBinderRecord,
      prepareSave: prepareBinderSave,
      messages: () => messages().binderStorage,
    });
  }

  list(): Promise<readonly StoredBinderRecord[]> {
    return this.records.list();
  }

  get(id: BinderId): Promise<StoredBinderRecord | null> {
    return this.records.get(id);
  }

  save(binder: Binder, expectedRevision: number | null): Promise<Binder> {
    return this.records.save(binder, expectedRevision);
  }

  delete(id: BinderId): Promise<void> {
    return this.records.delete(id);
  }
}
