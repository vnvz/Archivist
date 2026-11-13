import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  buildCardIndex,
  buildFacets,
  type CardIndex,
  type CatalogCard,
  type CatalogFacets,
} from '@ga-deckbuilder/core';
import { useCatalog, type CatalogState } from './useCatalog';

/** Estruturas derivadas do snapshot, calculadas uma vez por versão do catálogo. */
export interface CatalogData {
  readonly index: CardIndex;
  readonly facets: CatalogFacets;
  readonly byId: ReadonlyMap<string, CatalogCard>;
  readonly imageBaseUrl: string;
}

export interface CatalogContextValue extends CatalogState {
  readonly data: CatalogData | null;
  readonly reload: () => void;
}

const CatalogContext = createContext<CatalogContextValue | null>(null);

/** Carrega o catálogo uma vez e o compartilha com toda a aplicação. */
export function CatalogProvider({ children }: { readonly children: ReactNode }) {
  const catalog = useCatalog();
  const { snapshot } = catalog;

  const data = useMemo<CatalogData | null>(() => {
    if (!snapshot) return null;
    return {
      index: buildCardIndex(snapshot.cards),
      facets: buildFacets(snapshot.options, snapshot.cards),
      byId: new Map(snapshot.cards.map((card) => [card.id, card])),
      imageBaseUrl: snapshot.source.baseUrl,
    };
  }, [snapshot]);

  const value: CatalogContextValue = { ...catalog, data };
  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalogContext(): CatalogContextValue {
  const value = useContext(CatalogContext);
  if (!value) throw new Error('useCatalogContext deve ser usado dentro de <CatalogProvider>.');
  return value;
}
