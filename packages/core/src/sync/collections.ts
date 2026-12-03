import type { Deck } from '../domain/deck';
import type { DeckRepository } from '../domain/deck-repository';
import { parseStoredDeck } from '../domain/deck-schema';
import type { Wantlist } from '../domain/wantlist';
import type { WantlistRepository } from '../domain/wantlist-repository';
import { parseStoredWantlist } from '../domain/wantlist-repository';
import type { Tierlist } from '../domain/tierlist';
import { parseStoredTierlist, type TierlistRepository } from '../domain/tierlist-repository';
import type { Tournament } from '../domain/tournament';
import { parseStoredTournament, type TournamentRepository } from '../domain/tournament-repository';
import type { Binder } from '../domain/binder';
import { parseStoredBinder, type BinderRepository } from '../domain/binder-repository';
import type { SyncChange, SyncCollection } from './sync';

/** Decks locais vistos pela sincronização (usa o mesmo repositório da interface). */
export function deckSyncCollection(
  repo: DeckRepository,
  changed: (change: SyncChange) => void = () => undefined,
): SyncCollection<Deck> {
  return {
    kind: 'deck',
    async list() {
      return (await repo.list()).map((record) =>
        record.kind === 'deck'
          ? { ok: true as const, value: record.deck }
          : { ok: false as const, id: record.id },
      );
    },
    save: (deck, expectedRevision) => repo.save(deck, expectedRevision),
    async delete(id, expectedRevision) {
      const current = await repo.get(id);
      if (current?.kind !== 'deck' || current.deck.revision !== expectedRevision) return false;
      await repo.delete(id);
      return true;
    },
    parse(data) {
      const result = parseStoredDeck(data);
      return result.ok ? result.deck : null;
    },
    changed,
  };
}

/** Wantlists locais vistas pela sincronização. */
export function wantlistSyncCollection(
  repo: WantlistRepository,
  changed: (change: SyncChange) => void = () => undefined,
): SyncCollection<Wantlist> {
  return {
    kind: 'wantlist',
    async list() {
      return (await repo.list()).map((record) =>
        record.kind === 'wantlist'
          ? { ok: true as const, value: record.wantlist }
          : { ok: false as const, id: record.id },
      );
    },
    save: (wantlist, expectedRevision) => repo.save(wantlist, expectedRevision),
    async delete(id, expectedRevision) {
      const current = await repo.get(id);
      if (current?.kind !== 'wantlist' || current.wantlist.revision !== expectedRevision) {
        return false;
      }
      await repo.delete(id);
      return true;
    },
    parse(data) {
      const result = parseStoredWantlist(data);
      return result.ok ? result.wantlist : null;
    },
    changed,
  };
}

/** Tierlists locais vistas pela sincronização. */
export function tierlistSyncCollection(
  repo: TierlistRepository,
  changed: (change: SyncChange) => void = () => undefined,
): SyncCollection<Tierlist> {
  return {
    kind: 'tierlist',
    async list() {
      return (await repo.list()).map((record) =>
        record.kind === 'tierlist'
          ? { ok: true as const, value: record.tierlist }
          : { ok: false as const, id: record.id },
      );
    },
    save: (tierlist, expectedRevision) => repo.save(tierlist, expectedRevision),
    async delete(id, expectedRevision) {
      const current = await repo.get(id);
      if (current?.kind !== 'tierlist' || current.tierlist.revision !== expectedRevision) {
        return false;
      }
      await repo.delete(id);
      return true;
    },
    parse(data) {
      const result = parseStoredTierlist(data);
      return result.ok ? result.tierlist : null;
    },
    changed,
  };
}

/**
 * Torneios locais vistos pela sincronização (spec 09 §9). A foto da lista não vai no
 * registro: só os metadados; o arquivo segue pelo Storage (`account/tournament-photos.ts`).
 */
export function tournamentSyncCollection(
  repo: TournamentRepository,
  changed: (change: SyncChange) => void = () => undefined,
): SyncCollection<Tournament> {
  return {
    kind: 'tournament',
    async list() {
      return (await repo.list()).map((record) =>
        record.kind === 'tournament'
          ? { ok: true as const, value: record.tournament }
          : { ok: false as const, id: record.id },
      );
    },
    save: (tournament, expectedRevision) => repo.save(tournament, expectedRevision),
    async delete(id, expectedRevision) {
      const current = await repo.get(id);
      if (current?.kind !== 'tournament' || current.tournament.revision !== expectedRevision) {
        return false;
      }
      await repo.delete(id);
      return true;
    },
    parse(data) {
      const result = parseStoredTournament(data);
      return result.ok ? result.tournament : null;
    },
    changed,
  };
}

/** Binders locais vistos pela sincronização (spec 12; sem arquivos externos). */
export function binderSyncCollection(
  repo: BinderRepository,
  changed: (change: SyncChange) => void = () => undefined,
): SyncCollection<Binder> {
  return {
    kind: 'binder',
    async list() {
      return (await repo.list()).map((record) =>
        record.kind === 'binder'
          ? { ok: true as const, value: record.binder }
          : { ok: false as const, id: record.id },
      );
    },
    save: (binder, expectedRevision) => repo.save(binder, expectedRevision),
    async delete(id, expectedRevision) {
      const current = await repo.get(id);
      if (current?.kind !== 'binder' || current.binder.revision !== expectedRevision) {
        return false;
      }
      await repo.delete(id);
      return true;
    },
    parse(data) {
      const result = parseStoredBinder(data);
      return result.ok ? result.binder : null;
    },
    changed,
  };
}
