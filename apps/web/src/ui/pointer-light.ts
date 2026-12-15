import { useEffect, type RefObject } from 'react';

/**
 * Luz e inclinação que seguem o ponteiro numa carta (reflexo especular + leve tilt 3D).
 *
 * Um único ouvinte no contêiner: a carta sob o ponteiro (`selector`, ou o próprio
 * contêiner) recebe `--px`/`--py` (0–1, posição do ponteiro) e `--rx`/`--ry` (graus),
 * atualizados no máximo uma vez por quadro, e o atributo `data-lit` enquanto o ponteiro
 * está em cima. O CSS decide o que fazer com isso; com "reduzir movimento" ele mantém só
 * o reflexo, sem inclinar. Só ponteiros finos (mouse, caneta): no toque não faz nada.
 */
export function usePointerLight(
  container: RefObject<HTMLElement | null>,
  options: { readonly selector?: string; readonly maxTilt?: number } = {},
): void {
  const { selector, maxTilt = 8 } = options;
  useEffect(() => {
    const root = container.current;
    if (!root || typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    let frame = 0;
    let pending: PointerEvent | null = null;
    let lit: HTMLElement | null = null;

    const clear = (element: HTMLElement) => {
      element.removeAttribute('data-lit');
      for (const name of ['--px', '--py', '--rx', '--ry']) element.style.removeProperty(name);
    };

    const apply = () => {
      frame = 0;
      const event = pending;
      if (!event) return;
      const target = selector
        ? (event.target as Element | null)?.closest<HTMLElement>(selector)
        : root;
      if (lit && lit !== target) clear(lit);
      lit = target && root.contains(target) ? target : null;
      if (!lit) return;
      const rect = lit.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
      lit.setAttribute('data-lit', '');
      lit.style.setProperty('--px', x.toFixed(3));
      lit.style.setProperty('--py', y.toFixed(3));
      lit.style.setProperty('--rx', `${((0.5 - y) * 2 * maxTilt).toFixed(2)}deg`);
      lit.style.setProperty('--ry', `${((x - 0.5) * 2 * maxTilt).toFixed(2)}deg`);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pending = event;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      pending = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (lit) clear(lit);
      lit = null;
    };

    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    return () => {
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      onLeave();
    };
  }, [container, selector, maxTilt]);
}
