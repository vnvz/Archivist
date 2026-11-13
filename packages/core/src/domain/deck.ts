import type { CardId, EditionId, FormatId } from './card';
import { ZONE_IDS, type ZoneId } from './zones';

/**
 * Versão do esquema persistido de decks. Incrementar ao mudar a forma de
 * `Deck`/`DeckEntry` e adicionar uma migração na camada de persistência.
 */
export const DECK_SCHEMA_VERSION = 1;

export type DeckId = string;

/**
 * Entrada de deck: referencia a carta pelo identificador oficial estável e
 * guarda quantidade separadamente. A zona é dada pela lista em que a entrada está.
 */
export interface DeckEntry {
  readonly cardId: CardId;
  readonly quantity: number;
  /**
   * Nome da carta no momento em que foi adicionada. Permite exibir e exportar
   * o deck mesmo sem o catálogo carregado (API indisponível). O catálogo
   * continua sendo a fonte da verdade quando disponível.
   */
  readonly nameSnapshot: string;
  /** Edição preferida para exibição/exportação de imagem. `null` = edição padrão. */
  readonly editionId: EditionId | null;
}

export type DeckZones = Readonly<Record<ZoneId, readonly DeckEntry[]>>;

export interface Deck {
  readonly schemaVersion: typeof DECK_SCHEMA_VERSION;
  readonly id: DeckId;
  readonly name: string;
  /** Formato selecionado para validação (ex.: `STANDARD`). */
  readonly format: FormatId;
  readonly zones: DeckZones;
  readonly notes: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function createEmptyZones(): DeckZones {
  return Object.fromEntries(ZONE_IDS.map((id) => [id, []])) as unknown as DeckZones;
}

export interface NewDeckInput {
  readonly id: DeckId;
  readonly name: string;
  readonly format: FormatId;
  /** Data/hora ISO 8601; injetada para manter a função pura e testável. */
  readonly now: string;
}

export function createDeck({ id, name, format, now }: NewDeckInput): Deck {
  return {
    schemaVersion: DECK_SCHEMA_VERSION,
    id,
    name,
    format,
    zones: createEmptyZones(),
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

/** Total de cartas (somando quantidades) de uma zona. */
export function countZone(deck: Deck, zone: ZoneId): number {
  return deck.zones[zone].reduce((sum, entry) => sum + entry.quantity, 0);
}
