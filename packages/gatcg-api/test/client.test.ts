import { describe, expect, it, mock } from 'bun:test';
import { GatcgApi } from '../src/client';
import { ApiError } from '../src/errors';
import type { FetchFn } from '../src/http';
import cardsFixture from './fixtures/cards.sample.json';
import rulesetsFixture from './fixtures/decklist-rulesets.json';

const BASE = 'https://api.gatcg.com';

function apiReturning(body: unknown, status = 200) {
  const fetchFn = mock<FetchFn>(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
  const api = new GatcgApi({ fetchFn, sleep: () => Promise.resolve(), retries: 0 });
  const requestedUrl = () => String(fetchFn.mock.calls[0]?.[0]);
  return { api, fetchFn, requestedUrl };
}

describe('GatcgApi', () => {
  it('searchCards envia os parâmetros documentados e page_size padrão 50', async () => {
    const { api, requestedUrl } = apiReturning({
      data: [cardsFixture[0]],
      has_more: false,
      order: 'ASC',
      page: 1,
      page_size: 50,
      paginated_cards_count: 1,
      sort: 'name',
      total_cards: 1,
      total_pages: 1,
    });
    const page = await api.searchCards({ name: 'spirit', type: ['CHAMPION'], sort: 'name' });
    expect(page.cards[0]?.name).toBe('Spirit of Fire');
    const url = new URL(requestedUrl());
    expect(url.origin + url.pathname).toBe(`${BASE}/cards/search`);
    expect(url.searchParams.get('name')).toBe('spirit');
    expect(url.searchParams.getAll('type')).toEqual(['CHAMPION']);
    expect(url.searchParams.get('page_size')).toBe('50');
  });

  it('searchCards recusa page_size acima do limite documentado', async () => {
    const { api, fetchFn } = apiReturning({});
    await expect(api.searchCards({ page_size: 51 })).rejects.toThrow(RangeError);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('converte formato inesperado em ApiError invalid-response', async () => {
    const { api } = apiReturning({ unexpected: true });
    try {
      await api.getMeta();
      throw new Error('deveria falhar');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).kind).toBe('invalid-response');
    }
  });

  it('getCardBySlug propaga not-found', async () => {
    const { api, requestedUrl } = apiReturning({ error: 'Not found' }, 404);
    try {
      await api.getCardBySlug('nao-existe');
      throw new Error('deveria falhar');
    } catch (error) {
      expect((error as ApiError).kind).toBe('not-found');
    }
    expect(requestedUrl()).toBe(`${BASE}/cards/nao-existe`);
  });

  it('getDeckRuleset consulta o validador oficial com o formato', async () => {
    const { api, requestedUrl } = apiReturning(rulesetsFixture.STANDARD);
    const ruleset = await api.getDeckRuleset('STANDARD');
    expect(ruleset.metadata.format).toBe('STANDARD');
    expect(requestedUrl()).toBe(`${BASE}/omnidex/decklist-validator?format=STANDARD`);
  });

  it('imageUrl monta a URL absoluta a partir do caminho da API', () => {
    expect(new GatcgApi().imageUrl('/cards/images/eslfpwkkbb.jpg')).toBe(
      `${BASE}/cards/images/eslfpwkkbb.jpg`,
    );
  });
});
