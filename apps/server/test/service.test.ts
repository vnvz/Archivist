import { describe, expect, it, mock } from 'bun:test';
import { isCatalogSnapshot, type CatalogSnapshot } from '@ga-deckbuilder/core';
import { CatalogService } from '../src/catalog/service';
import { MemorySnapshotStore } from '../src/catalog/store';
import { makeSnapshot, silentLogger } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-13T12:00:00.000Z');

function service(sync: () => Promise<CatalogSnapshot>, stored: CatalogSnapshot | null = null) {
  const store = new MemorySnapshotStore(stored);
  const catalog = new CatalogService({
    sync,
    store,
    refreshIntervalMs: DAY,
    now: () => NOW,
    logger: silentLogger,
  });
  return { catalog, store };
}

describe('CatalogService', () => {
  it('sincroniza na inicialização quando não há snapshot salvo', async () => {
    const fresh = makeSnapshot({ version: 'v2', generatedAt: NOW.toISOString() });
    const sync = mock(() => Promise.resolve(fresh));
    const { catalog, store } = service(sync);

    expect(catalog.status().ready).toBe(false);
    await catalog.init();

    expect(sync).toHaveBeenCalledTimes(1);
    expect(catalog.getMeta()?.version).toBe('v2');
    expect(catalog.getMeta()?.cardCount).toBe(fresh.cards.length);
    expect(store.snapshot?.version).toBe('v2');
  });

  it('usa o snapshot salvo recente sem sincronizar', async () => {
    const recent = makeSnapshot({ generatedAt: new Date(NOW.getTime() - DAY / 2).toISOString() });
    const sync = mock(() => Promise.resolve(makeSnapshot({ version: 'v2' })));
    const { catalog } = service(sync, recent);

    await catalog.init();

    expect(sync).not.toHaveBeenCalled();
    expect(catalog.getMeta()?.version).toBe('v1');
  });

  it('serve o snapshot velho e sincroniza em segundo plano', async () => {
    const old = makeSnapshot({ generatedAt: new Date(NOW.getTime() - 2 * DAY).toISOString() });
    let resolveSync: (s: CatalogSnapshot) => void = () => {};
    const sync = mock(() => new Promise<CatalogSnapshot>((resolve) => (resolveSync = resolve)));
    const { catalog } = service(sync, old);

    await catalog.init();
    expect(catalog.getMeta()?.version).toBe('v1');
    expect(catalog.status().syncing).toBe(true);

    resolveSync(makeSnapshot({ version: 'v2', generatedAt: NOW.toISOString() }));
    await catalog.refresh();
    expect(catalog.getMeta()?.version).toBe('v2');
  });

  it('mantém o snapshot anterior e registra o erro quando a sincronização falha', async () => {
    const old = makeSnapshot({ generatedAt: new Date(NOW.getTime() - 2 * DAY).toISOString() });
    const sync = mock(() => Promise.reject(new Error('API fora do ar')));
    const { catalog } = service(sync, old);

    await catalog.init();
    await catalog.refresh();

    expect(catalog.getMeta()?.version).toBe('v1');
    expect(catalog.status().lastError?.message).toBe('API fora do ar');
  });

  it('unifica sincronizações simultâneas', async () => {
    const sync = mock(() => Promise.resolve(makeSnapshot()));
    const { catalog } = service(sync);

    await Promise.all([catalog.refresh(), catalog.refresh(), catalog.refresh()]);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('pré-codifica o corpo com ETag e gzip', async () => {
    const snapshot = makeSnapshot({ version: 'abc123' });
    const { catalog } = service(() => Promise.resolve(snapshot));
    await catalog.refresh();

    const encoded = catalog.getEncoded();
    expect(encoded?.etag).toBe('"abc123"');
    expect(JSON.parse(encoded?.json ?? '')).toEqual(snapshot);
    const unzipped = new TextDecoder().decode(Bun.gunzipSync(encoded?.gzip ?? new Uint8Array()));
    expect(unzipped).toBe(encoded?.json ?? '');
  });
});

describe('isCatalogSnapshot', () => {
  it('aceita snapshots válidos e rejeita esquemas diferentes', () => {
    expect(isCatalogSnapshot(makeSnapshot())).toBe(true);
    expect(isCatalogSnapshot({ ...makeSnapshot(), schemaVersion: 999 })).toBe(false);
    expect(isCatalogSnapshot({ version: 'x' })).toBe(false);
    expect(isCatalogSnapshot(null)).toBe(false);
  });
});
