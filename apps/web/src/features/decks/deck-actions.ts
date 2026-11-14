import {
  DECK_NAME_MAX_LENGTH,
  DeckRepositoryError,
  createDeck,
  duplicateDeck,
  normalizeDeckName,
  renameDeck,
  replaceDeckContents,
  setFavorite,
  setFolder,
  setTags,
  touchDeck,
  type Deck,
  type DeckId,
  type FormatId,
} from '@ga-deckbuilder/core';
import { publishDeckEvent } from '../../persistence/deck-events';
import { deckRepository, newDeckId, nowIso } from '../../services';

/**
 * Ações de gerenciamento de decks usadas pela lista. Cada ação grava no
 * repositório e avisa as outras abas. Erros são propagados para a UI.
 */

async function save(deck: Deck, expectedRevision: number | null): Promise<Deck> {
  const saved = await deckRepository.save(deck, expectedRevision);
  publishDeckEvent({ type: 'saved', id: saved.id, revision: saved.revision });
  return saved;
}

export function createNewDeck(name: string, format: FormatId): Promise<Deck> {
  const deck = createDeck({
    id: newDeckId(),
    name: normalizeDeckName(name),
    format,
    now: nowIso(),
  });
  return save(deck, null);
}

/** Grava um deck novo já montado (ex.: importado). */
export function saveNewDeck(deck: Deck): Promise<Deck> {
  return save(deck, null);
}

/**
 * Substitui o conteúdo de um deck salvo pelo de um deck importado (mesmo id,
 * notas e data de criação). Exige a revisão lida: se o deck mudou em outra aba
 * nesse meio-tempo, a gravação falha com conflito em vez de sobrescrever.
 */
export function replaceDeckWithImport(target: Deck, imported: Deck, name: string): Promise<Deck> {
  const replaced = renameDeck(replaceDeckContents(target, imported), name);
  return save(touchDeck(replaced, nowIso()), target.revision);
}

/** Marca/desmarca favorito. Não altera a data de alteração (não é mudança de conteúdo). */
export function toggleFavorite(deck: Deck): Promise<Deck> {
  return save(setFavorite(deck, !deck.favorite), deck.revision);
}

/** Pasta e tags do deck. Organização pessoal: não altera a data de alteração. */
export function organizeDeck(
  deck: Deck,
  folder: string | null,
  tags: readonly string[],
): Promise<Deck> {
  const organized = setTags(setFolder(deck, folder), tags);
  if (organized === deck) return Promise.resolve(deck);
  return save(organized, deck.revision);
}

export function renameExistingDeck(deck: Deck, name: string): Promise<Deck> {
  const renamed = renameDeck(deck, name);
  if (renamed === deck) return Promise.resolve(deck);
  return save(touchDeck(renamed, nowIso()), deck.revision);
}

/** Nome sugerido para uma cópia, respeitando o limite de tamanho. */
export function copyName(name: string): string {
  const suffix = ' (cópia)';
  return name.slice(0, DECK_NAME_MAX_LENGTH - suffix.length) + suffix;
}

export function duplicateExistingDeck(deck: Deck): Promise<Deck> {
  const copy = duplicateDeck(deck, { id: newDeckId(), name: copyName(deck.name), now: nowIso() });
  return save(copy, null);
}

export async function deleteDeck(id: DeckId): Promise<void> {
  await deckRepository.delete(id);
  publishDeckEvent({ type: 'deleted', id });
}

/** Mensagem legível para erros de ações de deck. */
export function describeDeckError(error: unknown): string {
  if (error instanceof DeckRepositoryError || error instanceof Error) return error.message;
  return 'Erro inesperado.';
}
