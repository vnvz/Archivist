import {
  facetLabel,
  getDefaultEdition,
  resolveImageUrl,
  type CardCost,
  type CardEdition,
  type CatalogCard,
  type CatalogFacets,
  type FacetOption,
} from '@ga-deckbuilder/core';

/** Termos do jogo ficam em inglês, como na API e nas cartas impressas. */
export function formatCost(cost: CardCost | null): string {
  if (!cost) return '—';
  return `${cost.value} (${cost.kind === 'memory' ? 'Memory' : 'Reserve'})`;
}

export function formatSpeed(speed: CatalogCard['speed']): string | null {
  if (speed === null) return null;
  return speed === 'fast' ? 'Fast' : 'Slow';
}

export function formatList(values: readonly string[], facets: readonly FacetOption[]): string {
  return values.map((value) => facetLabel(facets, value)).join(', ');
}

/** Subtipos vêm em maiúsculas da API (ex.: `SLIME`); exibidos como "Slime". */
export function formatSubtype(value: string): string {
  return value
    .toLowerCase()
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function rarityLabel(facets: CatalogFacets, rarity: number): string {
  const facet = facets.rarities.find((r) => r.value === rarity);
  return facet ? `${facet.label}${facet.short ? ` (${facet.short})` : ''}` : String(rarity);
}

export function editionImageUrl(baseUrl: string, edition: CardEdition | null): string | null {
  return edition ? resolveImageUrl(baseUrl, edition.imagePath) : null;
}

export function defaultImageUrl(baseUrl: string, card: CatalogCard): string | null {
  return editionImageUrl(baseUrl, getDefaultEdition(card));
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Datas da API sem fuso (ex.: `2024-05-17` ou `2024-05-17T00:00:00`), no formato do idioma. */
export function formatDate(value: string | null, locale: string): string | null {
  if (!value) return null;
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : `${value.slice(0, 19)}Z`);
  if (Number.isNaN(date.getTime())) return null;
  let format = dateFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone: 'UTC' });
    dateFormats.set(locale, format);
  }
  return format.format(date);
}
