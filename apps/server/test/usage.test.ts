import { describe, expect, it } from 'bun:test';
import { USAGE_BODY_MAX_BYTES } from '../../../packages/core/src/usage/usage';
import { createSupabaseUsageStore } from '../src/usage/destinations';
import {
  handleUsage,
  type UsageBatch,
  type UsageDeps,
  type UsageStore,
} from '../src/usage/handler';

const SALT = 'sal-de-teste-com-mais-de-16-caracteres';

function recordingStore(outcome: 'ok' | 'rate-limited' = 'ok') {
  const batches: UsageBatch[] = [];
  const store: UsageStore = {
    record: (batch) => {
      batches.push(batch);
      return Promise.resolve(outcome);
    },
  };
  return { store, batches };
}

const body = (events: unknown) => JSON.stringify({ events });
const valid = body([
  { event: 'page_view', dim: 'decks' },
  { event: 'feature', dim: 'export-image' },
]);

function post(text: string, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/usage', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: text,
  });
}

function deps(store: UsageStore | null, now = '2026-11-28T12:00:00Z'): UsageDeps {
  return { store, salt: SALT, now: () => new Date(now) };
}

describe('POST /api/usage', () => {
  it('204 e entrega os eventos validados ao destino', async () => {
    const { store, batches } = recordingStore();
    const response = await handleUsage(post(valid), deps(store), '203.0.113.7');
    expect(response.status).toBe(204);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.events).toEqual([
      { event: 'page_view', dim: 'decks' },
      { event: 'feature', dim: 'export-image' },
    ]);
  });

  it('nunca entrega o IP: só códigos (HMAC) para o limite e para o visitante do dia', async () => {
    const { store, batches } = recordingStore();
    await handleUsage(
      post(valid, { 'user-agent': 'Mozilla/5.0 Teste' }),
      deps(store),
      '203.0.113.7',
    );
    const batch = batches[0]!;
    expect(batch.origin).toMatch(/^[0-9a-f]{64}$/);
    expect(batch.visitor).toMatch(/^[0-9a-f]{64}$/);
    expect(batch.origin).not.toBe(batch.visitor);
    expect(JSON.stringify(batch)).not.toContain('203.0.113.7');
  });

  it('o código de visitante muda de um dia para o outro e é estável dentro do dia', async () => {
    const run = async (now: string, ip: string) => {
      const { store, batches } = recordingStore();
      await handleUsage(post(valid), deps(store, now), ip);
      return batches[0]!.visitor;
    };
    const monday = await run('2026-11-28T08:00:00Z', '203.0.113.7');
    expect(await run('2026-11-28T23:00:00Z', '203.0.113.7')).toBe(monday);
    expect(await run('2026-11-29T08:00:00Z', '203.0.113.7')).not.toBe(monday);
    expect(await run('2026-11-28T08:00:00Z', '198.51.100.9')).not.toBe(monday);
  });

  it('respeita Do Not Track e Global Privacy Control: 204 sem gravar nada', async () => {
    const { store, batches } = recordingStore();
    expect((await handleUsage(post(valid, { dnt: '1' }), deps(store), 'x')).status).toBe(204);
    expect((await handleUsage(post(valid, { 'sec-gpc': '1' }), deps(store), 'x')).status).toBe(204);
    expect(batches).toHaveLength(0);
  });

  it('descarta o que não é evento conhecido: texto livre não chega ao destino', async () => {
    const { store, batches } = recordingStore();
    const text = body([
      { event: 'page_view', dim: 'decks/meu-deck-secreto' },
      { event: 'feature', dim: 'deck-create' },
    ]);
    expect((await handleUsage(post(text), deps(store), 'x')).status).toBe(204);
    expect(batches[0]!.events).toEqual([{ event: 'feature', dim: 'deck-create' }]);
    expect(JSON.stringify(batches)).not.toContain('secreto');
  });

  it('400 sem nenhum evento válido ou com JSON quebrado; 415 sem JSON; 405 em GET', async () => {
    const { store } = recordingStore();
    expect(
      (await handleUsage(post(body([{ event: 'x', dim: 'y' }])), deps(store), 'x')).status,
    ).toBe(400);
    expect((await handleUsage(post('não é json'), deps(store), 'x')).status).toBe(400);
    const plain = new Request('http://localhost/api/usage', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: valid,
    });
    expect((await handleUsage(plain, deps(store), 'x')).status).toBe(415);
    const get = new Request('http://localhost/api/usage');
    const response = await handleUsage(get, deps(store), 'x');
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
  });

  it('413 quando o corpo passa do limite (declarado ou real)', async () => {
    const { store, batches } = recordingStore();
    const big = 'x'.repeat(USAGE_BODY_MAX_BYTES + 1);
    expect((await handleUsage(post(big), deps(store), 'x')).status).toBe(413);
    expect(batches).toHaveLength(0);
  });

  it('429 com Retry-After quando o banco recusa por limite', async () => {
    const { store } = recordingStore('rate-limited');
    const response = await handleUsage(post(valid), deps(store), 'x');
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('3600');
  });

  it('sem destino configurado: 204 e nada é gravado (desativar não é falha)', async () => {
    expect((await handleUsage(post(valid), deps(null), 'x')).status).toBe(204);
    // O corpo continua validado: desativado não aceita qualquer coisa calado.
    expect((await handleUsage(post('{"events":[]}'), deps(null), 'x')).status).toBe(400);
  });

  it('503 se o destino falhar (e registra o erro)', async () => {
    const errors: string[] = [];
    const failing: UsageStore = { record: () => Promise.reject(new Error('banco fora do ar')) };
    const response = await handleUsage(
      post(valid),
      { ...deps(failing), logger: { error: (m: string) => errors.push(m), warn() {} } },
      'x',
    );
    expect(response.status).toBe(503);
    expect(errors[0]).toContain('banco fora do ar');
  });
});

