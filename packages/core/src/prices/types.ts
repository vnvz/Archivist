import type { EditionId } from '../domain/card';

/**
 * Preços do TCGplayer por edição (Fase 17, docs/PRICES.md). O servidor/build
 * monta o snapshot a partir do TCGCSV (espelho diário dos dados do TCGplayer)
 * e o frontend o consome e guarda em cache, como o catálogo.
 */

/** Produto do TCGplayer, só com os campos usados no casamento (TCGCSV `/products`). */
export interface TcgProduct {
  readonly productId: number;
  readonly groupId: number;
  readonly name: string;
  /** `extendedData.Number` (ex.: `001`, `048A`); `null` em produtos selados. */
  readonly number: string | null;
  /** `extendedData.Rarity` (ex.: `Common`, `Collector Promo`). */
  readonly rarity: string | null;
}

/** Linha de preço do TCGplayer em USD (TCGCSV `/prices`); a chave é `productId` + `subTypeName`. */
export interface TcgPrice {
  readonly productId: number;
  /** Em Grand Archive: `Normal` ou `Foil`. */
  readonly subTypeName: string;
  readonly marketPrice: number | null;
  readonly lowPrice: number | null;
}

/** Grupo (set) do TCGplayer (TCGCSV `/groups`). */
export interface TcgGroup {
  readonly groupId: number;
  readonly name: string;
}

/** Preço de um acabamento, em USD. `market` é nulo em produtos sem vendas recentes. */
export interface PriceRow {
  readonly market: number | null;
  readonly low: number | null;
}

/**
 * Variante Curio Foil de uma edição (spec 12 §7.1): produto **separado** no TCGplayer
 * (`Nome (Curio Foil)` ou `Nome (Interference Curio Foil)`), no mesmo grupo, número e
 * nome da impressão comum. Todo padrão Curio é o acabamento `curio-foil` do binder.
 */
export interface CurioPrice {
  readonly productId: number;
  /** Nome do produto no TCGplayer, sem tratar. */
  readonly productName: string;
  /** Linha `Foil` do produto (ou a única linha, se o TCGplayer a rotulou `Normal`). Ausente: sem anúncios. */
  readonly row?: PriceRow;
}

export interface EditionPrice {
  readonly productId: number;
  /** Nome do produto no TCGplayer, sem tratar (Fase 27: Mass Entry e CSV; desde o esquema 2). */
  readonly productName?: string;
  /** Grupo (set) do TCGplayer de onde veio o produto (Fase 27: links por coleção; desde o esquema 2). */
  readonly groupId?: number;
  /** Ausentes os dois: produto encontrado, mas sem anúncios ("sem preço"). */
  readonly normal?: PriceRow;
  readonly foil?: PriceRow;
  /** Variante Curio Foil, quando o TCGplayer tem uma para esta edição (desde o esquema 2). */
  readonly curio?: CurioPrice;
  /**
   * `shared-printing`: o TCGplayer não separa esta edição de outra do GA
   * (1ª edição e unlimited no mesmo produto), então o preço vale para as duas.
   */
  readonly note?: 'shared-printing';
}

/** Por que uma edição do GA ficou sem produto no TCGplayer. */
export type UnmatchedReason =
  /** Prefixo do set ausente da tabela (set novo do GA ainda não mapeado). */
  | 'unmapped-set'
  /** Confirmado que o set não existe no TCGplayer. */
  | 'no-tcgplayer-set'
  /** Nenhum produto com o mesmo número de colecionador nos grupos do set. */
  | 'no-number-match'
  /** Número igual, mas nome diferente: nunca mostramos o preço de outra carta. */
  | 'name-mismatch'
  /** Mais de um produto possível (ou nenhum com a raridade certa). */
  | 'ambiguous';

export const UNMATCHED_REASONS: readonly UnmatchedReason[] = [
  'unmapped-set',
  'no-tcgplayer-set',
  'no-number-match',
  'name-mismatch',
  'ambiguous',
];

/** Uma taxa de câmbio a partir de 1 USD, com a data da cotação (varia por moeda). */
export interface FxRate {
  readonly rate: number;
  readonly date: string;
}

