import type { Binder, BinderEntry, BinderFinish } from '../domain/binder';
import type { CardId, CatalogCard } from '../domain/card';
import type { PriceRow, PriceSnapshot } from './types';

/**
 * Valor de referência de um binder (spec 12 §7.1; docs/PRICES.md §5). Por entrada, o
 * preço da **edição exata** no **acabamento da entrada**, sem trocar de acabamento nem de
 * edição: Normal → linha Normal; Foil → linha Foil; Curio Foil → o produto Curio da
 * edição (`EditionPrice.curio`). Mercado, senão o menor anúncio (marcado). A condição
 * não altera o preço (o TCGplayer dá um preço de mercado geral por produto). Entradas
 * sem preço não somam e são contadas à parte: nunca um zero silencioso. Somas em
 * centavos inteiros de USD.
 */

export type BinderMissingReason =
  /** Carta fora do catálogo carregado. */
  | 'unknown-card'
  /** Edição mais nova que o snapshot de preços (ainda não verificada). */
  | 'not-checked'
  /** Edição sem produto no TCGplayer. */
  | 'not-found'
  /** O TCGplayer não tem a variante Curio Foil desta edição. */
  | 'no-curio'
  /** Produto encontrado, mas sem anúncios neste acabamento. */
  | 'no-price';

export interface BinderUnitPrice {
  readonly cents: number;
  /** `low` quando o `marketPrice` é nulo (sem vendas recentes). */
  readonly basis: 'market' | 'low';
}

export type BinderEntryPrice =
  | { readonly kind: 'priced'; readonly unit: BinderUnitPrice; readonly productId: number }
  | { readonly kind: 'missing'; readonly reason: BinderMissingReason };

const toCents = (usd: number) => Math.round(usd * 100);

function rowUnit(row: PriceRow | undefined): BinderUnitPrice | null {
  if (!row) return null;
  if (row.market !== null) return { cents: toCents(row.market), basis: 'market' };
  if (row.low !== null) return { cents: toCents(row.low), basis: 'low' };
  return null;
}

export function binderEntryPrice(
  entry: Pick<BinderEntry, 'editionId' | 'finish'>,
  card: CatalogCard | undefined,
  prices: PriceSnapshot,
): BinderEntryPrice {
  if (!card) return { kind: 'missing', reason: 'unknown-card' };
  const { editionId } = entry;
  const price = Object.hasOwn(prices.editions, editionId) ? prices.editions[editionId] : undefined;
  if (!price) {
    return {
      kind: 'missing',
      reason: Object.hasOwn(prices.unmatched, editionId) ? 'not-found' : 'not-checked',
    };
  }
  const finish: BinderFinish = entry.finish;
  if (finish === 'curio-foil') {
    if (!price.curio) return { kind: 'missing', reason: 'no-curio' };
    const unit = rowUnit(price.curio.row);
    return unit
      ? { kind: 'priced', unit, productId: price.curio.productId }
      : { kind: 'missing', reason: 'no-price' };
  }
  const unit = rowUnit(finish === 'foil' ? price.foil : price.normal);
  return unit
    ? { kind: 'priced', unit, productId: price.productId }
    : { kind: 'missing', reason: 'no-price' };
}

export interface BinderMissingEntry {
  readonly cardId: CardId;
  readonly name: string;
  readonly finish: BinderFinish;
  readonly quantity: number;
  readonly reason: BinderMissingReason;
}

export interface BinderValue {
  readonly totalCents: number;
  /** Cópias com preço (somadas no total). */
  readonly pricedCopies: number;
  /** Cópias sem preço (fora do total). */
  readonly unpricedCopies: number;
  /** Cópias somadas pelo menor anúncio, por falta de preço de mercado. */
  readonly lowFallbackCopies: number;
  /** Total por acabamento (centavos), só dos acabamentos presentes. */
  readonly byFinish: Readonly<Partial<Record<BinderFinish, number>>>;
  readonly missing: readonly BinderMissingEntry[];
}

export function binderValue(
  binder: Pick<Binder, 'entries'>,
  getCard: (id: CardId) => CatalogCard | undefined,
  prices: PriceSnapshot,
): BinderValue {
  let totalCents = 0;
  let pricedCopies = 0;
  let unpricedCopies = 0;
  let lowFallbackCopies = 0;
  const byFinish: Partial<Record<BinderFinish, number>> = {};
  const missing: BinderMissingEntry[] = [];
  for (const entry of binder.entries) {
    const card = getCard(entry.cardId);
    const status = binderEntryPrice(entry, card, prices);
    if (status.kind === 'missing') {
      unpricedCopies += entry.quantity;
      missing.push({
        cardId: entry.cardId,
        name: card?.name ?? entry.nameSnapshot,
        finish: entry.finish,
        quantity: entry.quantity,
        reason: status.reason,
      });
      continue;
    }
    const cents = status.unit.cents * entry.quantity;
    totalCents += cents;
    pricedCopies += entry.quantity;
    byFinish[entry.finish] = (byFinish[entry.finish] ?? 0) + cents;
    if (status.unit.basis === 'low') lowFallbackCopies += entry.quantity;
  }
  return { totalCents, pricedCopies, unpricedCopies, lowFallbackCopies, byFinish, missing };
}
