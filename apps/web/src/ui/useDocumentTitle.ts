import { useEffect } from 'react';

/** Nome do site (rebrand de 2026-11-18; antes "Grand Archive Deckbuilder"). */
export const APP_TITLE = 'Archivist';

/**
 * Título da aba do navegador: "<tela ou deck> · Archivist".
 * `null` usa só o nome do app; `undefined` não mexe (outro componente cuida).
 */
export function useDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (title === undefined) return;
    document.title = title ? `${title} · ${APP_TITLE}` : APP_TITLE;
  }, [title]);
}
