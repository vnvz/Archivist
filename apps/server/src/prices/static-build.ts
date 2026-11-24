import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  isCatalogSnapshot,
  isPriceSnapshot,
  toPriceMeta,
  type CatalogSnapshot,
  type PriceSnapshot,
} from '@ga-deckbuilder/core';
import {
  buildPriceSnapshot,
  describe,
  fetchFx,
  fetchPriceSource,
  summarizeReport,
  type FxSource,
  type TcgcsvSource,
} from './sync';

/**
 * Preços como arquivos estáticos, para a publicação sem servidor (Vercel). O
 * `vercel.json` reescreve `/api/prices` e `/api/prices/meta` para eles.
 *
 * Preço é informação acessória: **nunca falha o build**. Se o TCGCSV falhar,
 * usa o snapshot do deploy anterior (até `FALLBACK_MAX_AGE_MS`); sem ele, não
 * grava nada e `/api/prices` dá 404 (a interface diz "preços indisponíveis").
 */
export const STATIC_PRICE_FILES = {
  snapshot: 'prices/snapshot.json',
  meta: 'prices/meta.json',
} as const;

export const DEFAULT_PRICES_FALLBACK_URL = 'https://archivist-ga.vercel.app/api/prices';
export const FALLBACK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export async function writeStaticPrices(snapshot: PriceSnapshot, outDir: string): Promise<void> {
  if (!isPriceSnapshot(snapshot)) throw new Error('Snapshot de preços inválido; nada foi gravado.');
  await mkdir(join(outDir, 'prices'), { recursive: true });
  await Bun.write(join(outDir, STATIC_PRICE_FILES.snapshot), JSON.stringify(snapshot));
  await Bun.write(join(outDir, STATIC_PRICE_FILES.meta), JSON.stringify(toPriceMeta(snapshot)));
}

export interface StaticPricesOptions {
  readonly outDir: string;
  readonly tcgcsv: TcgcsvSource;
  readonly fx: FxSource;
  /** Busca o snapshot publicado anteriormente; `null` = sem reserva. */
  readonly fetchFallback: (() => Promise<unknown>) | null;
  readonly now: () => Date;
  readonly log: { info(message: string): void; warn(message: string): void };
}

export type StaticPricesOutcome = 'fresh' | 'fallback' | 'none';

export async function buildStaticPrices(
  options: StaticPricesOptions,
): Promise<StaticPricesOutcome> {
  const { outDir, log, now } = options;
  try {
    const catalog = await readCatalog(outDir);
    const source = await fetchPriceSource(options.tcgcsv);
    const fx = await fetchFx(options.fx, (message) => log.warn(message));
    const { snapshot, report } = buildPriceSnapshot({ catalog, source, fx, now });
    await writeStaticPrices(snapshot, outDir);
    for (const line of summarizeReport(report, source)) log.info(line);
    log.info(
      `versão ${snapshot.version}, TCGCSV de ${source.tcgcsvUpdatedAt}, ` +
        `${fx ? Object.keys(fx.rates).length : 0} moedas → ${outDir}/${STATIC_PRICE_FILES.snapshot}`,
    );
    return 'fresh';
  } catch (error) {
    log.warn(`falha ao montar os preços: ${describe(error)}`);
  }

  if (!options.fetchFallback) {
    log.warn('sem reserva configurada: o site fica sem preços até o próximo build.');
    return 'none';
  }
  try {
    const previous = await options.fetchFallback();
    if (!isPriceSnapshot(previous)) throw new Error('resposta não é um snapshot de preços válido');
    const age = now().getTime() - Date.parse(previous.generatedAt);
    if (!(age >= 0 && age < FALLBACK_MAX_AGE_MS)) {
      throw new Error(`snapshot anterior velho demais (${previous.generatedAt})`);
    }
    await writeStaticPrices(previous, outDir);
    log.warn(`usando os preços do deploy anterior (${previous.generatedAt}).`);
    return 'fallback';
  } catch (error) {
    log.warn(
      `reserva indisponível (${describe(error)}): o site fica sem preços até o próximo build.`,
    );
    return 'none';
  }
}

async function readCatalog(outDir: string): Promise<CatalogSnapshot> {
  const data: unknown = await Bun.file(join(outDir, 'catalog', 'snapshot.json')).json();
  if (!isCatalogSnapshot(data)) throw new Error('catálogo do build ausente ou inválido');
  return data;
}

/** Baixa o snapshot publicado em `url` (ex.: o deploy anterior). */
export function fallbackFetcher(url: string, timeoutMs = 30_000): () => Promise<unknown> {
  return async () => {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as unknown;
  };
}
