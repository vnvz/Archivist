import { describe, expect, it } from 'bun:test';
import {
  cardsSeenByTurn,
  drawsByTurn,
  isSimulatedFormat,
  probAtLeast,
  probExactly,
} from './draw-odds';

describe('probAtLeast (valores calculados à parte, spec 01)', () => {
  it.each([
    [60, 4, 7, 1, 0.3995],
    [60, 4, 6, 1, 0.35146],
    [60, 4, 8, 1, 0.44482],
    [60, 8, 7, 2, 0.231881],
    [30, 3, 7, 1, 0.563793],
  ])('N=%i K=%i n=%i k=%i ≈ %f', (N, K, n, k, expected) => {
    expect(probAtLeast(N, K, n, k)).toBeCloseTo(expected, 5);
  });

  it('a soma de probExactly para k = 0…K é 1', () => {
    for (const [N, K, n] of [
      [60, 4, 7],
      [60, 12, 10],
      [30, 3, 30],
      [200, 40, 25],
    ] as const) {
      let total = 0;
      for (let k = 0; k <= K; k++) total += probExactly(N, K, n, k);
      expect(total).toBeCloseTo(1, 10);
    }
  });

  it('casos limite', () => {
    expect(probAtLeast(60, 0, 7, 1)).toBe(0);
    expect(probAtLeast(60, 4, 7, 0)).toBe(1);
    expect(probAtLeast(10, 3, 10, 3)).toBeCloseTo(1, 12);
    expect(probAtLeast(10, 3, 15, 3)).toBeCloseTo(1, 12);
    expect(probAtLeast(10, 3, 15, 4)).toBe(0);
    expect(probAtLeast(10, 3, 0, 1)).toBe(0);
  });

  it('entradas inválidas lançam erro', () => {
    expect(() => probAtLeast(10, 11, 5, 1)).toThrow();
    expect(() => probAtLeast(-1, 0, 5, 1)).toThrow();
    expect(() => probAtLeast(10, 3, 2.5, 1)).toThrow();
    expect(() => probExactly(10, 3, 5, -1)).toThrow();
  });
});

describe('compras por turno (rules.gatcg.com, 2026-11-24)', () => {
  it('Standard e Draft: quem começa pula a compra do turno 1', () => {
    for (const format of ['STANDARD', 'DRAFT']) {
      expect(drawsByTurn(1, { goesFirst: true, format })).toBe(0);
      expect(drawsByTurn(4, { goesFirst: true, format })).toBe(3);
      expect(drawsByTurn(1, { goesFirst: false, format })).toBe(1);
      expect(cardsSeenByTurn(7, 3, { goesFirst: true, format })).toBe(9);
      expect(cardsSeenByTurn(7, 3, { goesFirst: false, format })).toBe(10);
    }
  });

  it('Pantheon: quem começa também compra no turno 1', () => {
    expect(drawsByTurn(1, { goesFirst: true, format: 'PANTHEON' })).toBe(1);
    expect(cardsSeenByTurn(6, 2, { goesFirst: true, format: 'PANTHEON' })).toBe(8);
  });

  it('limitado ao tamanho do Main Deck', () => {
    expect(cardsSeenByTurn(7, 10, { goesFirst: false, format: 'STANDARD', deckSize: 12 })).toBe(12);
  });

  it('formato sem regra conferida não é simulado', () => {
    expect(isSimulatedFormat('STANDARD')).toBe(true);
    expect(isSimulatedFormat('TEAM_STANDARD')).toBe(false);
    expect(() => drawsByTurn(1, { goesFirst: true, format: 'TEAM_STANDARD' })).toThrow();
    expect(() => drawsByTurn(0, { goesFirst: true, format: 'STANDARD' })).toThrow();
  });
});
