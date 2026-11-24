import type { CardId, CatalogCard, EditionId } from '../domain/card';
import type { WantEntry } from '../domain/wantlist';
import {
  editionPriceStatus,
  type MissingPriceEntry,
  type MissingPriceReason,
  type UnitPrice,
} from './deck-price';
import type { PriceSnapshot } from './types';

/**
 * Preço da wantlist (lista de compras; docs/PRICES.md §5). Não entra na
 * exportação. Por entrada:
 *
 * - versão escolhida: o preço dessa edição;
 * - "qualquer versão": a edição mais barata com preço (o mínimo que se paga
 *   pela carta); empate fica com a edição padrão.
 *
 * Mesmo preço unitário do deck (Normal, ou Foil quando não há Normal; mercado,
 * ou menor anúncio sem mercado), somado em centavos inteiros.
 */

export interface WantUnitPrice {
  readonly unit: UnitPrice;
  /** Edição cujo preço foi usado. */
  readonly editionId: EditionId;
  /** `true` quando a entrada é "qualquer versão" e a edição é a mais barata. */
  readonly cheapest: boolean;
}

export type WantPriceStatus =
  | { readonly kind: 'priced'; readonly price: WantUnitPrice }
  | { readonly kind: 'missing'; readonly reason: MissingPriceReason };

export function wantPrice(
  entry: Pick<WantEntry, 'cardId' | 'editionId'>,
  card: CatalogCard | undefined,
  prices: PriceSnapshot,
): WantPriceStatus {
  if (!card) return { kind: 'missing', reason: 'unknown-card' };

  if (entry.editionId !== null) {
    if (!card.editions.some((e) => e.id === entry.editionId)) {
      return { kind: 'missing', reason: 'not-checked' };
    }
    const status = editionPriceStatus(prices, entry.editionId);
    return status.kind === 'priced'
      ? {
          kind: 'priced',
          price: { unit: status.unit, editionId: entry.editionId, cheapest: false },
        }
      : { kind: 'missing', reason: status.kind };
  }

  let best: WantUnitPrice | null = null;
  const reasons = new Set<MissingPriceReason>();
  for (const edition of card.editions) {
    const status = editionPriceStatus(prices, edition.id);
    if (status.kind !== 'priced') {
      reasons.add(status.kind);
      continue;
    }
    const isDefault = edition.id === card.defaultEditionId;
    if (
      best === null ||
      status.unit.cents < best.unit.cents ||
      (status.unit.cents === best.unit.cents && isDefault)
    ) {
      best = { unit: status.unit, editionId: edition.id, cheapest: true };
    }
  }
  if (best) return { kind: 'priced', price: best };
  // Nenhuma edição com preço: o motivo mais útil para quem procura a carta.
  const reason: MissingPriceReason = reasons.has('no-price')
    ? 'no-price'
    : reasons.has('not-found')
      ? 'not-found'
      : 'not-checked';
  return { kind: 'missing', reason };
}

export interface WantlistPrice {
  readonly totalCents: number;
  readonly pricedCopies: number;
  readonly missingCopies: number;
  /** Cópias de "qualquer versão" somadas pela edição mais barata. */
  readonly cheapestCopies: number;
  readonly foilFallbackCopies: number;
  readonly lowFallbackCopies: number;
  readonly missing: readonly MissingPriceEntry[];
}

export function wantlistPrice(
  entries: readonly WantEntry[],
  getCard: (id: CardId) => CatalogCard | undefined,
  prices: PriceSnapshot,
): WantlistPrice {
  let totalCents = 0;
  let pricedCopies = 0;
  let missingCopies = 0;
  let cheapestCopies = 0;
  let foilFallbackCopies = 0;
  let lowFallbackCopies = 0;
  const missing: MissingPriceEntry[] = [];
  for (const entry of entries) {
    const card = getCard(entry.cardId);
    const status = wantPrice(entry, card, prices);
    if (status.kind === 'missing') {
      missingCopies += entry.quantity;
      missing.push({
        cardId: entry.cardId,
        name: card?.name ?? entry.nameSnapshot,
        quantity: entry.quantity,
        reason: status.reason,
      });
      continue;
    }
    const { unit, cheapest } = status.price;
    totalCents += unit.cents * entry.quantity;
    pricedCopies += entry.quantity;
    if (cheapest) cheapestCopies += entry.quantity;
    if (unit.finish === 'foil') foilFallbackCopies += entry.quantity;
    if (unit.basis === 'low') lowFallbackCopies += entry.quantity;
  }
  return {
    totalCents,
    pricedCopies,
    missingCopies,
    cheapestCopies,
    foilFallbackCopies,
    lowFallbackCopies,
    missing,
  };
}
