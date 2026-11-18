import { getDefaultEdition, type CatalogCard, type Deck } from '@ga-deckbuilder/core';
import type { CatalogData } from '../../catalog/CatalogContext';
import { editionImageUrl, formatList } from '../catalog-browser/format';

export interface DeckChampion {
  readonly name: string;
  /** Classes do Champion já com rótulo (ex.: "Tamer"); vazio se não houver. */
  readonly classes: string;
  /** Imagem da edição escolhida no deck (ou a padrão); `null` se indisponível. */
  readonly imageUrl: string | null;
  /** Elementos do Champion (valores da API), para o acento de cor do cartão. */
  readonly elements: readonly string[];
}

/**
 * Champion de destaque do deck, para identificação visual na lista: o de maior
 * nível no Material Deck (empate: o primeiro da lista) — o mesmo critério da
 * exportação em imagem. Apresentação apenas; não é regra de jogo.
 */
export function deckChampion(deck: Deck, data: CatalogData | null): DeckChampion | null {
  if (!data) return null;
  let best: { card: CatalogCard; editionId: string | null } | null = null;
  for (const entry of deck.zones.material) {
    const card = data.byId.get(entry.cardId);
    if (!card?.types.includes('CHAMPION')) continue;
    if (!best || (card.level ?? 0) > (best.card.level ?? 0)) {
      best = { card, editionId: entry.editionId };
    }
  }
  if (!best) return null;
  const { card, editionId } = best;
  const edition = card.editions.find((e) => e.id === editionId) ?? getDefaultEdition(card);
  return {
    name: card.name,
    classes: formatList(card.classes, data.facets.classes),
    imageUrl: editionImageUrl(data.imageBaseUrl, edition),
    elements: card.elements,
  };
}