describe('destino Supabase (record_usage)', () => {
  const batch: UsageBatch = {
    events: [{ event: 'page_view', dim: 'home' }],
    origin: 'a'.repeat(64),
    visitor: 'b'.repeat(64),
  };

  function fakeFetch(result: unknown, status = 200) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(Response.json(result, { status }));
    };
    return { fetch, calls };
  }

  it('chama a função record_usage com a chave secreta e os parâmetros esperados', async () => {
    const { fetch, calls } = fakeFetch('ok');
    const store = createSupabaseUsageStore({
      url: 'https://projeto.supabase.co/rest/v1/',
      secretKey: 'sb_secret_abc',
      fetch,
    });
    expect(await store.record(batch)).toBe('ok');
    expect(calls[0]!.url).toBe('https://projeto.supabase.co/rest/v1/rpc/record_usage');
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers['apikey']).toBe('sb_secret_abc');
    expect(headers['authorization']).toBeUndefined();
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      p_origin: batch.origin,
      p_visitor: batch.visitor,
      p_events: batch.events,
    });
  });

  it('chave antiga (service_role) também vai em Authorization', async () => {
    const { fetch, calls } = fakeFetch('ok');
    await createSupabaseUsageStore({
      url: 'https://p.supabase.co',
      secretKey: 'eyJ.legacy',
      fetch,
    }).record(batch);
    expect((calls[0]!.init.headers as Record<string, string>)['authorization']).toBe(
      'Bearer eyJ.legacy',
    );
  });

  it('rate_limited vira rate-limited; erro HTTP e resposta estranha lançam', async () => {
    const limited = createSupabaseUsageStore({
      url: 'https://p.supabase.co',
      secretKey: 'sb_secret_x',
      fetch: fakeFetch('rate_limited').fetch,
    });
    expect(await limited.record(batch)).toBe('rate-limited');
    const down = createSupabaseUsageStore({
      url: 'https://p.supabase.co',
      secretKey: 'sb_secret_x',
      fetch: fakeFetch({ message: 'x' }, 500).fetch,
    });
    await expect(down.record(batch)).rejects.toThrow('500');
    const odd = createSupabaseUsageStore({
      url: 'https://p.supabase.co',
      secretKey: 'sb_secret_x',
      fetch: fakeFetch('???').fetch,
    });
    await expect(odd.record(batch)).rejects.toThrow('inesperada');
  });
});
