import { getDefaultEdition, type CatalogCard, type EditionId } from '@ga-deckbuilder/core';

/**
 * Intensidade do brilho "foil" ao passar o mouse sobre uma carta, pela raridade
 * oficial da edição exibida (`/option/search` → `rarity`): 1 Common, 2 Uncommon,
 * 3 Rare, 4 Super Rare, 5 Ultra Rare, 6 Promotional Rare, 7–9 Collector.
 * Só visual (`styles/cards.css`, "Brilho foil").
 */
export type FoilTier = 'base' | 'rare' | 'super' | 'collector';

export function foilTier(rarity: number | null | undefined): FoilTier {
  if (rarity === null || rarity === undefined) return 'base';
  if (rarity >= 7) return 'collector';
  if (rarity >= 4) return 'super';
  if (rarity === 3) return 'rare';
  return 'base';
}

/** Raridade da edição escolhida (ou da padrão) de uma carta. */
export function cardFoilTier(card: CatalogCard, editionId: EditionId | null = null): FoilTier {
  const edition = card.editions.find((e) => e.id === editionId) ?? getDefaultEdition(card);
  return foilTier(edition?.rarity);
}
