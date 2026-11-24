import { describe, expect, it, mock } from 'bun:test';
import { ApiError } from '../src/errors';
import { HttpClient, buildUrl, type FetchFn } from '../src/http';

const BASE = 'https://api.example.test';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function client(fetchFn: FetchFn, overrides: Partial<{ retries: number; timeoutMs: number }> = {}) {
  const sleep = mock((_ms: number) => Promise.resolve());
  const http = new HttpClient({
    baseUrl: BASE,
    timeoutMs: overrides.timeoutMs ?? 1_000,
    retries: overrides.retries ?? 2,
    retryBaseDelayMs: 100,
    fetchFn,
    sleep,
  });
  return { http, sleep };
}

async function catchError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('A promessa deveria ter falhado');
}

describe('buildUrl', () => {
  it('repete parâmetros de lista e omite valores vazios', () => {
    const url = buildUrl(BASE, '/cards/search', {
      type: ['ACTION', 'ALLY'],
      name: 'Lorraine, Wandering Warrior',
      page: 2,
      element: undefined,
      slug: null,
    });
    expect(url).toBe(
      `${BASE}/cards/search?type=ACTION&type=ALLY&name=Lorraine%2C+Wandering+Warrior&page=2`,
    );
  });
});

describe('HttpClient.requestJson', () => {
  it('retorna o JSON em caso de sucesso', async () => {
    const fetchFn = mock(() => Promise.resolve(jsonResponse({ ok: true })));
    const { http } = client(fetchFn);
    expect(await http.requestJson('/')).toEqual({ ok: true });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('mapeia 404 para not-found sem novas tentativas', async () => {
    const fetchFn = mock(() => Promise.resolve(jsonResponse({ error: 'Not found' }, 404)));
    const { http, sleep } = client(fetchFn);
    const error = await catchError(http.requestJson('/cards/nada'));
    expect(error.kind).toBe('not-found');
    expect(error.status).toBe(404);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('tenta novamente em 5xx com backoff exponencial e então obtém sucesso', async () => {
    let calls = 0;
    const fetchFn = mock(() => {
      calls++;
      return Promise.resolve(calls < 3 ? jsonResponse({}, 503) : jsonResponse({ ok: 1 }));
    });
    const { http, sleep } = client(fetchFn);
    expect(await http.requestJson('/')).toEqual({ ok: 1 });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([100, 200]);
  });

  it('desiste após esgotar as tentativas em 429', async () => {
    const fetchFn = mock(() => Promise.resolve(jsonResponse({}, 429)));
    const { http } = client(fetchFn, { retries: 1 });
    const error = await catchError(http.requestJson('/'));
    expect(error.kind).toBe('rate-limited');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('classifica falhas de rede e tenta novamente', async () => {
    const fetchFn = mock(() => Promise.reject(new TypeError('Failed to fetch')));
    const { http } = client(fetchFn, { retries: 2 });
    const error = await catchError(http.requestJson('/'));
    expect(error.kind).toBe('network');
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('rejeita corpo que não é JSON como invalid-response', async () => {
    const fetchFn = mock(() => Promise.resolve(new Response('<html>', { status: 200 })));
    const { http } = client(fetchFn);
    const error = await catchError(http.requestJson('/'));
    expect(error.kind).toBe('invalid-response');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('aplica timeout e reporta kind=timeout', async () => {
    const fetchFn: FetchFn = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      });
    const { http } = client(fetchFn, { timeoutMs: 20, retries: 0 });
    const error = await catchError(http.requestJson('/'));
    expect(error.kind).toBe('timeout');
  });

  it('respeita cancelamento pelo chamador sem novas tentativas', async () => {
    const controller = new AbortController();
    const fetchFn = mock<FetchFn>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
          controller.abort();
        }),
    );
    const { http } = client(fetchFn);
    const error = await catchError(http.requestJson('/', { signal: controller.signal }));
    expect(error.kind).toBe('aborted');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('não repete requisições POST', async () => {
    const fetchFn = mock(() => Promise.resolve(jsonResponse({}, 500)));
    const { http } = client(fetchFn);
    const error = await catchError(http.requestJson('/x', { method: 'POST', body: { a: 1 } }));
    expect(error.kind).toBe('http');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe('HttpClient: cabeçalhos extras e texto', () => {
  it('envia os cabeçalhos configurados sem perder o Accept', async () => {
    const fetchFn = mock((_url: string, _init: RequestInit) => Promise.resolve(jsonResponse({})));
    const http = new HttpClient({
      baseUrl: BASE,
      timeoutMs: 1_000,
      retries: 0,
      retryBaseDelayMs: 100,
      fetchFn,
      headers: { 'User-Agent': 'Archivist/0.5.0' },
    });
    await http.requestJson('/');
    const headers = fetchFn.mock.calls[0]?.[1].headers as Record<string, string>;
    expect(headers['User-Agent']).toBe('Archivist/0.5.0');
    expect(headers['Accept']).toBe('application/json');
  });

  it('requestText devolve o corpo sem interpretar como JSON', async () => {
    const fetchFn = mock(() => Promise.resolve(new Response('2026-11-23T20:05:58+0000\n')));
    const { http } = client(fetchFn);
    expect(await http.requestText('/last-updated.txt')).toBe('2026-11-23T20:05:58+0000\n');
  });
});
