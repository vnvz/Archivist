import { useSyncExternalStore } from 'react';

/** Acompanha uma media query (ex.: largura de celular) e re-renderiza quando ela muda. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Mesma largura do layout de celular em `theme.css`. */
export const PHONE_QUERY = '(max-width: 599px)';

/** Mouse ou trackpad: arrastar e soltar só faz sentido assim. */
export const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';
