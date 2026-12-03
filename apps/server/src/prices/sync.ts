import {
  GA_SET_TO_TCGPLAYER_GROUPS,
  matchEditions,
  PRICE_SNAPSHOT_SCHEMA_VERSION,
  type CatalogSnapshot,
  type FxRates,
  type PriceMatchReport,
  type PriceSnapshot,
  type TcgGroup,
  type TcgPrice,
  type TcgProduct,
} from '@ga-deckbuilder/core';
import type { FrankfurterClient, TcgcsvClient } from '@ga-deckbuilder/prices-api';
import webPackage from '../../../web/package.json';

/** User-Agent pedido pelo TCGCSV: `NomeDoApp/versão` (versão do site). */
export const PRICES_USER_AGENT = `Archivist/${webPackage.version}`;

/** Dados brutos do TCGCSV, guardados em memória para refazer o casamento sem nova busca. */
export interface PriceSource {
  readonly tcgcsvUpdatedAt: string | null;
  readonly groups: readonly TcgGroup[];
  readonly products: readonly TcgProduct[];
  readonly prices: readonly TcgPrice[];
  /** Grupos da tabela que o TCGCSV não listou (não foram buscados). */
  readonly missingGroups: readonly number[];
}

export type TcgcsvSource = Pick<
  TcgcsvClient,
  'getLastUpdated' | 'getGroups' | 'getProducts' | 'getPrices'
>;
export type FxSource = Pick<FrankfurterClient, 'getUsdRates'>;

/**
 * Busca no TCGCSV todos os grupos listados em `/groups` (os da tabela e os
 * novos, para a inferência de sets novos e o relatório): ~115 requisições,
 * uma a cada 100 ms (o cliente espaça). Grupos da tabela que o TCGCSV não
 * lista vão para `missingGroups`.
 */
export async function fetchPriceSource(
  client: TcgcsvSource,
  setMap: Readonly<Record<string, readonly number[]>> = GA_SET_TO_TCGPLAYER_GROUPS,
): Promise<PriceSource> {
  const tcgcsvUpdatedAt = await client.getLastUpdated();
  const groups = await client.getGroups();
  const listed = [...new Set(groups.map((g) => g.groupId))].sort((a, b) => a - b);
  const listedSet = new Set(listed);
  const missingGroups = [...new Set(Object.values(setMap).flat())]
    .filter((groupId) => !listedSet.has(groupId))
    .sort((a, b) => a - b);
  const products: TcgProduct[] = [];
  const prices: TcgPrice[] = [];
  for (const groupId of listed) {
    products.push(...(await client.getProducts(groupId)));
    prices.push(...(await client.getPrices(groupId)));
  }
  return { tcgcsvUpdatedAt, groups, products, prices, missingGroups };
}

/** Câmbio opcional: falha vira `null` (os preços seguem em USD). */
export async function fetchFx(
  client: FxSource,
  warn: (message: string) => void,
): Promise<FxRates | null> {
  try {
    return await client.getUsdRates();
  } catch (error) {
    warn(`câmbio indisponível, preços só em USD: ${describe(error)}`);
    return null;
  }
}

export interface BuildPriceSnapshotInput {
  readonly catalog: CatalogSnapshot;
  readonly source: PriceSource;
  readonly fx: FxRates | null;
  readonly now: () => Date;
  /** Padrão: `Bun.hash` (rápido, não criptográfico), como no catálogo. */
  readonly hash?: (content: string) => string;
}

const defaultHash = (content: string) => Bun.hash(content).toString(16);

/** Casa as edições do catálogo com os produtos e monta o snapshot servido em `/api/prices`. */
export function buildPriceSnapshot(input: BuildPriceSnapshotInput): {
  snapshot: PriceSnapshot;
  report: PriceMatchReport;
} {
  const { catalog, source, fx } = input;
  const match = matchEditions({
    cards: catalog.cards,
    rarityOptions: catalog.options['rarity'] ?? [],
    products: source.products,
    prices: source.prices,
    groups: source.groups,
  });
  const content = {
    tcgcsvUpdatedAt: source.tcgcsvUpdatedAt,
    catalogVersion: catalog.version,
    editions: match.editions,
    unmatched: match.unmatched,
    fx,
  };
  const snapshot: PriceSnapshot = {
    schemaVersion: PRICE_SNAPSHOT_SCHEMA_VERSION,
    version: (input.hash ?? defaultHash)(JSON.stringify(content)),
    generatedAt: input.now().toISOString(),
    source: { tcgcsvUpdatedAt: source.tcgcsvUpdatedAt, catalogVersion: catalog.version },
    currency: 'USD',
    editions: match.editions,
    unmatched: match.unmatched,
    fx,
  };
  return { snapshot, report: match.report };
}

/** Resumo do relatório de casamento para o log do build/servidor. */
export function summarizeReport(report: PriceMatchReport, source?: PriceSource): string[] {
  const { counts, totalEditions } = report;
  const found = counts.matched + counts['no-price'];
  const pct = (n: number) => (totalEditions ? ((n / totalEditions) * 100).toFixed(1) : '0');
  const lines = [
    `${counts.matched}/${totalEditions} edições com preço (${pct(counts.matched)}%), ` +
      `${counts['no-price']} encontradas sem anúncios, ${totalEditions - found} não encontradas ` +
      `(set sem mapa: ${counts['unmapped-set']}, sem set no TCGplayer: ${counts['no-tcgplayer-set']}, ` +
      `número: ${counts['no-number-match']}, nome: ${counts['name-mismatch']}, ambíguas: ${counts.ambiguous}).`,
  ];
  lines.push(
    `Curio Foil: ${report.curio.attached} variantes ligadas a edições (${report.curio.priced} com preço), ` +
      `${report.curio.unattached.length} sem edição correspondente.`,
  );
  for (const curio of report.curio.unattached.slice(0, 20)) {
    lines.push(
      `AVISO: Curio sem edição (${curio.reason}): ${curio.name} #${curio.number ?? '?'} ` +
        `(produto ${curio.productId}, grupo ${curio.groupId}).`,
    );
  }
  for (const set of report.inferredSets) {
    lines.push(
      `AVISO: set novo inferido, confirme e copie para set-map.ts: '${set.prefix}': ` +
        `[${set.groupIds.join(', ')}] (${set.matched}/${set.total} edições casaram; ` +
        `${set.basis === 'first-edition' ? 'grupos do set base' : 'grupo sem uso na tabela'}).`,
    );
  }
  if (report.unmappedPrefixes.length > 0) {
    lines.push(`AVISO: sets do GA sem mapa: ${report.unmappedPrefixes.join(', ')}.`);
  }
  if (report.unusedGroups.length > 0) {
    lines.push(
      `Grupos do TCGplayer sem uso: ${report.unusedGroups.map((g) => `${g.groupId} (${g.name})`).join('; ')}.`,
    );
  }
  if (source && source.missingGroups.length > 0) {
    lines.push(`AVISO: grupos da tabela ausentes do TCGCSV: ${source.missingGroups.join(', ')}.`);
  }
  return lines;
}

export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
