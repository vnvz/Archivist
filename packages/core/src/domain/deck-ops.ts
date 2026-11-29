import type { CardId, EditionId, FormatId } from './card';
import {
  DECK_SCHEMA_VERSION,
  canChangeFormat,
  zonesForFormat,
  type Deck,
  type DeckEntry,
  type DeckId,
} from './deck';
import type { ZoneId } from './zones';

/**
 * Operações puras sobre decks. Cada função devolve um novo `Deck` ou o próprio
 * objeto recebido quando nada muda (permite à UI evitar gravações e
 * renderizações desnecessárias).
 *
 * Estas funções garantem apenas a integridade estrutural do deck (quantidades
 * inteiras positivas, uma entrada por carta em cada zona, zonas do formato).
 * Regras do jogo (limites de cópias, tamanhos de zona, banimentos) pertencem
 * à validação (Fase 4) e NÃO são impostas aqui: um deck em construção pode
 * estar temporariamente ilegal.
 *
 * Nenhuma operação altera `updatedAt`; use `touchDeck` na camada de edição.
 */

export type DeckOperationErrorCode =
  | 'invalid-quantity'
  | 'zone-not-in-format'
  | 'invalid-name'
  | 'invalid-notes'
  | 'too-many-cards'
  | 'format-change-not-allowed';

/** Detalhe do erro para a interface escolher a mensagem traduzida. */
export type DeckOperationErrorReason = 'empty' | 'too-long' | 'too-many' | 'import';

/**
 * Erro de operação em deck. `message` é um texto técnico em inglês; a interface
 * mostra a mensagem do seu idioma a partir de `code` e `reason`.
 */
export class DeckOperationError extends Error {
  override readonly name = 'DeckOperationError';
  constructor(
    readonly code: DeckOperationErrorCode,
    message: string,
    readonly reason: DeckOperationErrorReason | null = null,
  ) {
    super(message);
  }
}

/** Referência mínima a uma carta do catálogo para adicioná-la a um deck. */
export interface CardRef {
  readonly cardId: CardId;
  readonly name: string;
  readonly editionId?: EditionId | null;
}

/** Tamanho máximo do nome de um deck (limite técnico de interface, não regra do jogo). */
export const DECK_NAME_MAX_LENGTH = 100;
/**
 * Cópias de uma carta numa zona: teto de sanidade (spec 10, `RECORD_LIMITS`), não o limite
 * de cópias do formato (esse é da validação e depende do formato).
 */
export const DECK_QUANTITY_MAX = 99;
/** Cartas diferentes numa zona (teto de sanidade; o Maybeboard é o que mais cresce). */
export const DECK_ZONE_ENTRIES_MAX = 500;
/** Tamanho máximo das notas do deck. */
export const DECK_NOTES_MAX_LENGTH = 10_000;

function assertQuantity(quantity: number, allowZero: boolean): void {
  const min = allowZero ? 0 : 1;
  if (!Number.isSafeInteger(quantity) || quantity < min) {
    throw new DeckOperationError(
      'invalid-quantity',
      `Invalid quantity: ${quantity} (expected an integer ≥ ${min}).`,
    );
  }
  if (quantity > DECK_QUANTITY_MAX) {
    throw new DeckOperationError(
      'invalid-quantity',
      `At most ${DECK_QUANTITY_MAX} copies of a card in a zone.`,
      'too-many',
    );
  }
}

function assertZone(deck: Deck, zone: ZoneId): void {
  if (!zonesForFormat(deck.format).includes(zone)) {
    throw new DeckOperationError(
      'zone-not-in-format',
      `Zone "${zone}" does not exist in format ${deck.format}.`,
    );
  }
}

function withZone(deck: Deck, zone: ZoneId, entries: readonly DeckEntry[]): Deck {
  return { ...deck, zones: { ...deck.zones, [zone]: entries } };
}

function findIndex(deck: Deck, zone: ZoneId, cardId: CardId): number {
  return deck.zones[zone].findIndex((entry) => entry.cardId === cardId);
}

