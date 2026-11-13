import type { CatalogCard } from '../domain/card';
import type { CatalogOption, CatalogOptionGroups } from './types';

/**
 * Opções de filtro derivadas das listas oficiais (`GET /option/search`)
 * presentes no snapshot. Rótulos vêm da API; nada é fixado no código.
 */
export interface FacetOption<T extends string | number = string> {
  readonly value: T;
  readonly label: string;
  /** Abreviação oficial, quando existir (ex.: raridade "C", "SR"). */
  readonly short: string | null;
}

export interface CatalogFacets {
  readonly types: readonly FacetOption[];
  readonly elements: readonly FacetOption[];
  readonly classes: readonly FacetOption[];
  readonly rarities: readonly FacetOption<number>[];
  /** Apenas sets que têm ao menos uma edição no catálogo. */
  readonly sets: readonly FacetOption[];
  readonly formats: readonly FacetOption[];
}

function toFacet(option: CatalogOption): FacetOption {
  return { value: option.value, label: option.text, short: option.display ?? null };
}

/**
 * Monta as facetas. Valores que aparecem nas cartas mas não nas listas
 * oficiais também entram (com o próprio valor como rótulo), para que nenhuma
 * carta fique inalcançável pelos filtros.
 */
export function buildFacets(
  options: CatalogOptionGroups,
  cards: readonly CatalogCard[],
): CatalogFacets {
  const group = (name: string): readonly CatalogOption[] => options[name] ?? [];

  const withExtras = (name: string, used: ReadonlySet<string>): FacetOption[] => {
    const facets = group(name).map(toFacet);
    const known = new Set(facets.map((f) => f.value));
    for (const value of [...used].sort()) {
      if (!known.has(value)) facets.push({ value, label: value, short: null });
    }
    return facets;
  };

  const used = (pick: (card: CatalogCard) => readonly string[]) =>
    new Set(cards.flatMap((card) => pick(card)));

  const rarities = group('rarity')
    .map((option) => ({ ...toFacet(option), value: Number(option.value) }))
    .filter((facet) => Number.isFinite(facet.value));

  const presentSets = new Set(cards.flatMap((card) => card.editions.map((e) => e.set.prefix)));
  const sets = group('set')
    .map(toFacet)
    .filter((facet) => presentSets.has(facet.value))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));

  return {
    types: withExtras(
      'type',
      used((card) => card.types),
    ),
    elements: withExtras(
      'element',
      used((card) => card.elements),
    ),
    classes: withExtras(
      'class',
      used((card) => card.classes),
    ),
    rarities,
    sets,
    formats: group('gameFormat').map(toFacet),
  };
}

/** Rótulo oficial de um valor, ou o próprio valor se não houver. */
export function facetLabel<T extends string | number>(
  facets: readonly FacetOption<T>[],
  value: T,
): string {
  return facets.find((facet) => facet.value === value)?.label ?? String(value);
}
