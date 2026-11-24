import { describe, expect, it, mock } from 'bun:test';
import { ApiError, type FetchFn } from '@ga-deckbuilder/gatcg-api';
import { FrankfurterClient } from '../src/frankfurter';
import { TcgcsvClient } from '../src/tcgcsv';
import tcgcsvSample from './fixtures/tcgcsv-sample.json';
import frankfurterSample from './fixtures/frankfurter-v2.sample.json';

const UA = 'Archivist/0.5.0';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** Responde pela URL; registra cada chamada. */
function fakeFetch(route: (url: string) => Response) {
  return mock<FetchFn>((url) => Promise.resolve(route(url)));
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('deveria ter falhado');
}

const hvn = (tcgcsvSample as Record<string, { products: unknown; prices: unknown }>)['24070'];

describe('TcgcsvClient', () => {
  it('lê produtos reais: número, raridade e selados sem número', async () => {
    const fetchFn = fakeFetch(() => json(hvn?.products));
    const client = new TcgcsvClient({ userAgent: UA, fetchFn, sleep: () => Promise.resolve() });
    const products = await client.getProducts(24070);
    const beseeched = products.find((p) => p.name.startsWith('Beseeched Fatestone'));
    expect(beseeched).toEqual({
      productId: 622513,
      groupId: 24070,
      name: 'Beseeched Fatestone // Daunting Panda',
      number: '149',
      rarity: 'Super Rare',
    });
    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://tcgcsv.com/tcgplayer/74/24070/products');
  });

  it('lê preços reais (sem `totalItems`), com marketPrice nulo', async () => {
    const fetchFn = fakeFetch(() => json(hvn?.prices));
    const client = new TcgcsvClient({ userAgent: UA, fetchFn, sleep: () => Promise.resolve() });
    const prices = await client.getPrices(24070);
    expect(prices.length).toBeGreaterThan(0);
    expect(prices.every((p) => p.subTypeName === 'Normal' || p.subTypeName === 'Foil')).toBe(true);
  });

  it('envia o User-Agent próprio e espera 100 ms entre requisições', async () => {
    const fetchFn = fakeFetch((url) =>
      url.endsWith('.txt')
        ? new Response('2026-11-23T20:05:58+0000\n')
        : json({ success: true, errors: [], results: [] }),
    );
    const sleep = mock((_ms: number) => Promise.resolve());
    const client = new TcgcsvClient({ userAgent: UA, fetchFn, sleep });
    expect(await client.getLastUpdated()).toBe('2026-11-23T20:05:58+0000');
    await client.getGroups();
    await client.getPrices(1);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    const headers = fetchFn.mock.calls[0]?.[1].headers as Record<string, string>;
    expect(headers['User-Agent']).toBe(UA);
    // Primeira requisição sem espera; as outras duas com 100 ms.
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 100]);
  });

  it('rejeita envelope com success=false ou campo inválido (com o caminho)', async () => {
    const sleep = () => Promise.resolve();
    const failed = new TcgcsvClient({
      userAgent: UA,
      sleep,
      fetchFn: fakeFetch(() => json({ success: false, errors: ['x'], results: [] })),
    });
    expect((await failure(failed.getGroups())).kind).toBe('invalid-response');

    const broken = new TcgcsvClient({
      userAgent: UA,
      sleep,
      fetchFn: fakeFetch(() =>
        json({ success: true, errors: [], results: [{ productId: '1', subTypeName: 'Normal' }] }),
      ),
    });
    const error = await failure(broken.getPrices(24070));
    expect(error.kind).toBe('invalid-response');
    expect(error.message).toContain('results[0].productId');
  });

  it('last-updated inesperado vira invalid-response', async () => {
    const client = new TcgcsvClient({
      userAgent: UA,
      sleep: () => Promise.resolve(),
      fetchFn: fakeFetch(() => new Response('<html>erro</html>')),
    });
    expect((await failure(client.getLastUpdated())).kind).toBe('invalid-response');
  });

  it('erros HTTP chegam tipados (404 sem novas tentativas; 5xx com)', async () => {
    const sleep = () => Promise.resolve();
    const notFound = fakeFetch(() => new Response('', { status: 404 }));
    const a = new TcgcsvClient({ userAgent: UA, sleep, fetchFn: notFound });
    expect((await failure(a.getProducts(1))).kind).toBe('not-found');
    expect(notFound).toHaveBeenCalledTimes(1);

    const down = fakeFetch(() => new Response('', { status: 503 }));
    const b = new TcgcsvClient({ userAgent: UA, sleep, fetchFn: down });
    expect((await failure(b.getProducts(1))).kind).toBe('http');
    expect(down).toHaveBeenCalledTimes(3);
  });
});

describe('FrankfurterClient', () => {
  it('guarda só moedas reais, com a data de cada cotação', async () => {
    const fetchFn = fakeFetch(() => json(frankfurterSample));
    const client = new FrankfurterClient({ userAgent: UA, fetchFn });
    const fx = await client.getUsdRates();
    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://api.frankfurter.dev/v2/rates?base=USD');
    expect(fx.base).toBe('USD');
    expect(Object.keys(fx.rates).sort()).toEqual([
      'AED',
      'ARS',
      'BRL',
      'CLP',
      'EUR',
      'JPY',
      'MXN',
      'PHP',
    ]);
    // Cripto (AAVE, ADA) descartada; a data varia por moeda na resposta real.
    expect(fx.rates['AED']?.date).toBe('2026-11-24');
    expect(fx.rates['BRL']?.date).toBe('2026-11-23');
  });

  it('descarta metais e unidades que não são dinheiro', async () => {
    const fetchFn = fakeFetch(() =>
      json([
        { date: '2026-11-23', base: 'USD', quote: 'XAU', rate: 0.0002779 },
        { date: '2026-11-23', base: 'USD', quote: 'XOF', rate: 597.37 },
      ]),
    );
    const fx = await new FrankfurterClient({ userAgent: UA, fetchFn }).getUsdRates();
    expect(Object.keys(fx.rates)).toEqual(['XOF']);
  });

  it('resposta em formato inesperado ou vazia: invalid-response', async () => {
    const wrong = new FrankfurterClient({
      userAgent: UA,
      fetchFn: fakeFetch(() => json({ rates: { BRL: 5.9 } })),
    });
    expect((await failure(wrong.getUsdRates())).kind).toBe('invalid-response');
    const empty = new FrankfurterClient({ userAgent: UA, fetchFn: fakeFetch(() => json([])) });
    expect((await failure(empty.getUsdRates())).kind).toBe('invalid-response');
  });
});
