import { describe, expect, it } from 'bun:test';
import {
  addCard,
  createDeck,
  renameDeck,
  saveVersion,
  setNotes,
  setFavorite,
} from '@ga-deckbuilder/core';
import {
  EMPTY_HISTORY,
  recordEdit,
  redoEdit,
  undoEdit,
} from '../src/features/deck-editor/edit-history';

// Cartas reais do catálogo oficial (ids da API), as mesmas de deck-saver.test.ts.
const NOW = '2026-11-14T00:00:00.000Z';
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const LOST = { cardId: 'egbscxwjbq', name: 'Lost in Thought' };
const base = createDeck({ id: 'd1', name: 'D', format: 'STANDARD', now: NOW });

describe('histórico de edição', () => {
  it('desfaz e refaz uma edição', () => {
    const after = addCard(base, 'main', SLIME);
    const history = recordEdit(EMPTY_HISTORY, base, after);
    const undone = undoEdit(history, after);
    expect(undone?.deck.zones.main).toEqual([]);
    const redone = redoEdit(undone!.history, undone!.deck);
    expect(redone?.deck.zones.main).toEqual(after.zones.main);
    expect(redone?.history.future).toEqual([]);
    expect(redone?.history.past).toHaveLength(1);
  });

  it('sem nada a desfazer ou refazer, devolve null', () => {
    expect(undoEdit(EMPTY_HISTORY, base)).toBeNull();
    expect(redoEdit(EMPTY_HISTORY, base)).toBeNull();
  });

  it('não registra operações que não mudam o conteúdo', () => {
    expect(recordEdit(EMPTY_HISTORY, base, setNotes(base, ''))).toBe(EMPTY_HISTORY);
    // Favorito e versões salvas não são "conteúdo": não entram no desfazer.
    expect(recordEdit(EMPTY_HISTORY, base, setFavorite(base, true))).toBe(EMPTY_HISTORY);
  });

  it('uma edição nova descarta o que havia para refazer', () => {
    const a = addCard(base, 'main', SLIME);
    const undone = undoEdit(recordEdit(EMPTY_HISTORY, base, a), a)!;
    const b = addCard(undone.deck, 'main', LOST);
    const history = recordEdit(undone.history, undone.deck, b);
    expect(history.future).toEqual([]);
    expect(redoEdit(history, b)).toBeNull();
  });

  it('desfazer preserva versões salvas e favorito criados depois da edição', () => {
    const edited = addCard(base, 'main', SLIME);
    const history = recordEdit(EMPTY_HISTORY, base, edited);
    const organized = setFavorite(saveVersion(edited, { id: 'v1', label: 'v1', now: NOW }), true);
    const undone = undoEdit(history, organized)!;
    expect(undone.deck.zones.main).toEqual([]);
    expect(undone.deck.versions).toHaveLength(1);
    expect(undone.deck.favorite).toBe(true);
  });

  it('desfaz nome, formato e notas junto com as cartas', () => {
    const renamed = renameDeck(setNotes(base, 'nota'), 'Novo');
    const undone = undoEdit(recordEdit(EMPTY_HISTORY, base, renamed), renamed)!;
    expect(undone.deck.name).toBe('D');
    expect(undone.deck.notes).toBe('');
  });

  it('limita o número de passos guardados', () => {
    let deck = base;
    let history = EMPTY_HISTORY;
    for (let i = 0; i < 5; i++) {
      const next = setNotes(deck, `n${i}`);
      history = recordEdit(history, deck, next, 3);
      deck = next;
    }
    expect(history.past.map((c) => c.notes)).toEqual(['n1', 'n2', 'n3']);
  });
});
