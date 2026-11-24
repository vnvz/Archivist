import type { Deck } from '../domain/deck';
import type { DeckRepository } from '../domain/deck-repository';
import { parseStoredDeck } from '../domain/deck-schema';
import type { Wantlist } from '../domain/wantlist';
import type { WantlistRepository } from '../domain/wantlist-repository';
import { parseStoredWantlist } from '../domain/wantlist-repository';
import type { Tierlist } from '../domain/tierlist';
import { parseStoredTierlist, type TierlistRepository } from '../domain/tierlist-repository';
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
