import { describe, expect, it } from 'bun:test';
import { callNumber, championLine } from '../src/features/decks/call-number';

describe('callNumber', () => {
  it('junta formato, primeira palavra do Champion e um número de quatro dígitos', () => {
    expect(callNumber({ id: 'abc', format: 'standard' }, 'Silvie, Slime Sovereign')).toMatch(
      /^STA · SILVIE · \d{4}$/,
    );
  });

  it('é estável para o mesmo deck e muda com o id', () => {
    const deck = { id: 'deck-1', format: 'draft' } as const;
    expect(callNumber(deck, undefined)).toBe(callNumber(deck, undefined));
    expect(callNumber(deck, undefined)).not.toBe(callNumber({ ...deck, id: 'deck-2' }, undefined));
  });

  it('sem Champion, fica só formato e número', () => {
    expect(callNumber({ id: 'x', format: 'pantheon' }, undefined)).toMatch(/^PAN · \d{4}$/);
  });
});

describe('championLine', () => {
  it('nome e classe unidos por espaços sem quebra', () => {
    expect(championLine({ name: 'Silvie, Slime Sovereign', classes: 'Tamer' })).toBe(
      'Silvie, Slime Sovereign · Tamer',
    );
  });

  it('sem classe, só o nome', () => {
    expect(championLine({ name: 'Lorraine', classes: '' })).toBe('Lorraine');
  });
});
