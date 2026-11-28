import {
  prepareTournamentSave,
  toStoredTournamentRecord,
  type StoredTournamentRecord,
  type Tournament,
  type TournamentId,
  type TournamentRepository,
} from '@ga-deckbuilder/core';
import { messages } from '../i18n/store';
import { IndexedDbRecordStore, createUserDbOpener, type UserDbOptions } from './user-db';

/** Repositório de torneios em IndexedDB (object store `tournaments`; ver `user-db.ts`). */
export class IndexedDbTournamentRepository implements TournamentRepository {
  private readonly records: IndexedDbRecordStore<Tournament, StoredTournamentRecord>;

  constructor(options: UserDbOptions & { open?: () => Promise<IDBDatabase> } = {}) {
    this.records = new IndexedDbRecordStore({
      store: 'tournaments',
      open: options.open ?? createUserDbOpener(options),
      toRecord: toStoredTournamentRecord,
      prepareSave: prepareTournamentSave,
      messages: () => messages().tournamentStorage,
    });
  }

  list(): Promise<readonly StoredTournamentRecord[]> {
    return this.records.list();
  }

  get(id: TournamentId): Promise<StoredTournamentRecord | null> {
    return this.records.get(id);
  }

  save(tournament: Tournament, expectedRevision: number | null): Promise<Tournament> {
    return this.records.save(tournament, expectedRevision);
  }

  delete(id: TournamentId): Promise<void> {
    return this.records.delete(id);
  }
}