/** Normaliza o nome de um deck. Lança `invalid-name` se vazio ou longo demais. */
export function normalizeDeckName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed === '') {
    throw new DeckOperationError('invalid-name', 'The deck name is required.', 'empty');
  }
  if (trimmed.length > DECK_NAME_MAX_LENGTH) {
    throw new DeckOperationError(
      'invalid-name',
      `The deck name can have at most ${DECK_NAME_MAX_LENGTH} characters.`,
      'too-long',
    );
  }
  return trimmed;
}

/** Adiciona cópias de uma carta a uma zona (soma se a carta já estiver lá). */
export function addCard(deck: Deck, zone: ZoneId, card: CardRef, quantity = 1): Deck {
  assertQuantity(quantity, false);
  assertZone(deck, zone);
  const entries = deck.zones[zone];
  const index = findIndex(deck, zone, card.cardId);
  if (index === -1) {
    if (entries.length >= DECK_ZONE_ENTRIES_MAX) {
      throw new DeckOperationError(
        'too-many-cards',
        `At most ${DECK_ZONE_ENTRIES_MAX} different cards in a zone.`,
        'too-many',
      );
    }
    const entry: DeckEntry = {
      cardId: card.cardId,
      quantity,
      nameSnapshot: card.name,
      editionId: card.editionId ?? null,
    };
    return withZone(deck, zone, [...entries, entry]);
  }
  const total = (entries[index]?.quantity ?? 0) + quantity;
  assertQuantity(total, false);
  return withZone(
    deck,
    zone,
    entries.map((entry, i) => (i === index ? { ...entry, quantity: total } : entry)),
  );
}

/** Define a quantidade de uma carta na zona. `0` remove a entrada. */
export function setQuantity(deck: Deck, zone: ZoneId, cardId: CardId, quantity: number): Deck {
  assertQuantity(quantity, true);
  const index = findIndex(deck, zone, cardId);
  if (index === -1) return deck;
  const entries = deck.zones[zone];
  if (quantity === 0)
    return withZone(
      deck,
      zone,
      entries.filter((_, i) => i !== index),
    );
  if (entries[index]?.quantity === quantity) return deck;
  return withZone(
    deck,
    zone,
    entries.map((entry, i) => (i === index ? { ...entry, quantity } : entry)),
  );
}

/** Soma `delta` (pode ser negativo) à quantidade; chegando a 0 ou menos, remove. */
export function changeQuantity(deck: Deck, zone: ZoneId, cardId: CardId, delta: number): Deck {
  const entry = deck.zones[zone].find((e) => e.cardId === cardId);
  if (!entry) return deck;
  return setQuantity(deck, zone, cardId, Math.max(0, entry.quantity + delta));
}

/** Remove a carta (todas as cópias) da zona. */
export function removeCard(deck: Deck, zone: ZoneId, cardId: CardId): Deck {
  return setQuantity(deck, zone, cardId, 0);
}

/**
 * Move cópias de uma carta entre zonas. Sem `quantity`, move todas; com valor
 * maior que o disponível, move o que houver. No destino, as quantidades são
 * somadas; a edição preferida do destino prevalece, se houver.
 */
export function moveCard(
  deck: Deck,
  from: ZoneId,
  to: ZoneId,
  cardId: CardId,
  quantity?: number,
): Deck {
  if (quantity !== undefined) assertQuantity(quantity, false);
  if (from === to) return deck;
  assertZone(deck, to);
  const source = deck.zones[from].find((e) => e.cardId === cardId);
  if (!source) return deck;
  const moved = Math.min(quantity ?? source.quantity, source.quantity);

  const afterRemove = setQuantity(deck, from, cardId, source.quantity - moved);
  const target = afterRemove.zones[to].find((e) => e.cardId === cardId);
  const added = addCard(
    afterRemove,
    to,
    {
      cardId,
      name: target?.nameSnapshot ?? source.nameSnapshot,
      editionId: target?.editionId ?? source.editionId,
    },
    moved,
  );
  if (target && target.editionId === null && source.editionId !== null) {
    return setEdition(added, to, cardId, source.editionId);
  }
  return added;
}

