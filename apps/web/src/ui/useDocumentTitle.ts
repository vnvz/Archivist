import { useEffect } from 'react';

export const APP_TITLE = 'Grand Archive Deckbuilder';

/**
 * Título da aba do navegador: "<tela ou deck> · Grand Archive Deckbuilder".
 * `null` usa só o nome do app; `undefined` não mexe (outro componente cuida).
 */
export function useDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (title === undefined) return;
    document.title = title ? `${title} · ${APP_TITLE}` : APP_TITLE;
  }, [title]);
}
