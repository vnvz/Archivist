import { describe, expect, it } from 'bun:test';
import { canChangeFormat, countZone, createDeck, zonesForFormat, type Deck } from './deck';
import {
  DECK_NAME_MAX_LENGTH,
  DeckOperationError,
  addCard,
  changeQuantity,
  duplicateDeck,
  moveCard,
  normalizeDeckName,
  refreshNameSnapshots,
  removeCard,
  renameDeck,
  replaceDeckContents,
  setFavorite,
  setEdition,
  setFormat,
  setNotes,
  setQuantity,
  touchDeck,
} from './deck-ops';

// IDs e nomes reais (packages/core/test/fixtures/catalog-cards.json).
const SPIRIT = { cardId: 'LMyKyVC2O9', name: 'Spirit of Fire' };
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const LOST = { cardId: 'egbscxwjbq', name: 'Lost in Thought' };
const NOW = '2026-11-13T00:00:00.000Z';

const standard = () => createDeck({ id: 'd1', name: 'Teste', format: 'STANDARD', now: NOW });

const errorCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof DeckOperationError ? error.code : 'other';
  }
  return null;
};

describe('addCard', () => {
  it('cria uma entrada com nameSnapshot e edição', () => {
    const deck = addCard(standard(), 'main', { ...SLIME, editionId: '8do76hac6o' }, 4);
    expect(deck.zones.main).toEqual([
      {
        cardId: SLIME.cardId,
        quantity: 4,
        nameSnapshot: 'Slime Eruption',
        editionId: '8do76hac6o',
      },
    ]);
  });

  it('soma na entrada existente em vez de duplicar', () => {
    let deck = addCard(standard(), 'main', SLIME, 2);
    deck = addCard(deck, 'main', SLIME, 1);
    expect(deck.zones.main).toHaveLength(1);
    expect(deck.zones.main[0]?.quantity).toBe(3);
  });

  it('a mesma carta pode estar em zonas diferentes', () => {
    let deck = addCard(standard(), 'main', SLIME, 4);
    deck = addCard(deck, 'maybeboard', SLIME, 1);
    expect(countZone(deck, 'main')).toBe(4);
    expect(countZone(deck, 'maybeboard')).toBe(1);
  });

  it('não impõe limites de cópias do jogo (validação é da Fase 4)', () => {
    expect(countZone(addCard(standard(), 'main', SLIME, 9), 'main')).toBe(9);
  });

  it('rejeita quantidades inválidas', () => {
    for (const q of [0, -1, 1.5, Number.NaN]) {
      expect(errorCode(() => addCard(standard(), 'main', SLIME, q))).toBe('invalid-quantity');
    }
  });

  it('rejeita a zona Pantheon fora do formato Pantheon', () => {
    expect(errorCode(() => addCard(standard(), 'pantheon', SLIME))).toBe('zone-not-in-format');
    const pantheon = createDeck({ id: 'p', name: 'P', format: 'PANTHEON', now: NOW });
    expect(countZone(addCard(pantheon, 'pantheon', SLIME), 'pantheon')).toBe(1);
  });

  it('não altera o deck original (imutável)', () => {
    const before = standard();
    const snapshot = structuredClone(before);
    addCard(before, 'main', SLIME, 4);
    expect(before).toEqual(snapshot);
  });
});

describe('setQuantity / changeQuantity / removeCard', () => {
  const base = () => addCard(addCard(standard(), 'main', SLIME, 4), 'main', LOST, 2);

  it('define a quantidade', () => {
    expect(setQuantity(base(), 'main', SLIME.cardId, 3).zones.main[0]?.quantity).toBe(3);
  });

  it('0 remove a entrada, mantendo a ordem das demais', () => {
    const deck = setQuantity(base(), 'main', SLIME.cardId, 0);
    expect(deck.zones.main.map((e) => e.cardId)).toEqual([LOST.cardId]);
  });

  it('devolve o mesmo objeto quando nada muda', () => {
    const deck = base();
    expect(setQuantity(deck, 'main', SLIME.cardId, 4)).toBe(deck);
    expect(setQuantity(deck, 'main', 'inexistente', 2)).toBe(deck);
    expect(removeCard(deck, 'sideboard', SLIME.cardId)).toBe(deck);
    expect(changeQuantity(deck, 'sideboard', SLIME.cardId, 1)).toBe(deck);
  });

  it('changeQuantity incrementa, decrementa e remove ao chegar a 0', () => {
    let deck = changeQuantity(base(), 'main', LOST.cardId, 1);
    expect(deck.zones.main[1]?.quantity).toBe(3);
    deck = changeQuantity(deck, 'main', LOST.cardId, -5);
    expect(deck.zones.main.map((e) => e.cardId)).toEqual([SLIME.cardId]);
  });

  it('rejeita quantidade negativa ou fracionária', () => {
    expect(errorCode(() => setQuantity(base(), 'main', SLIME.cardId, -1))).toBe('invalid-quantity');
    expect(errorCode(() => setQuantity(base(), 'main', SLIME.cardId, 2.5))).toBe(
      'invalid-quantity',
    );
  });
});

