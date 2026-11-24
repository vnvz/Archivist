import { getDefaultEdition, type CardId, type CatalogCard, type EditionId } from '../domain/card';
import type { DeckZones } from '../domain/deck';
import { LEGALITY_ZONES, ZONE_IDS, type ZoneId } from '../domain/zones';
import type { EditionPrice, PriceSnapshot, UnmatchedReason } from './types';

/**
 * Preço de uma edição e do deck (Fase 17, docs/PRICES.md §5). Somas em
 * centavos inteiros de USD, para não acumular erro de ponto flutuante.
 */

/** Preço unitário usado nas somas: Normal; se não houver, Foil (marcado). */
export interface UnitPrice {
  readonly cents: number;
  readonly finish: 'normal' | 'foil';
  /** `low` quando o `marketPrice` é nulo (sem vendas recentes). */
  readonly basis: 'market' | 'low';
}

const toCents = (usd: number) => Math.round(usd * 100);

export function unitPrice(price: EditionPrice): UnitPrice | null {
  for (const finish of ['normal', 'foil'] as const) {
    const row = price[finish];
    if (!row) continue;
    if (row.market !== null) return { cents: toCents(row.market), finish, basis: 'market' };
    if (row.low !== null) return { cents: toCents(row.low), finish, basis: 'low' };
  }
  return null;
}

/** Situação do preço de uma edição no snapshot. */
export type EditionPriceStatus =
  | { readonly kind: 'priced'; readonly price: EditionPrice; readonly unit: UnitPrice }
  /** Produto encontrado no TCGplayer, mas sem anúncios. */
  | { readonly kind: 'no-price'; readonly price: EditionPrice }
  | { readonly kind: 'not-found'; readonly reason: UnmatchedReason }
  /** Edição mais nova que o snapshot de preços (ainda não verificada). */
  | { readonly kind: 'not-checked' };

export function editionPriceStatus(
  prices: PriceSnapshot,
  editionId: EditionId,
): EditionPriceStatus {
  const price = Object.hasOwn(prices.editions, editionId) ? prices.editions[editionId] : undefined;
  if (price) {
    const unit = unitPrice(price);
    return unit ? { kind: 'priced', price, unit } : { kind: 'no-price', price };
  }
  const reason = Object.hasOwn(prices.unmatched, editionId)
    ? prices.unmatched[editionId]
    : undefined;
  return reason ? { kind: 'not-found', reason } : { kind: 'not-checked' };
}

export type MissingPriceReason = 'not-found' | 'no-price' | 'not-checked' | 'unknown-card';

export interface MissingPriceEntry {
  readonly cardId: CardId;
  readonly name: string;
  readonly quantity: number;
  readonly reason: MissingPriceReason;
}

export interface ZonePrice {
  readonly totalCents: number;
  readonly pricedCopies: number;
  readonly missingCopies: number;
  /** Cópias somadas pelo preço Foil porque a edição não tem preço Normal. */
  readonly foilFallbackCopies: number;
  /** Cópias somadas pelo menor preço porque não há preço de mercado. */
  readonly lowFallbackCopies: number;
  readonly missing: readonly MissingPriceEntry[];
}

export interface DeckPrice {
  readonly zones: Readonly<Record<ZoneId, ZonePrice>>;
  /** Soma das zonas oficiais (`LEGALITY_ZONES`). Tokens e Maybeboard ficam de fora. */
  readonly total: ZonePrice;
}

function emptyZone(): {
  totalCents: number;
  pricedCopies: number;
  missingCopies: number;
  foilFallbackCopies: number;
  lowFallbackCopies: number;
  missing: MissingPriceEntry[];
} {
  return {
    totalCents: 0,
    pricedCopies: 0,
    missingCopies: 0,
    foilFallbackCopies: 0,
    lowFallbackCopies: 0,
    missing: [],
  };
}

/**
 * Preço do deck com a edição exibida de cada entrada (`editionId` ou, se nula
 * ou fora do catálogo, a edição padrão).
 */
export function deckPrice(
  deck: { readonly zones: DeckZones },
  getCard: (id: CardId) => CatalogCard | undefined,
  prices: PriceSnapshot,
): DeckPrice {
  const zones = {} as Record<ZoneId, ZonePrice>;
  for (const zone of ZONE_IDS) {
    const result = emptyZone();
    for (const entry of deck.zones[zone]) {
      const card = getCard(entry.cardId);
      const miss = (reason: MissingPriceReason) => {
        result.missingCopies += entry.quantity;
        result.missing.push({
          cardId: entry.cardId,
          name: card?.name ?? entry.nameSnapshot,
          quantity: entry.quantity,
          reason,
        });
      };
      if (!card) {
        miss('unknown-card');
        continue;
      }
      const edition =
        card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card);
      if (!edition) {
        miss('not-checked');
        continue;
      }
      const status = editionPriceStatus(prices, edition.id);
      if (status.kind !== 'priced') {
        miss(status.kind);
        continue;
      }
      result.totalCents += status.unit.cents * entry.quantity;
      result.pricedCopies += entry.quantity;
      if (status.unit.finish === 'foil') result.foilFallbackCopies += entry.quantity;
      if (status.unit.basis === 'low') result.lowFallbackCopies += entry.quantity;
    }
    zones[zone] = result;
  }

  const total = emptyZone();
  for (const zone of LEGALITY_ZONES) {
    const z = zones[zone];
    total.totalCents += z.totalCents;
    total.pricedCopies += z.pricedCopies;
    total.missingCopies += z.missingCopies;
    total.foilFallbackCopies += z.foilFallbackCopies;
    total.lowFallbackCopies += z.lowFallbackCopies;
    total.missing.push(...z.missing);
  }
  return { zones, total };
}
