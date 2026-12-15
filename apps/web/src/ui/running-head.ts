import { useEffect, useSyncExternalStore, type RefObject } from 'react';

/*
 * Cabeçalho corrente (o título no alto das páginas de um livro): quando o título de uma tela
 * sai do topo ao rolar, o centro da cápsula do cabeçalho mostra esse título no lugar da marca.
 * Uma tela publica o texto com `useRunningHead`; o cabeçalho lê com `useRunningHeadText`.
 * Só visual (o título continua na página, para o leitor de tela).
 */

let current: string | null = null;
const listeners = new Set<() => void>();

function publish(next: string | null) {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** O texto do cabeçalho corrente, ou `null` quando o título da tela está à vista. */
export function useRunningHeadText(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/**
 * Publica `text` enquanto `anchor` (o título da tela) estiver acima do topo da janela,
 * escondido sob o cabeçalho. Para de publicar ao desmontar.
 */
export function useRunningHead(anchor: RefObject<HTMLElement | null>, text: string): void {
  useEffect(() => {
    const element = anchor.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const above =
          !entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0);
        publish(above ? text : null);
      },
      // O cabeçalho fixo cobre o topo: o título "sai" quando passa por baixo dele.
      { rootMargin: '-96px 0px 0px 0px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      publish(null);
    };
  }, [anchor, text]);
}
