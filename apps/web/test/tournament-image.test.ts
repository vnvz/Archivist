import { describe, expect, test } from 'bun:test';
import { PALETTES } from '../src/features/export/deck-image';
import { resultColor, wrapText } from '../src/features/tournaments/tournament-image';

/** Contexto falso: cada caractere mede 10 px. */
const ctx = {
  measureText: (text: string) => ({ width: text.length * 10 }),
} as unknown as CanvasRenderingContext2D;

describe('wrapText (comentários da imagem do torneio)', () => {
  test('quebra por palavras dentro da largura', () => {
    expect(wrapText(ctx, 'low roll nunca antes visto', 100, 6)).toEqual([
      'low roll',
      'nunca',
      'antes',
      'visto',
    ]);
  });

  test('respeita as quebras de linha do usuário', () => {
    expect(wrapText(ctx, 'um\ndois', 100, 6)).toEqual(['um', 'dois']);
  });

  test('corta palavra maior que a linha', () => {
    expect(wrapText(ctx, 'abcdefghijklmno', 50, 6)).toEqual(['abcde', 'fghij', 'klmno']);
  });

  test('passa do limite de linhas: a última termina com "…"', () => {
    const lines = wrapText(ctx, 'aa bb cc dd ee', 20, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith('…')).toBe(true);
    expect(lines[1]!.length * 10).toBeLessThanOrEqual(20);
  });
});

describe('resultColor', () => {
  const colors = PALETTES.dark;
  test('vitória e no show em verde, derrota em vermelho, empate em amarelo, bye no dourado', () => {
    expect(resultColor('win', colors)).toBe(colors.ok);
    expect(resultColor('noShow', colors)).toBe(colors.ok);
    expect(resultColor('loss', colors)).toBe(colors.error);
    expect(resultColor('draw', colors)).toBe(colors.warn);
    expect(resultColor('bye', colors)).toBe(colors.accent);
  });
});
