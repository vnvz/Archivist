import {
  DeckRepositoryError,
  EMPTY_QUERY,
  NameNotAllowedError,
  TIERLIST_DESCRIPTION_MAX_LENGTH,
  TIERLIST_NAME_MAX_LENGTH,
  TIERS_MAX,
  TIER_LABEL_MAX_LENGTH,
  TierlistOperationError,
  addTierItems,
  assertNameAllowed,
  buildCardIndex,
  createTierlist,
  duplicateTierlist,
  renameTierlist,
  searchCards,
  touchTierlist,
  type CardQuery,
  type CatalogCard,
  type Tierlist,
  type TierlistFilter,
  type TierlistId,
  type TierlistSubject,
} from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { publishTierlistEvent } from '../../persistence/tierlist-events';
import { newDeckId, nowIso, tierlistRepository } from '../../services';

/**
 * Ações sobre tierlists fora do editor (lista, deck compartilhado). Cada ação
 * grava no repositório e avisa as outras abas; um editor aberto da mesma
 * tierlist recarrega (ou acusa conflito, se tiver alterações pendentes).
 */

/** Adição em massa ao criar: acima disso, só as primeiras entram (com aviso). */
export const BULK_ADD_LIMIT = 400;

async function save(tierlist: Tierlist, expectedRevision: number | null): Promise<Tierlist> {
  const saved = await tierlistRepository.save(tierlist, expectedRevision);
  publishTierlistEvent({ type: 'saved', id: saved.id, revision: saved.revision });
  return saved;
}

/** Cartas que atendem ao filtro do assunto (Champions: só `CHAMPION`, e os níveis escolhidos). */
export function matchSubject(
  cards: readonly CatalogCard[],
  kind: TierlistSubject['kind'],
  filter: TierlistFilter,
): CatalogCard[] {
  const query: CardQuery =
    kind === 'champions' ? { ...filter.query, types: ['CHAMPION'] } : filter.query;
  const found = searchCards(buildCardIndex(cards), query);
  return filter.levels.length > 0 && kind === 'champions'
    ? found.filter((card) => card.level !== null && filter.levels.includes(card.level))
    : found;
}

export const EMPTY_FILTER: TierlistFilter = { query: EMPTY_QUERY, levels: [] };

/** Cria a tierlist já com as cartas do filtro em "Sem tier" (até `BULK_ADD_LIMIT`). */
export function createNewTierlist(
  name: string,
  kind: TierlistSubject['kind'],
  filter: TierlistFilter,
  matches: readonly CatalogCard[],
): Promise<Tierlist> {
  assertNameAllowed(name, 'tierlist');
  const created = createTierlist({
    id: newDeckId(),
    name,
    subject: { kind, filter },
    now: nowIso(),
  });
  const { tierlist } = addTierItems(
    created,
    matches.slice(0, BULK_ADD_LIMIT).map((card) => ({ cardId: card.id, name: card.name })),
  );
  return save(tierlist, null);
}

export function renameExistingTierlist(tierlist: Tierlist, name: string): Promise<Tierlist> {
  const renamed = renameTierlist(tierlist, name);
  if (renamed.name === tierlist.name) return Promise.resolve(tierlist);
  assertNameAllowed(renamed.name, 'tierlist');
  return save(touchTierlist(renamed, nowIso()), tierlist.revision);
}

export function copyTierlistName(name: string): string {
  const suffix = messages().deckList.copySuffix;
  return name.slice(0, TIERLIST_NAME_MAX_LENGTH - suffix.length) + suffix;
}

export function duplicateExistingTierlist(tierlist: Tierlist): Promise<Tierlist> {
  return save(
    duplicateTierlist(tierlist, {
      id: newDeckId(),
      name: copyTierlistName(tierlist.name),
      now: nowIso(),
    }),
    null,
  );
}

/** Salva uma tierlist recebida por link como nova (id e datas novos). */
export function saveTierlistCopy(tierlist: Tierlist): Promise<Tierlist> {
  assertNameAllowed(tierlist.name, 'tierlist');
  const now = nowIso();
  return save({ ...tierlist, id: newDeckId(), createdAt: now, updatedAt: now, revision: 0 }, null);
}

export async function deleteTierlist(id: TierlistId): Promise<void> {
  await tierlistRepository.delete(id);
  publishTierlistEvent({ type: 'deleted', id });
}

/** Mensagem, no idioma atual, para um erro de operação ou gravação de tierlist. */
export function describeTierlistError(error: unknown): string {
  const t = messages().tierlists.errors;
  if (error instanceof NameNotAllowedError) return messages().names.notAllowed[error.field];
  if (error instanceof TierlistOperationError) {
    switch (error.code) {
      case 'invalid-name':
        return t.name(TIERLIST_NAME_MAX_LENGTH);
      case 'invalid-description':
        return t.description(TIERLIST_DESCRIPTION_MAX_LENGTH);
      case 'invalid-label':
        return t.label(TIER_LABEL_MAX_LENGTH);
      case 'invalid-color':
        return t.color;
      case 'too-many-tiers':
        return t.tooManyTiers(TIERS_MAX);
      case 'last-tier':
        return t.lastTier;
      case 'unknown-tier':
        return t.unknownTier;
    }
  }
  if (error instanceof DeckRepositoryError) {
    switch (error.kind) {
      case 'conflict':
        return error.reason === 'deleted' ? t.deletedElsewhere : t.changedElsewhere;
      case 'not-writable':
        return t.notWritable;
      case 'not-found':
        return t.notFound;
      case 'storage':
        return error.message;
    }
  }
  return error instanceof Error ? error.message : messages().common.unexpectedError;
}
