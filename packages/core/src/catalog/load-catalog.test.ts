import { describe, expect, it } from 'bun:test';
import { loadCatalog, type CatalogCache, type CatalogRemote } from './load-catalog';
import { CATALOG_SNAPSHOT_SCHEMA_VERSION, toCatalogMeta, type CatalogSnapshot } from './types';

function snapshot(version: string): CatalogSnapshot {
  return {
    schemaVersion: CATALOG_SNAPSHOT_SCHEMA_VERSION,
    version,
    generatedAt: '2026-11-13T00:00:00.000Z',
    source: { baseUrl: 'https://api.gatcg.com', apiCommit: null },
    cards: [],
    options: {},
    rulesets: {},
    rejectedCards: [],
  };
}

class MemoryCache implements CatalogCache {
  puts = 0;
  constructor(
    public value: CatalogSnapshot | null = null,
    private readonly failOn: 'get' | 'put' | null = null,
  ) {}
  get() {
    if (this.failOn === 'get') return Promise.reject(new Error('cache quebrado'));
    return Promise.resolve(this.value);
  }
  put(s: CatalogSnapshot) {
    if (this.failOn === 'put') return Promise.reject(new Error('cota excedida'));
    this.puts++;
    this.value = s;
    return Promise.resolve();
  }
}

function remote(current: CatalogSnapshot | Error): CatalogRemote & { downloads: number } {
  const r = {
    downloads: 0,
    getMeta: () =>
      current instanceof Error ? Promise.reject(current) : Promise.resolve(toCatalogMeta(current)),
    getSnapshot: () => {
      r.downloads++;
      return current instanceof Error ? Promise.reject(current) : Promise.resolve(current);
    },
  };
  return r;
}

describe('loadCatalog', () => {
  it('sem cache: baixa do servidor e grava no cache', async () => {
    const cache = new MemoryCache();
    const server = remote(snapshot('v1'));
    const result = await loadCatalog({ cache, remote: server });
    expect(result.source).toBe('remote');
    expect(result.verified).toBe(true);
    expect(cache.value?.version).toBe('v1');
    expect(server.downloads).toBe(1);
  });

  it('cache atual: entrega o cache sem baixar de novo', async () => {
    const cache = new MemoryCache(snapshot('v1'));
    const server = remote(snapshot('v1'));
    const seen: string[] = [];
    const result = await loadCatalog({
      cache,
      remote: server,
      onCached: (s) => seen.push(s.version),
    });
    expect(seen).toEqual(['v1']);
    expect(result.source).toBe('cache');
    expect(result.verified).toBe(true);
    expect(server.downloads).toBe(0);
  });

  it('cache desatualizado: baixa a nova versão', async () => {
    const cache = new MemoryCache(snapshot('v1'));
    const result = await loadCatalog({ cache, remote: remote(snapshot('v2')) });
    expect(result.snapshot.version).toBe('v2');
    expect(cache.value?.version).toBe('v2');
  });

  it('servidor indisponível com cache: usa o cache e informa o erro', async () => {
    const cache = new MemoryCache(snapshot('v1'));
    const result = await loadCatalog({ cache, remote: remote(new Error('offline')) });
    expect(result.source).toBe('cache');
    expect(result.verified).toBe(false);
    expect(result.remoteError).toBeInstanceOf(Error);
  });

  it('servidor indisponível sem cache: propaga o erro', async () => {
    const promise = loadCatalog({ cache: new MemoryCache(), remote: remote(new Error('offline')) });
    await expect(promise).rejects.toThrow('offline');
  });

  it('cache ilegível: ignora e baixa do servidor', async () => {
    const cache = new MemoryCache(null, 'get');
    const result = await loadCatalog({ cache, remote: remote(snapshot('v1')) });
    expect(result.source).toBe('remote');
  });

  it('falha ao gravar no cache não impede o uso do snapshot', async () => {
    const cache = new MemoryCache(null, 'put');
    const result = await loadCatalog({ cache, remote: remote(snapshot('v1')) });
    expect(result.snapshot.version).toBe('v1');
    expect(result.cacheError).toBeInstanceOf(Error);
  });

  it('cancelamento não cai para o cache', async () => {
    const cache = new MemoryCache(snapshot('v1'));
    const signal = { aborted: true };
    const promise = loadCatalog({ cache, remote: remote(new Error('aborted')), signal });
    await expect(promise).rejects.toThrow('aborted');
  });
});