/** Define a edição preferida de uma carta na zona (`null` = edição padrão). */
export function setEdition(
  deck: Deck,
  zone: ZoneId,
  cardId: CardId,
  editionId: EditionId | null,
): Deck {
  const index = findIndex(deck, zone, cardId);
  if (index === -1 || deck.zones[zone][index]?.editionId === editionId) return deck;
  return withZone(
    deck,
    zone,
    deck.zones[zone].map((entry, i) => (i === index ? { ...entry, editionId } : entry)),
  );
}

export function renameDeck(deck: Deck, name: string): Deck {
  const normalized = normalizeDeckName(name);
  return normalized === deck.name ? deck : { ...deck, name: normalized };
}

/** Troca o formato. Entrar ou sair do Pantheon não é permitido (ver `canChangeFormat`). */
export function setFormat(deck: Deck, format: FormatId): Deck {
  if (format === deck.format) return deck;
  if (!canChangeFormat(deck.format, format)) {
    throw new DeckOperationError(
      'format-change-not-allowed',
      'The Pantheon format is set when the deck is created and cannot be changed.',
    );
  }
  return { ...deck, format };
}

/** Troca as notas. Lança `invalid-notes` acima de `DECK_NOTES_MAX_LENGTH` caracteres. */
export function setNotes(deck: Deck, notes: string): Deck {
  if (notes.length > DECK_NOTES_MAX_LENGTH) {
    throw new DeckOperationError(
      'invalid-notes',
      `Notes can have at most ${DECK_NOTES_MAX_LENGTH} characters.`,
      'too-long',
    );
  }
  return notes === deck.notes ? deck : { ...deck, notes };
}

/**
 * Substitui o conteúdo do deck (todas as zonas e o formato) pelo de `source`
 * — usado ao importar uma decklist para um deck existente. Mantém id, nome,
 * notas, datas e revisão do deck original. Entrar ou sair do Pantheon não é
 * permitido, como na troca de formato.
 */
export function replaceDeckContents(deck: Deck, source: Deck): Deck {
  if (!canChangeFormat(deck.format, source.format)) {
    throw new DeckOperationError(
      'format-change-not-allowed',
      'The Pantheon format is set when the deck is created: import as a new deck.',
      'import',
    );
  }
  return { ...deck, format: source.format, zones: source.zones };
}

/** Marca ou desmarca o deck como favorito. */
export function setFavorite(deck: Deck, favorite: boolean): Deck {
  return deck.favorite === favorite ? deck : { ...deck, favorite };
}

/** Marca a data de alteração. */
export function touchDeck(deck: Deck, now: string): Deck {
  return deck.updatedAt === now ? deck : { ...deck, updatedAt: now };
}

export interface DuplicateDeckInput {
  readonly id: DeckId;
  readonly name: string;
  readonly now: string;
}

/**
 * Cópia independente com novo id, nome e datas; revisão volta a 0. A cópia
 * mantém pasta e tags, mas não é favorita nem leva as versões salvas.
 */
export function duplicateDeck(deck: Deck, { id, name, now }: DuplicateDeckInput): Deck {
  return {
    ...deck,
    schemaVersion: DECK_SCHEMA_VERSION,
    id,
    name: normalizeDeckName(name),
    favorite: false,
    versions: [],
    createdAt: now,
    updatedAt: now,
    revision: 0,
  };
}

/**
 * Atualiza `nameSnapshot` com o nome atual do catálogo (ex.: carta renomeada
 * por errata). Cartas ausentes do catálogo mantêm o nome salvo.
 */
export function refreshNameSnapshots(
  deck: Deck,
  nameOf: (cardId: CardId) => string | undefined,
): Deck {
  let changed = false;
  const zones = Object.fromEntries(
    Object.entries(deck.zones).map(([zone, entries]) => [
      zone,
      entries.map((entry) => {
        const name = nameOf(entry.cardId);
        if (name === undefined || name === entry.nameSnapshot) return entry;
        changed = true;
        return { ...entry, nameSnapshot: name };
      }),
    ]),
  ) as unknown as Deck['zones'];
  return changed ? { ...deck, zones } : deck;
}
