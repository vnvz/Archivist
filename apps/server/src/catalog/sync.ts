import {
  CATALOG_SNAPSHOT_SCHEMA_VERSION,
  type CatalogCard,
  type CatalogRejectedCard,
  type CatalogSnapshot,
  type DeckRuleset,
  type FormatId,
} from '@ga-deckbuilder/core';
import type { CardSearchPage, GatcgApi } from '@ga-deckbuilder/gatcg-api';

/** Operações da API oficial usadas pela sincronização (facilita dublês em testes). */
export type CatalogSyncApi = Pick<
  GatcgApi,
  'baseUrl' | 'getMeta' | 'getOptions' | 'getDeckRuleset' | 'searchCards'
>;

export interface SyncOptions {
  readonly api: CatalogSyncApi;
  /** Páginas de `/cards/search` buscadas em paralelo. */
  readonly concurrency: number;
  readonly now: () => Date;
  /** Hash do conteúdo; padrão: `Bun.hash` (rápido, não criptográfico). */
  readonly hash?: (content: string) => string;
  readonly signal?: AbortSignal;
}

export class CatalogSyncError extends Error {
  override readonly name = 'CatalogSyncError';
}

const defaultHash = (content: string) => Bun.hash(content).toString(16);

/**
 * Baixa o catálogo completo da API oficial e monta um snapshot.
 *
 * Garantias (senão lança `CatalogSyncError` e nada é substituído):
 * - todas as páginas foram obtidas;
 * - cartas aceitas + rejeitadas = `total_cards` informado pela API;
 * - não há IDs duplicados (paginação consistente).
 */
export async function syncCatalog(options: SyncOptions): Promise<CatalogSnapshot> {
  const { api, concurrency, now, signal } = options;
  const hash = options.hash ?? defaultHash;

  const meta = await api.getMeta(signal);
  const catalogOptions = await api.getOptions(signal);

  const formats = (catalogOptions['gameFormat'] ?? []).map((option) => option.value);
  if (formats.length === 0) {
    throw new CatalogSyncError('A API não informou nenhum formato de jogo (gameFormat).');
  }
  const rulesets: Record<FormatId, DeckRuleset> = {};
  for (const format of formats) {
    rulesets[format] = await api.getDeckRuleset(format, signal);
  }

  const first = await api.searchCards({ page: 1 }, signal);
  const pages: CardSearchPage[] = [first];
  let nextPage = 2;
  const worker = async () => {
    while (nextPage <= first.totalPages) {
      const page = nextPage++;
      pages.push(await api.searchCards({ page }, signal));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));

  const cards: CatalogCard[] = pages.flatMap((page) => page.cards);
  const rejectedCards: CatalogRejectedCard[] = pages.flatMap((page) =>
    page.rejected.map(({ slug, reason }) => ({ slug, reason })),
  );

  if (cards.length + rejectedCards.length !== first.totalCards) {
    throw new CatalogSyncError(
      `Catálogo incompleto: ${cards.length} aceitas + ${rejectedCards.length} rejeitadas ` +
        `≠ ${first.totalCards} informadas pela API.`,
    );
  }
  if (new Set(cards.map((card) => card.id)).size !== cards.length) {
    throw new CatalogSyncError('Catálogo inconsistente: IDs de carta duplicados entre páginas.');
  }

  // Ordem determinística para que o hash só mude quando o conteúdo mudar.
  cards.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id));
  const content = { cards, options: catalogOptions, rulesets, rejectedCards };

  return {
    schemaVersion: CATALOG_SNAPSHOT_SCHEMA_VERSION,
    version: hash(JSON.stringify(content)),
    generatedAt: now().toISOString(),
    source: { baseUrl: api.baseUrl, apiCommit: meta.commit_hash },
    ...content,
  };
}
