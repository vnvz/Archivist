import type { SyntheticEvent } from 'react';

/**
 * `onClose` para um `<dialog>` que pode ter outros diálogos dentro (ex.: a
 * lista de uma pilha e o detalhe da carta dentro da mesa de teste). O evento
 * `close` não sobe no DOM, mas o React o repassa aos `onClose` dos diálogos
 * ancestrais na árvore de componentes: sem este filtro, fechar o diálogo de
 * dentro fecharia também o de fora.
 */
export function ownCloseHandler(onClose: () => void) {
  return (event: SyntheticEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };
}
