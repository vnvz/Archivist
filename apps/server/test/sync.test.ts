import { describe, expect, it } from 'bun:test';
import type { CatalogCard } from '@ga-deckbuilder/core';
import type { CardSearchPage } from '@ga-deckbuilder/gatcg-api';
import { CatalogSyncError, syncCatalog, type CatalogSyncApi } from '../src/catalog/sync';
import { realCards, realRulesets } from './helpers';

const NOW = new Date('2026-11-13T12:00:00.000Z');

/** API falsa que serve as cartas reais das fixtures em páginas de `pageSize`. */
function fakeApi(
  cards: CatalogCard[],
  pageSize: number,
  tweak: (page: CardSearchPage) => CardSearchPage = (p) => p,
): CatalogSyncApi & { requestedPages: number[] } {
  const totalPages = Math.max(1, Math.ceil(cards.length / pageSize));
  const requestedPages: number[] = [];
  return {
    baseUrl: 'https://api.gatcg.com',
    requestedPages,
    getMeta: () =>
      Promise.resolve({
        message: 'Grand Archive TCG API server.',
        db: 'production-live',
        commit_hash: 'b6c9f03d9928de8601b6b0ad8dde8f28349c0bdc',
        deploy_hash: 'dpl_4nr5ZduBpyv6c25WZSgkVxykzHCa',
        request_received: 1794545925,
      }),
    getOptions: () =>
      Promise.resolve({
        gameFormat: [
          { text: 'Standard', value: 'STANDARD' },
          { text: 'Draft', value: 'DRAFT' },
          { text: 'Pantheon', value: 'PANTHEON' },
        ],
      }),
    getDeckRuleset: (format: string) =>
      Promise.resolve(realRulesets[format as keyof typeof realRulesets]),
    searchCards: (params = {}) => {
      const page = params.page ?? 1;
      requestedPages.push(page);
      const slice = cards.slice((page - 1) * pageSize, page * pageSize);
      return Promise.resolve(
        tweak({
          cards: slice,
          rejected: [],
          page,
          pageSize,
          totalCards: cards.length,
          totalPages,
          hasMore: page < totalPages,
        }),
      );
    },
  };
}

const hash = (content: string) => String(content.length);

describe('syncCatalog', () => {
  it('busca todas as páginas e monta o snapshot', async () => {
    const api = fakeApi(realCards, 1);
    const snapshot = await syncCatalog({ api, concurrency: 2, now: () => NOW, hash });

    expect(api.requestedPages.sort()).toEqual([1, 2, 3, 4]);
    expect(snapshot.cards).toHaveLength(realCards.length);
    expect(Object.keys(snapshot.rulesets)).toEqual(['STANDARD', 'DRAFT', 'PANTHEON']);
    expect(snapshot.generatedAt).toBe(NOW.toISOString());
    expect(snapshot.source).toEqual({
      baseUrl: 'https://api.gatcg.com',
      apiCommit: 'b6c9f03d9928de8601b6b0ad8dde8f28349c0bdc',
    });
    expect(snapshot.rejectedCards).toEqual([]);
  });

  it('ordena as cartas de forma determinística (versão estável)', async () => {
    const a = await syncCatalog({ api: fakeApi(realCards, 1), concurrency: 4, now: () => NOW });
    const reversed = [...realCards].reverse();
    const b = await syncCatalog({ api: fakeApi(reversed, 3), concurrency: 1, now: () => NOW });
    expect(a.cards.map((c) => c.name)).toEqual([
      'Fabled Azurite Fatestone',
      'Lost in Thought',
      'Slime Eruption',
      'Spirit of Fire',
    ]);
    expect(a.version).toBe(b.version);
  });

  it('mantém registro de cartas rejeitadas pela validação', async () => {
    const api = fakeApi(realCards.slice(0, 3), 10, (page) => ({
      ...page,
      totalCards: 4,
      rejected: [{ index: 3, slug: 'lost-in-thought', reason: 'search.data[3].cost: inválido' }],
    }));
    const snapshot = await syncCatalog({ api, concurrency: 1, now: () => NOW, hash });
    expect(snapshot.rejectedCards).toEqual([
      { slug: 'lost-in-thought', reason: 'search.data[3].cost: inválido' },
    ]);
  });

  it('falha se a contagem não bater com total_cards', async () => {
    const api = fakeApi(realCards, 2, (page) => ({ ...page, cards: page.cards.slice(0, 1) }));
    await expect(syncCatalog({ api, concurrency: 1, now: () => NOW, hash })).rejects.toThrow(
      CatalogSyncError,
    );
  });

  it('falha se houver IDs duplicados entre páginas', async () => {
    const duplicated = [realCards[0], realCards[0]] as CatalogCard[];
    const api = fakeApi(duplicated, 1);
    await expect(syncCatalog({ api, concurrency: 1, now: () => NOW, hash })).rejects.toThrow(
      'duplicados',
    );
  });

  it('falha se a API não informar formatos', async () => {
    const api = { ...fakeApi(realCards, 2), getOptions: () => Promise.resolve({}) };
    await expect(syncCatalog({ api, concurrency: 1, now: () => NOW, hash })).rejects.toThrow(
      'gameFormat',
    );
  });
});