describe('moveCard', () => {
  const base = () => addCard(standard(), 'main', SLIME, 4);

  it('move todas as cópias por padrão', () => {
    const deck = moveCard(base(), 'main', 'sideboard', SLIME.cardId);
    expect(deck.zones.main).toEqual([]);
    expect(countZone(deck, 'sideboard')).toBe(4);
    expect(deck.zones.sideboard[0]?.nameSnapshot).toBe('Slime Eruption');
  });

  it('move parte das cópias e soma no destino', () => {
    let deck = addCard(base(), 'sideboard', SLIME, 1);
    deck = moveCard(deck, 'main', 'sideboard', SLIME.cardId, 2);
    expect(countZone(deck, 'main')).toBe(2);
    expect(deck.zones.sideboard).toHaveLength(1);
    expect(countZone(deck, 'sideboard')).toBe(3);
  });

  it('quantidade maior que a disponível move o que houver', () => {
    const deck = moveCard(base(), 'main', 'maybeboard', SLIME.cardId, 10);
    expect(countZone(deck, 'main')).toBe(0);
    expect(countZone(deck, 'maybeboard')).toBe(4);
  });

  it('preserva o total de cartas em qualquer movimento entre zonas', () => {
    const zones = zonesForFormat('PANTHEON');
    let deck = addCard(
      createDeck({ id: 'p', name: 'P', format: 'PANTHEON', now: NOW }),
      'main',
      SLIME,
      4,
    );
    for (const from of zones) {
      for (const to of zones) {
        if (countZone(deck, from) === 0) continue;
        deck = moveCard(deck, from, to, SLIME.cardId, 1);
        const total = zones.reduce((sum, zone) => sum + countZone(deck, zone), 0);
        expect(total).toBe(4);
      }
    }
  });

  it('mantém a edição do destino; herda a da origem se o destino não tiver', () => {
    let deck = addCard(standard(), 'main', { ...SPIRIT, editionId: 'eslfpwkkbb' }, 1);
    deck = addCard(deck, 'sideboard', SPIRIT, 1);
    deck = moveCard(deck, 'main', 'sideboard', SPIRIT.cardId);
    expect(deck.zones.sideboard[0]?.editionId).toBe('eslfpwkkbb');

    let other = addCard(standard(), 'main', { ...SPIRIT, editionId: 'eslfpwkkbb' }, 1);
    other = addCard(other, 'sideboard', { ...SPIRIT, editionId: 'gx83sfhvfi' }, 1);
    other = moveCard(other, 'main', 'sideboard', SPIRIT.cardId);
    expect(other.zones.sideboard[0]?.editionId).toBe('gx83sfhvfi');
  });

  it('sem efeito para a mesma zona ou carta ausente', () => {
    const deck = base();
    expect(moveCard(deck, 'main', 'main', SLIME.cardId)).toBe(deck);
    expect(moveCard(deck, 'sideboard', 'main', SLIME.cardId)).toBe(deck);
  });

  it('não move para a zona Pantheon fora do formato Pantheon', () => {
    expect(errorCode(() => moveCard(base(), 'main', 'pantheon', SLIME.cardId))).toBe(
      'zone-not-in-format',
    );
  });
});

