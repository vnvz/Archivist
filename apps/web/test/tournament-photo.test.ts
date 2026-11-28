import { describe, expect, it } from 'bun:test';
import { TOURNAMENT_PHOTO_LIMITS } from '@ga-deckbuilder/core';
import { fitWithin } from '../src/features/tournaments/tournament-photo';
import { formatEventDate, todayLocal } from '../src/features/tournaments/tournament-actions';

describe('foto da lista', () => {
  it('cabe no lado máximo mantendo a proporção, sem ampliar', () => {
    const max = TOURNAMENT_PHOTO_LIMITS.maxSide;
    expect(fitWithin(4000, 3000, max)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3000, 4000, max)).toEqual({ width: 1500, height: 2000 });
    expect(fitWithin(800, 600, max)).toEqual({ width: 800, height: 600 });
  });
});

describe('datas do evento', () => {
  it('hoje no fuso do aparelho e a data sem "voltar um dia"', () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    expect(formatEventDate('2026-11-20', 'en-US')).toBe('Nov 20, 2026');
    expect(formatEventDate('lixo', 'en-US')).toBe('lixo');
  });
});
