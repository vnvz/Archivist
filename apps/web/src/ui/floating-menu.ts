import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';

/**
 * Menu de ações preso a um botão (cartas da mesa de teste e das tierlists):
 * `position: fixed`, junto do botão e sempre dentro da tela (abaixo, ou acima
 * se não couber; à direita perto da borda), acompanhando rolagem e
 * redimensionamento. Fecha com clique fora, Tab para fora ou Esc (que não
 * fecha o diálogo em volta e devolve o foco ao botão).
 *
 * Use: `rootRef` no elemento que contém botão e menu, `toggleRef` no botão,
 * `menuRef` e `menuStyle` no menu, e `rootHandlers` no elemento raiz.
 */

const MENU_GAP = 4;
const VIEWPORT_MARGIN = 8;

/**
 * Coordenadas do menu. Um ancestral com `backdrop-filter` ou `transform` (o
 * vidro dos painéis e diálogos) vira a referência do `position: fixed`: a
 * origem real é medida com o menu em 0,0 e descontada. O `left`/`top` anteriores
 * são restaurados logo depois: se o resultado for igual ao anterior, o React não
 * reescreve o estilo, e o menu ficaria preso em 0,0.
 */
export function menuPosition(
  anchor: DOMRect,
  menu: HTMLElement,
  limits: { readonly top: number; readonly bottom: number } = {
    top: 0,
    bottom: window.innerHeight,
  },
): CSSProperties {
  const previous = { left: menu.style.left, top: menu.style.top };
  menu.style.left = '0px';
  menu.style.top = '0px';
  const origin = menu.getBoundingClientRect();
  menu.style.left = previous.left;
  menu.style.top = previous.top;
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  const vw = window.innerWidth;
  const minTop = limits.top + VIEWPORT_MARGIN;
  const maxBottom = limits.bottom - VIEWPORT_MARGIN;
  const maxLeft = vw - VIEWPORT_MARGIN - width;
  const left = Math.max(
    VIEWPORT_MARGIN,
    anchor.left <= maxLeft ? anchor.left : Math.min(maxLeft, anchor.right - width),
  );
  const below = anchor.bottom + MENU_GAP;
  const above = anchor.top - MENU_GAP - height;
  const top =
    below + height <= maxBottom
      ? below
      : above >= minTop
        ? above
        : Math.max(minTop, maxBottom - height);
  return { left: left - origin.left, top: top - origin.top };
}

/**
 * Faixa livre da tela para o menu: fora do cabeçalho preso ao topo (desktop) e
 * da barra de abas presa ao pé (celular), que ficariam por cima dele. Dentro de
 * um diálogo (camada superior), a tela inteira vale.
 */
function freeBand(anchor: Element): { top: number; bottom: number } {
  const band = { top: 0, bottom: window.innerHeight };
  if (anchor.closest('dialog')) return band;
  const header = document.querySelector('.app-header');
  if (header) {
    const position = getComputedStyle(header).position;
    const rect = header.getBoundingClientRect();
    if ((position === 'sticky' || position === 'fixed') && rect.top <= 1 && rect.bottom > 0)
      band.top = rect.bottom;
  }
  const nav = document.querySelector('.app-nav');
  if (nav && getComputedStyle(nav).position === 'fixed') {
    const rect = nav.getBoundingClientRect();
    if (rect.top > window.innerHeight / 2) band.bottom = Math.min(band.bottom, rect.top);
  }
  return band;
}

export function useFloatingMenu<R extends HTMLElement = HTMLElement>() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<R>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const menuId = useId();

  const place = () => {
    if (toggleRef.current && menuRef.current)
      setMenuStyle(
        menuPosition(
          toggleRef.current.getBoundingClientRect(),
          menuRef.current,
          freeBand(toggleRef.current),
        ),
      );
  };
  useLayoutEffect(() => {
    if (open) place();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    // Fixo na tela: ao rolar (inclusive a rolagem do navegador que traz o botão tocado
    // para a vista) ou redimensionar, acompanha o botão em vez de fechar.
    let frame = 0;
    const follow = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open]);

  const rootHandlers = {
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !open) return;
      // Fecha só o menu, não o diálogo em volta.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggleRef.current?.focus();
    },
    onBlur: (event: FocusEvent) => {
      if (open && !rootRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
    },
  };

  /** Fecha o menu e executa a ação escolhida. */
  const act = (run: () => void) => {
    setOpen(false);
    run();
  };

  return { open, setOpen, rootRef, toggleRef, menuRef, menuStyle, menuId, rootHandlers, act };
}
