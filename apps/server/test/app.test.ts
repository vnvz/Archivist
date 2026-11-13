import { describe, expect, it } from 'bun:test';
import { toCatalogMeta } from '@ga-deckbuilder/core';
import { createApp, type CatalogProvider } from '../src/app';
import { makeSnapshot } from './helpers';

function providerWith(snapshot: ReturnType<typeof makeSnapshot> | null): CatalogProvider {
  const json = snapshot ? JSON.stringify(snapshot) : '';
  return {
    getMeta: () => (snapshot ? toCatalogMeta(snapshot) : null),
    getEncoded: () =>
      snapshot
        ? { etag: `"${snapshot.version}"`, json, gzip: new Uint8Array(Bun.gzipSync(json)) }
        : null,
    status: () => ({
      ready: snapshot !== null,
      syncing: false,
      version: snapshot?.version ?? null,
      generatedAt: snapshot?.generatedAt ?? null,
      cardCount: snapshot?.cards.length ?? 0,
      lastError: null,
    }),
  };
}

const request = (path: string, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { headers });

describe('API REST', () => {
  it('GET /api/health informa o estado do catálogo', async () => {
    const app = createApp(providerWith(makeSnapshot()));
    const res = await app.handle(request('/api/health'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; catalog: { ready: boolean } };
    expect(body.status).toBe('ok');
    expect(body.catalog.ready).toBe(true);
  });

  it('GET /api/catalog/meta retorna 503 antes da primeira sincronização', async () => {
    const app = createApp(providerWith(null));
    const res = await app.handle(request('/api/catalog/meta'));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe('catalog-unavailable');
  });

  it('GET /api/catalog/meta retorna versão e contagem', async () => {
    const snapshot = makeSnapshot({ version: 'v9' });
    const app = createApp(providerWith(snapshot));
    const res = await app.handle(request('/api/catalog/meta'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(toCatalogMeta(snapshot));
  });

  it('GET /api/catalog entrega o snapshot com ETag', async () => {
    const snapshot = makeSnapshot({ version: 'v9' });
    const app = createApp(providerWith(snapshot));
    const res = await app.handle(request('/api/catalog'));
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBe('"v9"');
    expect(await res.json()).toEqual(snapshot);
  });

  it('GET /api/catalog responde 304 quando o ETag coincide', async () => {
    const app = createApp(providerWith(makeSnapshot({ version: 'v9' })));
    const res = await app.handle(request('/api/catalog', { 'if-none-match': '"v9"' }));
    expect(res.status).toBe(304);
  });

  it('GET /api/catalog comprime com gzip quando aceito', async () => {
    const snapshot = makeSnapshot();
    const app = createApp(providerWith(snapshot));
    const res = await app.handle(request('/api/catalog', { 'accept-encoding': 'gzip, br' }));
    expect(res.headers.get('content-encoding')).toBe('gzip');
    const raw = new Uint8Array(await res.arrayBuffer());
    expect(JSON.parse(new TextDecoder().decode(Bun.gunzipSync(raw)))).toEqual(snapshot);
  });

  it('GET /api/catalog retorna 503 antes da primeira sincronização', async () => {
    const app = createApp(providerWith(null));
    const res = await app.handle(request('/api/catalog'));
    expect(res.status).toBe(503);
  });
});
