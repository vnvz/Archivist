import { describe, expect, it } from 'bun:test';
import { addWant, createWantlist, renameWantlist, touchWantlist } from '@ga-deckbuilder/core';
import { EMPTY_HISTORY } from '../src/lib/edit-history';
import { wantlistHistory } from '../src/features/wantlists/wantlist-history';

const NOW = '2026-11-18T00:00:00.000Z';
// Cartas reais (packages/core/test/fixtures/catalog-cards.json).
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const base = createWantlist({ id: 'w1', name: 'Trocas', now: NOW });

describe('histórico da wantlist', () => {
  it('desfaz e refaz cartas e nome, sem mexer em revisão e datas', () => {
    const withCard = addWant(base, SLIME, 2);
    let history = wantlistHistory.record(EMPTY_HISTORY, base, withCard);
    const renamed = touchWantlist({ ...renameWantlist(withCard, 'Procuro'), revision: 7 }, NOW);
    history = wantlistHistory.record(history, withCard, renamed);

    const undoName = wantlistHistory.undo(history, renamed)!;
    expect(undoName.value.name).toBe('Trocas');
    expect(undoName.value.entries).toHaveLength(1);
    expect(undoName.value.revision).toBe(7);

    const undoCard = wantlistHistory.undo(undoName.history, undoName.value)!;
    expect(undoCard.value.entries).toEqual([]);
    expect(wantlistHistory.undo(undoCard.history, undoCard.value)).toBeNull();

    const redo = wantlistHistory.redo(undoCard.history, undoCard.value)!;
    expect(redo.value.entries[0]?.quantity).toBe(2);
  });

  it('alteração fora do conteúdo editável não entra no histórico', () => {
    const touched = { ...base, revision: 3 };
    expect(wantlistHistory.record(EMPTY_HISTORY, base, touched)).toBe(EMPTY_HISTORY);
  });
});
