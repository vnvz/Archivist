import { describe, expect, it } from 'bun:test';
import { planDownscale } from '../src/features/export/image-resample';

describe('planDownscale', () => {
  it('redução grande: metades até ficar a menos do dobro, depois o destino', () => {
    expect(planDownscale(500, 700, 100, 140)).toEqual([
      { w: 250, h: 350 },
      { w: 125, h: 175 },
      { w: 100, h: 140 },
    ]);
  });

  it('redução pequena: um passo só', () => {
    expect(planDownscale(500, 700, 300, 420)).toEqual([{ w: 300, h: 420 }]);
  });

  it('destino maior que a origem (ampliação): um passo só', () => {
    expect(planDownscale(500, 700, 1000, 1400)).toEqual([{ w: 1000, h: 1400 }]);
  });

  it('proporções não inteiras: arredonda e termina exatamente no destino', () => {
    // Carta da grade exportada em 2×: 77,4 px lógicos → 154,8 px físicos.
    const steps = planDownscale(500, 700, 154.8, 216.72);
    expect(steps.at(-1)).toEqual({ w: 155, h: 217 });
    expect(steps).toEqual([
      { w: 250, h: 350 },
      { w: 155, h: 217 },
    ]);
  });

  it('cada passo reduz no máximo pela metade', () => {
    for (const [dw, dh] of [
      [30, 42],
      [61, 85],
      [240, 336],
    ] as const) {
      let prev = { w: 500, h: 700 };
      for (const step of planDownscale(500, 700, dw, dh)) {
        expect(step.w).toBeGreaterThanOrEqual(Math.floor(prev.w / 2));
        prev = step;
      }
      expect(prev).toEqual({ w: dw, h: dh });
    }
  });

  it('nunca chega a zero', () => {
    expect(planDownscale(500, 700, 0.2, 0.3)).toEqual([
      { w: 250, h: 350 },
      { w: 125, h: 175 },
      { w: 63, h: 88 },
      { w: 32, h: 44 },
      { w: 16, h: 22 },
      { w: 8, h: 11 },
      { w: 4, h: 6 },
      { w: 2, h: 3 },
      { w: 1, h: 1 },
    ]);
  });
});
