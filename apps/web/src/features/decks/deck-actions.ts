import {
  DECK_NAME_MAX_LENGTH,
  assertNameAllowed,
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
import { messages } from '../../i18n/store';
import { publishDeckEvent } from '../../persistence/deck-events';
import { deckRepository, newDeckId, nowIso } from '../../services';
import { track } from '../../usage/usage';

/**
 * Ações de gerenciamento de decks usadas pela lista. Cada ação grava no
 * repositório e avisa as outras abas. Erros são propagados para a UI.
 */

async function save(deck: Deck, expectedRevision: number | null): Promise<Deck> {
  const saved = await deckRepository.save(deck, expectedRevision);
  publishDeckEvent({ type: 'saved', id: saved.id, revision: saved.revision });
  return saved;
}

/*
 * Filtro de nomes (core/moderation): roda só quando a pessoa escolhe ou muda um nome.
 * Nomes já salvos nunca são checados ao carregar, sincronizar ou duplicar.
 */

export function createNewDeck(name: string, format: FormatId): Promise<Deck> {
  assertNameAllowed(name, 'deck');
  const deck = createDeck({
    id: newDeckId(),
    name: normalizeDeckName(name),
    format,
    now: nowIso(),
  });
  return save(deck, null).then((saved) => {
    track('feature', 'deck-create');
    return saved;
  });
}

/** Grava um deck novo já montado (ex.: importado). */
export function saveNewDeck(deck: Deck): Promise<Deck> {
  assertNameAllowed(deck.name, 'deck');
  return save(deck, null);
}

/**
 * Substitui o conteúdo de um deck salvo pelo de um deck importado (mesmo id,
 * notas e data de criação). Exige a revisão lida: se o deck mudou em outra aba
 * nesse meio-tempo, a gravação falha com conflito em vez de sobrescrever.
 */
export function replaceDeckWithImport(target: Deck, imported: Deck, name: string): Promise<Deck> {
  // Manter o nome atual do deck substituído não passa pelo filtro (nome já salvo).
  if (normalizeDeckName(name) !== target.name) assertNameAllowed(name, 'deck');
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
  // Só o que mudou: uma pasta ou tag antiga continua valendo.
  if (organized.folder !== deck.folder && organized.folder)
    assertNameAllowed(organized.folder, 'folder');
  for (const tag of organized.tags) if (!deck.tags.includes(tag)) assertNameAllowed(tag, 'tag');
  if (organized === deck) return Promise.resolve(deck);
  return save(organized, deck.revision);
}

export function renameExistingDeck(deck: Deck, name: string): Promise<Deck> {
  const renamed = renameDeck(deck, name);
  if (renamed === deck) return Promise.resolve(deck);
  assertNameAllowed(renamed.name, 'deck');
  return save(touchDeck(renamed, nowIso()), deck.revision);
}

/** Nome sugerido para uma cópia, respeitando o limite de tamanho. */
export function copyName(name: string): string {
  const suffix = messages().deckList.copySuffix;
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

/** Mensagem legível (no idioma atual) para erros de ações de deck. */
export { describeDeckError } from '../../i18n/deck-errors';
