import { useCallback, useState } from 'react';

/**
 * Catálogo recolhível ao lado do editor de deck e da wantlist (desktop e
 * tablet, docs/ARCHITECTURE.md §5.15). A escolha é uma preferência única deste
 * navegador, compartilhada pelo deck e pela wantlist. No celular o catálogo já
 * fica numa aba própria e a preferência não tem efeito.
 */

export const CATALOG_COLLAPSED_KEY = 'ga-deckbuilder:catalog-collapsed';

type PaneStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** `localStorage`, ou `null` quando o acesso falha (navegação privada restrita, testes). */
function defaultStorage(): PaneStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Catálogo recolhido? Aberto se não houver escolha ou se o armazenamento falhar. */
export function readCatalogCollapsed(storage: PaneStorage | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(CATALOG_COLLAPSED_KEY) === 'collapsed';
  } catch {
    return false;
  }
}

/** Guarda a escolha; sem armazenamento, vale só nesta visita. */
export function saveCatalogCollapsed(
  collapsed: boolean,
  storage: PaneStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(CATALOG_COLLAPSED_KEY, collapsed ? 'collapsed' : 'open');
  } catch {
    // Armazenamento indisponível: só não lembra a escolha.
  }
}

/** Estado do catálogo, iniciado pela preferência e gravado a cada troca. */
export function useCatalogCollapsed(): readonly [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(readCatalogCollapsed);
  const change = useCallback((next: boolean) => {
    setCollapsed(next);
    saveCatalogCollapsed(next);
  }, []);
  return [collapsed, change];
}
