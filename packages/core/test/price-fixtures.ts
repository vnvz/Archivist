import type { CatalogCard } from '../src/domain/card';
import type { TcgPrice, TcgProduct } from '../src/prices/types';
import tcgcsv from '../../prices-api/test/fixtures/tcgcsv-sample.json';
import cards from './fixtures/price-cards.json';
import options from './fixtures/options.sample.json';

/**
 * Respostas reais do TCGCSV (reduzidas; ver packages/prices-api/test/fixtures/README.md)
 * convertidas para os tipos do núcleo, só com os campos usados no casamento.
 */
interface RawProduct {
  productId: number;
  groupId: number;
  name: string;
  extendedData?: { name: string; value: string }[];
}
interface RawPrice {
  productId: number;
  subTypeName: string;
  marketPrice: number | null;
  lowPrice: number | null;
}
type RawGroups = Record<
  string,
  { products: { results: RawProduct[] }; prices: { results: RawPrice[] } }
>;

const groups = tcgcsv as unknown as RawGroups;
const ext = (p: RawProduct, key: string) =>
  p.extendedData?.find((e) => e.name === key)?.value ?? null;

export const priceCards = cards as unknown as CatalogCard[];
export const rarityOptions = options.rarity;
export const tcgProducts: TcgProduct[] = Object.values(groups).flatMap((g) =>
  g.products.results.map((p) => ({
    productId: p.productId,
    groupId: p.groupId,
    name: p.name,
    number: ext(p, 'Number'),
    rarity: ext(p, 'Rarity'),
  })),
);
export const tcgPrices: TcgPrice[] = Object.values(groups).flatMap((g) =>
  g.prices.results.map((r) => ({
    productId: r.productId,
    subTypeName: r.subTypeName,
    marketPrice: r.marketPrice,
    lowPrice: r.lowPrice,
  })),
);

export function cardNamed(name: string): CatalogCard {
  const card = priceCards.find((c) => c.name === name);
  if (!card) throw new Error(`Carta ausente da fixture: ${name}`);
  return card;
}
