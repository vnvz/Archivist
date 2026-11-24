import { describe, expect, it } from 'bun:test';
import { createDeck } from '../domain/deck';
import { addCard } from '../domain/deck-ops';
import {
  drawCards,
  moveTableCard,
  nextTurn,
  setupTable,
  shuffleTableDeck,
  toggleRested,
  type TableSetup,
} from './play-table';

let deck = createDeck({ id: 'd', name: 'd', format: 'STANDARD', now: '2026-11-24T00:00:00Z' });
deck = addCard(deck, 'material', { cardId: 'spirit0000', name: 'Spirit of Fire' });
deck = addCard(deck, 'material', { cardId: 'champ10000', name: 'Silvie' });
deck = addCard(deck, 'material', { cardId: 'regalia000', name: 'Regalia' }, 1);
for (let i = 0; i < 10; i++)
  deck = addCard(deck, 'main', { cardId: `main${i}`.padEnd(10, '0'), name: `M${i}` });
deck = addCard(deck, 'sideboard', { cardId: 'side000000', name: 'S' }, 3);

const order = deck.zones.main.map((e) => e.cardId);
const base: TableSetup = {
  order,
  championId: 'spirit0000',
  openingCount: 7,
  openingTo: 'hand',
  options: { goesFirst: true, format: 'STANDARD' },
};
const ids = (cards: readonly { cardId: string }[]) => cards.map((c) => c.cardId);

describe('setupTable', () => {
  it('Spirit em campo, Material à parte, mão inicial do topo; Sideboard fora', () => {
    const table = setupTable(deck, base);
    expect(ids(table.zones.field)).toEqual(['spirit0000']);
    expect(ids(table.zones.material)).toEqual(['champ10000', 'regalia000']);
    expect(ids(table.zones.hand)).toEqual(order.slice(0, 7));
    expect(ids(table.zones.deck)).toEqual(order.slice(7));
    expect(table.turn).toBe(1);
    const all = Object.values(table.zones).flat();
    expect(all.some((c) => c.cardId === 'side000000')).toBe(false);
    expect(new Set(all.map((c) => c.uid)).size).toBe(all.length);
  });

  it('indo segundo (ou no Pantheon) já compra no turno 1', () => {
    expect(
      setupTable(deck, { ...base, options: { goesFirst: false, format: 'STANDARD' } }).zones.hand,
    ).toHaveLength(8);
    expect(
      setupTable(deck, { ...base, options: { goesFirst: true, format: 'PANTHEON' } }).zones.hand,
    ).toHaveLength(8);
  });

  it('mão inicial para a memória', () => {
    const table = setupTable(deck, { ...base, openingTo: 'memory' });
    expect(table.zones.memory).toHaveLength(7);
    expect(table.zones.hand).toHaveLength(0);
  });

  it('sem Spirit: field vazio, todo o Material à parte', () => {
    const table = setupTable(deck, { ...base, championId: null });
    expect(table.zones.field).toEqual([]);
    expect(table.zones.material).toHaveLength(3);
  });
});

describe('compras e turnos', () => {
  it('próximo turno compra 1; deck vazio marca deckedOut sem quebrar', () => {
    let table = setupTable(deck, base);
    table = nextTurn(table);
    expect(table.turn).toBe(2);
    expect(table.zones.hand).toHaveLength(8);
    table = drawCards(table, 5);
    expect(table.zones.deck).toHaveLength(0);
    expect(table.deckedOut).toBe(true);
    expect(table.zones.hand).toHaveLength(10);
  });
});

describe('movimento livre', () => {
  it('move entre zonas; no deck, topo ou fundo', () => {
    let table = setupTable(deck, base);
    const [first, second] = table.zones.hand;
    table = moveTableCard(table, first!.uid, 'graveyard');
    table = moveTableCard(table, second!.uid, 'deck', 'top');
    expect(ids(table.zones.graveyard)).toEqual([first!.cardId]);
    expect(table.zones.deck[0]!.uid).toBe(second!.uid);
    const third = table.zones.hand[0]!;
    table = moveTableCard(table, third.uid, 'deck', 'bottom');
    expect(table.zones.deck.at(-1)!.uid).toBe(third.uid);
    expect(table.zones.hand).toHaveLength(4);
  });

  it('repouso só no field e desfeito ao sair', () => {
    let table = setupTable(deck, base);
    const spirit = table.zones.field[0]!;
    table = toggleRested(table, spirit.uid);
    expect(table.zones.field[0]!.rested).toBe(true);
    table = moveTableCard(table, spirit.uid, 'banishment');
    expect(table.zones.banishment[0]!.rested).toBe(false);
  });

  it('carta inexistente: nada muda', () => {
    const table = setupTable(deck, base);
    expect(moveTableCard(table, 'nada', 'hand')).toBe(table);
  });

  it('embaralhar mantém as cartas do deck', () => {
    const table = setupTable(deck, base);
    const shuffled = shuffleTableDeck(table, () => 0);
    expect(ids(shuffled.zones.deck).sort()).toEqual(ids(table.zones.deck).sort());
  });
});