describe('metadados', () => {
  it('renameDeck normaliza espaços e rejeita nomes vazios ou longos', () => {
    expect(renameDeck(standard(), '  Silvie   Slime ').name).toBe('Silvie Slime');
    expect(errorCode(() => renameDeck(standard(), '   '))).toBe('invalid-name');
    expect(errorCode(() => normalizeDeckName('x'.repeat(DECK_NAME_MAX_LENGTH + 1)))).toBe(
      'invalid-name',
    );
    const deck = standard();
    expect(renameDeck(deck, 'Teste')).toBe(deck);
  });

  it('setFormat troca entre formatos comuns, mas não entra nem sai do Pantheon', () => {
    expect(setFormat(standard(), 'DRAFT').format).toBe('DRAFT');
    expect(errorCode(() => setFormat(standard(), 'PANTHEON'))).toBe('format-change-not-allowed');
    const pantheon = createDeck({ id: 'p', name: 'P', format: 'PANTHEON', now: NOW });
    expect(errorCode(() => setFormat(pantheon, 'STANDARD'))).toBe('format-change-not-allowed');
    expect(canChangeFormat('PANTHEON', 'PANTHEON')).toBe(true);
  });

  it('zonesForFormat: Pantheon só no formato Pantheon; Song Deck só fora dele', () => {
    expect(zonesForFormat('STANDARD')).toEqual([
      'main',
      'material',
      'sideboard',
      'song',
      'tokens',
      'maybeboard',
    ]);
    expect(zonesForFormat('PANTHEON')).toContain('pantheon');
    expect(zonesForFormat('PANTHEON')).not.toContain('song');
  });

  it('setNotes e touchDeck', () => {
    const deck = standard();
    expect(setNotes(deck, '')).toBe(deck);
    expect(setNotes(deck, 'obs').notes).toBe('obs');
    expect(touchDeck(deck, '2026-11-14T00:00:00.000Z').updatedAt).toBe('2026-11-14T00:00:00.000Z');
    expect(touchDeck(deck, NOW)).toBe(deck);
  });

  it('duplicateDeck copia as zonas com novo id, nome, datas e revisão 0', () => {
    const original: Deck = { ...addCard(standard(), 'main', SLIME, 4), revision: 7 };
    const later = '2026-11-15T00:00:00.000Z';
    const copy = duplicateDeck(original, { id: 'd2', name: 'Teste (cópia)', now: later });
    expect(copy).toMatchObject({ id: 'd2', name: 'Teste (cópia)', revision: 0, createdAt: later });
    expect(copy.zones).toEqual(original.zones);
    expect(copy.format).toBe('STANDARD');
  });

  it('setEdition define e limpa a edição preferida', () => {
    const deck = addCard(standard(), 'main', SPIRIT, 1);
    const withEdition = setEdition(deck, 'main', SPIRIT.cardId, 'gx83sfhvfi');
    expect(withEdition.zones.main[0]?.editionId).toBe('gx83sfhvfi');
    expect(setEdition(withEdition, 'main', SPIRIT.cardId, 'gx83sfhvfi')).toBe(withEdition);
    expect(setEdition(withEdition, 'main', SPIRIT.cardId, null).zones.main[0]?.editionId).toBe(
      null,
    );
  });

  it('refreshNameSnapshots atualiza nomes conhecidos e preserva os ausentes', () => {
    let deck = addCard(standard(), 'main', { cardId: SLIME.cardId, name: 'Nome antigo' }, 4);
    deck = addCard(deck, 'main', { cardId: 'removida01', name: 'Carta removida' }, 1);
    const names = new Map([[SLIME.cardId, 'Slime Eruption']]);
    const refreshed = refreshNameSnapshots(deck, (id) => names.get(id));
    expect(refreshed.zones.main.map((e) => e.nameSnapshot)).toEqual([
      'Slime Eruption',
      'Carta removida',
    ]);
    expect(refreshNameSnapshots(refreshed, (id) => names.get(id))).toBe(refreshed);
  });
});

describe('replaceDeckContents', () => {
  it('troca zonas e formato e mantém identidade, nome, notas e datas', () => {
    const target = setNotes(addCard(standard(), 'main', LOST, 2), 'minhas notas');
    const source = addCard(
      addCard(
        createDeck({ id: 'x', name: 'Importado', format: 'DRAFT', now: 'outra' }),
        'main',
        SLIME,
        4,
      ),
      'material',
      SPIRIT,
    );
    const replaced = replaceDeckContents({ ...target, revision: 7 }, source);
    expect(replaced.id).toBe('d1');
    expect(replaced.name).toBe('Teste');
    expect(replaced.notes).toBe('minhas notas');
    expect(replaced.createdAt).toBe(NOW);
    expect(replaced.revision).toBe(7);
    expect(replaced.format).toBe('DRAFT');
    expect(replaced.zones).toBe(source.zones);
    expect(countZone(replaced, 'main')).toBe(4);
    expect(replaced.zones.main.some((e) => e.cardId === LOST.cardId)).toBe(false);
  });

  it('não entra nem sai do Pantheon', () => {
    const pantheon = createDeck({ id: 'p', name: 'P', format: 'PANTHEON', now: NOW });
    expect(errorCode(() => replaceDeckContents(standard(), pantheon))).toBe(
      'format-change-not-allowed',
    );
    expect(errorCode(() => replaceDeckContents(pantheon, standard()))).toBe(
      'format-change-not-allowed',
    );
  });
});

describe('favoritos', () => {
  it('marca e desmarca; sem mudança devolve o mesmo objeto', () => {
    const deck = standard();
    expect(deck.favorite).toBe(false);
    const fav = setFavorite(deck, true);
    expect(fav.favorite).toBe(true);
    expect(setFavorite(fav, true)).toBe(fav);
    expect(setFavorite(fav, false).favorite).toBe(false);
    expect(fav.updatedAt).toBe(deck.updatedAt);
  });

  it('cópia de um favorito não é favorita', () => {
    const copy = duplicateDeck(setFavorite(standard(), true), { id: 'd2', name: 'C', now: NOW });
    expect(copy.favorite).toBe(false);
  });
});
