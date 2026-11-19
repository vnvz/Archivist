import type { Deck } from '@ga-deckbuilder/core';
import {
  EMPTY_HISTORY as EMPTY,
  HISTORY_LIMIT,
  createHistoryOps,
  type EditHistory as GenericHistory,
} from '../../lib/edit-history';

/**
 * Desfazer/refazer do editor de deck (motor genérico em `lib/edit-history.ts`).
 * Guarda só o conteúdo editável do deck (nome, formato, cartas e notas):
 * versões salvas, favorito, pasta e tags não entram, para que desfazer uma
 * troca de carta não apague uma versão salva depois dela.
 */
export type DeckContent = Pick<Deck, 'name' | 'format' | 'zones' | 'notes'>;
export type EditHistory = GenericHistory<DeckContent>;
export { HISTORY_LIMIT };
export const EMPTY_HISTORY: EditHistory = EMPTY;

const ops = createHistoryOps<Deck, 'name' | 'format' | 'zones' | 'notes'>([
  'name',
  'format',
  'zones',
  'notes',
]);

export const contentOf = ops.contentOf;
export const contentChanged = ops.contentChanged;
export const recordEdit = ops.record;

export interface HistoryStep {
  readonly history: EditHistory;
  readonly deck: Deck;
}

export function undoEdit(history: EditHistory, current: Deck): HistoryStep | null {
  const step = ops.undo(history, current);
  return step && { history: step.history, deck: step.value };
}

export function redoEdit(history: EditHistory, current: Deck): HistoryStep | null {
  const step = ops.redo(history, current);
  return step && { history: step.history, deck: step.value };
}