export interface FxRates {
  readonly base: 'USD';
  readonly provider: 'frankfurter';
  /** Código ISO 4217 → taxa. Só moedas reconhecidas por `Intl` (sem cripto). */
  readonly rates: Readonly<Record<string, FxRate>>;
}

/**
 * Histórico:
 * - 1: modelo inicial (Fase 17, 2026-11-23).
 * - 2: `productName`, `groupId` e `curio` por edição (2026-12-03; spec 12 §7.1 e a parte de
 *   snapshot da Fase 27, numa só subida). Caches e snapshots anteriores são descartados e
 *   baixados de novo.
 */
export const PRICE_SNAPSHOT_SCHEMA_VERSION = 2;

export interface PriceSnapshot {
  readonly schemaVersion: typeof PRICE_SNAPSHOT_SCHEMA_VERSION;
  /** Hash do conteúdo; só muda quando preços, casamento ou câmbio mudam. */
  readonly version: string;
  /** Data/hora (ISO 8601) em que o snapshot foi montado. */
  readonly generatedAt: string;
  readonly source: {
    /** `https://tcgcsv.com/last-updated.txt` no momento da sincronização. */
    readonly tcgcsvUpdatedAt: string | null;
    /** Versão do catálogo usada no casamento. */
    readonly catalogVersion: string;
  };
  readonly currency: 'USD';
  readonly editions: Readonly<Record<EditionId, EditionPrice>>;
  /** Edições verificadas e não encontradas (diferencia de "preço não carregado"). */
  readonly unmatched: Readonly<Record<EditionId, UnmatchedReason>>;
  /** `null` quando o câmbio não pôde ser obtido: os preços seguem em USD. */
  readonly fx: FxRates | null;
}

/** Resumo leve, usado para decidir se o cache local está atualizado. */
export interface PriceMeta {
  readonly schemaVersion: typeof PRICE_SNAPSHOT_SCHEMA_VERSION;
  readonly version: string;
  readonly generatedAt: string;
  readonly tcgcsvUpdatedAt: string | null;
  readonly editionCount: number;
  readonly unmatchedCount: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isNullableString = (value: unknown) => value === null || typeof value === 'string';

/** Verificação estrutural mínima (lido de disco, cache ou rede). Outro esquema é rejeitado. */
export function isPriceSnapshot(value: unknown): value is PriceSnapshot {
  if (!isObject(value)) return false;
  const source = value['source'];
  return (
    value['schemaVersion'] === PRICE_SNAPSHOT_SCHEMA_VERSION &&
    typeof value['version'] === 'string' &&
    typeof value['generatedAt'] === 'string' &&
    value['currency'] === 'USD' &&
    isObject(source) &&
    isNullableString(source['tcgcsvUpdatedAt']) &&
    typeof source['catalogVersion'] === 'string' &&
    isObject(value['editions']) &&
    isObject(value['unmatched']) &&
    (value['fx'] === null || (isObject(value['fx']) && isObject(value['fx']['rates'])))
  );
}

export function isPriceMeta(value: unknown): value is PriceMeta {
  if (!isObject(value)) return false;
  return (
    value['schemaVersion'] === PRICE_SNAPSHOT_SCHEMA_VERSION &&
    typeof value['version'] === 'string' &&
    typeof value['generatedAt'] === 'string' &&
    isNullableString(value['tcgcsvUpdatedAt']) &&
    typeof value['editionCount'] === 'number' &&
    typeof value['unmatchedCount'] === 'number'
  );
}

export function toPriceMeta(snapshot: PriceSnapshot): PriceMeta {
  return {
    schemaVersion: snapshot.schemaVersion,
    version: snapshot.version,
    generatedAt: snapshot.generatedAt,
    tcgcsvUpdatedAt: snapshot.source.tcgcsvUpdatedAt,
    editionCount: Object.keys(snapshot.editions).length,
    unmatchedCount: Object.keys(snapshot.unmatched).length,
  };
}

/** Link do produto no TCGplayer (`url` do TCGCSV sempre começa assim; verificado em 2026-11-23). */
export function tcgplayerProductUrl(productId: number): string {
  return `https://www.tcgplayer.com/product/${productId}`;
}
