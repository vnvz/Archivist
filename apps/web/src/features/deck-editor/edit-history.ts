import type { Deck } from '@ga-deckbuilder/core';

/**
 * Desfazer/refazer do editor. Guarda só o conteúdo editável do deck (nome,
 * formato, cartas e notas): versões salvas, favorito, pasta e tags não entram,
 * para que desfazer uma troca de carta não apague uma versão salva depois dela.
 * O histórico vive só na memória da aba e recomeça ao abrir o deck.
 */
export type DeckContent = Pick<Deck, 'name' | 'format' | 'zones' | 'notes'>;

export interface EditHistory {
  /** Estados anteriores, do mais antigo para o mais recente. */
  readonly past: readonly DeckContent[];
  /** Estados desfeitos, do mais recente para o mais antigo (o próximo a refazer é o último). */
  readonly future: readonly DeckContent[];
}

export const EMPTY_HISTORY: EditHistory = { past: [], future: [] };

/** Passos guardados; os mais antigos são descartados. */
export const HISTORY_LIMIT = 100;

export function contentOf(deck: Deck): DeckContent {
  return { name: deck.name, format: deck.format, zones: deck.zones, notes: deck.notes };
}

/** As operações do domínio devolvem objetos novos só no que muda: basta comparar referências. */
export function contentChanged(before: Deck, after: Deck): boolean {
  return (
    before.name !== after.name ||
    before.format !== after.format ||
    before.zones !== after.zones ||
    before.notes !== after.notes
  );
}

/** Registra uma edição. Sem mudança de conteúdo, o histórico fica igual. */
export function recordEdit(
  history: EditHistory,
  before: Deck,
  after: Deck,
  limit = HISTORY_LIMIT,
): EditHistory {
  if (!contentChanged(before, after)) return history;
  const past = [...history.past, contentOf(before)];
  return { past: past.length > limit ? past.slice(past.length - limit) : past, future: [] };
}

export interface HistoryStep {
  readonly history: EditHistory;
  readonly deck: Deck;
}

/** Volta um passo; `null` quando não há o que desfazer. */
export function undoEdit(history: EditHistory, current: Deck): HistoryStep | null {
  const previous = history.past.at(-1);
  if (!previous) return null;
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, contentOf(current)],
    },
    deck: { ...current, ...previous },
  };
}

/** Refaz o último passo desfeito; `null` quando não há o que refazer. */
export function redoEdit(history: EditHistory, current: Deck): HistoryStep | null {
  const next = history.future.at(-1);
  if (!next) return null;
  return {
    history: {
      past: [...history.past, contentOf(current)],
      future: history.future.slice(0, -1),
    },
    deck: { ...current, ...next },
  };
}
