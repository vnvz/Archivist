import { useEffect, type RefObject } from 'react';

/**
 * Lente de vidro única da navegação: em vez de cada link ter o próprio fundo, uma só
 * "lente" desliza até o link apontado (mouse ou foco) e volta ao da página atual quando o
 * ponteiro sai, como os controles que se transformam de um estado no outro.
 *
 * Escreve `--lens-x`/`--lens-w` (px, relativos à navegação) e `data-lens` na navegação;
 * o CSS desenha a lente num `::before`. Sem link visível para marcar, a lente some.
 * `key` muda a cada troca de rota, para medir de novo o link atual.
 */
export function useNavLens(nav: RefObject<HTMLElement | null>, key: string): void {
  useEffect(() => {
    const root = nav.current;
    if (!root) return;

    let pointed: HTMLElement | null = null;

    const place = () => {
      const target =
        pointed ?? root.querySelector<HTMLElement>('.app-nav__link[aria-current="page"]');
      if (!target || target.offsetWidth === 0) {
        root.removeAttribute('data-lens');
        return;
      }
      root.style.setProperty('--lens-x', `${target.offsetLeft}px`);
      root.style.setProperty('--lens-w', `${target.offsetWidth}px`);
      root.setAttribute('data-lens', '');
    };

    const linkOf = (event: Event) =>
      (event.target as Element | null)?.closest<HTMLElement>('.app-nav__link') ?? null;

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const link = linkOf(event);
      if (link && link !== pointed) {
        pointed = link;
        place();
      }
    };
    const onLeave = () => {
      pointed = null;
      place();
    };
    const onFocusIn = (event: FocusEvent) => {
      const link = linkOf(event);
      if (link?.matches(':focus-visible')) {
        pointed = link;
        place();
      }
    };

    // A primeira medida sem transição (a lente aparece já no lugar).
    root.setAttribute('data-lens-still', '');
    place();
    const release = requestAnimationFrame(() => root.removeAttribute('data-lens-still'));

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(root);
    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onLeave);
    return () => {
      cancelAnimationFrame(release);
      observer?.disconnect();
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onLeave);
    };
  }, [nav, key]);
}
