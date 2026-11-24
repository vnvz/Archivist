import { describe, expect, it } from 'bun:test';
import catalogFixture from '../../test/fixtures/import-catalog.json';
import printFixture from '../../test/fixtures/print-cards.json';
import type { CatalogCard } from '../domain/card';
import { createDeck, type Deck } from '../domain/deck';
import { addCard, setEdition } from '../domain/deck-ops';
import type { ZoneId } from '../domain/zones';
import { isVaultCard, printSheets, type PrintOptions } from './print-sheets';

const cards = [
  ...(catalogFixture as unknown as CatalogCard[]),
  ...(printFixture as unknown as CatalogCard[]),
];
const byId = new Map(cards.map((c) => [c.id, c]));
const getCard = (id: string) => byId.get(id);
const named = (name: string) => cards.find((c) => c.name === name)!;

const OPTIONS: PrintOptions = {
  zones: ['material', 'main'],
  copies: 'all',
  vaultOnly: false,
  backFaces: false,
};

function deckWith(items: readonly (readonly [ZoneId, string, number])[]): Deck {
  let deck = createDeck({ id: 'p', name: 'p', format: 'STANDARD', now: '2026-11-24T00:00:00Z' });
  for (const [zone, name, quantity] of items) {
    const card = named(name);
    deck = addCard(deck, zone, { cardId: card.id, name: card.name }, quantity);
  }
  return deck;
}

/** Deck com N cópias de Slime Eruption no Main (para testar a paginação). */
const slimes = (n: number) => (n === 0 ? deckWith([]) : deckWith([['main', 'Slime Eruption', n]]));

describe('printSheets: paginação', () => {
  it.each([
    [0, 0],
    [9, 1],
    [10, 2],
    [61, 7],
  ])('%i cartas → %i páginas de 9', (n, pages) => {
    const result = printSheets(slimes(n), getCard, OPTIONS);
    expect(result.pages).toHaveLength(pages);
    expect(result.cardCount).toBe(n);
    expect(result.pages.every((p) => p.slots.length <= 9)).toBe(true);
    if (n > 0) expect(result.pages.at(-1)!.slots).toHaveLength(n % 9 || 9);
  });
});

describe('printSheets: cópias e zonas', () => {
  const deck = deckWith([
    ['material', 'Stonescale Band', 1],
    ['main', 'Slime Eruption', 4],
    ['sideboard', 'Baby Gray Slime', 3],
    ['maybeboard', 'Storm Slime', 2],
  ]);

  it('todas as cópias das zonas marcadas, na ordem das zonas', () => {
    const result = printSheets(deck, getCard, OPTIONS);
    const names = result.pages.flatMap((p) => p.slots.map((s) => s?.name));
    expect(names).toEqual(['Stonescale Band', ...Array(4).fill('Slime Eruption')]);
  });

  it('uma de cada', () => {
    expect(printSheets(deck, getCard, { ...OPTIONS, copies: 'one' }).cardCount).toBe(2);
  });

  it('zonas desmarcadas ficam fora; marcadas entram', () => {
    expect(printSheets(deck, getCard, { ...OPTIONS, zones: ['sideboard'] }).cardCount).toBe(3);
    expect(
      printSheets(deck, getCard, { ...OPTIONS, zones: ['main', 'sideboard', 'maybeboard'] })
        .cardCount,
    ).toBe(9);
  });

  it('usa a edição escolhida no deck', () => {
    const insignia = named('Insignia of the Corhazi');
    const prxy = insignia.editions.find((e) => e.set.prefix === 'PRXY')!;
    let custom = deckWith([['main', 'Insignia of the Corhazi', 1]]);
    custom = setEdition(custom, 'main', insignia.id, prxy.id);
    const [card] = printSheets(custom, getCard, OPTIONS).pages[0]!.slots;
    expect(card!.editionId).toBe(prxy.id);
    expect(card!.imagePath).toBe(prxy.imagePath);
  });
});

describe('printSheets: Proxia\x27s Vault', () => {
  it('carta com edição PRXY é do Vault, mesmo impressa em outra edição', () => {
    expect(isVaultCard(named('Stonescale Band'))).toBe(true);
    expect(isVaultCard(named('Insignia of the Corhazi'))).toBe(true);
    expect(isVaultCard(named('Slime Eruption'))).toBe(false);
    const deck = deckWith([
      ['main', 'Insignia of the Corhazi', 2],
      ['main', 'Slime Eruption', 4],
    ]);
    const result = printSheets(deck, getCard, OPTIONS);
    expect(result.vaultCount).toBe(2);
    expect(result.pages[0]!.slots.filter((s) => s?.vault)).toHaveLength(2);
  });

  it('"só cartas do Vault"', () => {
    const deck = deckWith([
      ['material', 'Stonescale Band', 1],
      ['main', 'Zander, Deft Executor', 1],
      ['main', 'Slime Eruption', 4],
    ]);
    const result = printSheets(deck, getCard, { ...OPTIONS, vaultOnly: true });
    expect(result.cardCount).toBe(2);
    expect(result.pages[0]!.slots.every((s) => s?.vault)).toBe(true);
  });
});

describe('printSheets: dupla-face', () => {
  const deck = deckWith([
    ['main', 'Companion Fatestone', 2],
    ['main', 'Slime Eruption', 1],
  ]);

  it('sem versos por padrão; marca a carta dupla-face', () => {
    const result = printSheets(deck, getCard, OPTIONS);
    expect(result.pages.map((p) => p.kind)).toEqual(['front']);
    expect(result.doubleFacedCount).toBe(2);
  });

  it('com versos: página de verso logo após a frente, linhas espelhadas', () => {
    const result = printSheets(deck, getCard, { ...OPTIONS, backFaces: true });
    expect(result.pages.map((p) => p.kind)).toEqual(['front', 'back']);
    const front = result.pages[0]!.slots;
    const back = result.pages[1]!.slots;
    expect(back).toHaveLength(9);
    // Frente: [Fatestone, Fatestone, Slime] na primeira linha → verso: [vazio, Fatestone, Fatestone].
    expect(front.slice(0, 3).map((s) => s?.name)).toEqual([
      'Companion Fatestone',
      'Companion Fatestone',
      'Slime Eruption',
    ]);
    expect(back.slice(0, 3).map((s) => s?.name ?? null)).toEqual([
      null,
      'Fatebound Caracal',
      'Fatebound Caracal',
    ]);
    expect(back[1]!.face).toBe('back');
    expect(back[1]!.imagePath).toBeTruthy();
  });
});

describe('printSheets: carta fora do catálogo', () => {
  it('entra com o nome salvo e sem imagem (nunca some)', () => {
    let deck = slimes(1);
    deck = addCard(deck, 'main', { cardId: 'nada000000', name: 'Reduce to Ashes' }, 2);
    const result = printSheets(deck, getCard, OPTIONS);
    expect(result.cardCount).toBe(3);
    expect(result.missingCount).toBe(2);
    const missing = result.pages[0]!.slots.filter((s) => s?.imagePath === null);
    expect(missing.map((s) => [s!.name, s!.quantity])).toEqual([
      ['Reduce to Ashes', 2],
      ['Reduce to Ashes', 2],
    ]);
  });
});
