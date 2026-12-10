import { describe, expect, it, mock } from 'bun:test';
import { isCatalogSnapshot, type CatalogSnapshot } from '@ga-deckbuilder/core';
import { CatalogService, type Timers } from '../src/catalog/service';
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

/** Temporizador manual: guarda as esperas pedidas e dispara quando o teste mandar. */
function fakeTimers() {
  const pending = new Map<number, { callback: () => void; ms: number }>();
  let next = 1;
  const timers: Timers = {
    setTimeout: (callback, ms) => {
      const id = next++;
      pending.set(id, { callback, ms });
      return id;
    },
    clearTimeout: (handle) => void pending.delete(handle as number),
  };
  return {
    timers,
    delays: () => [...pending.values()].map((t) => t.ms),
    /** Dispara todas as esperas pendentes e aguarda a sincronização que elas iniciarem. */
    async fire(catalog: CatalogService) {
      const due = [...pending.entries()];
      pending.clear();
      for (const [, t] of due) t.callback();
      await catalog.refresh();
    },
  };
}

describe('CatalogService: novas tentativas sem snapshot', () => {
  function failing(times: number) {
    let calls = 0;
    return mock(() => {
      calls += 1;
      return calls <= times
        ? Promise.reject(new Error(`timeout ${calls}`))
        : Promise.resolve(makeSnapshot({ version: 'v2', generatedAt: NOW.toISOString() }));
    });
  }

  function build(sync: () => Promise<CatalogSnapshot>, stored: CatalogSnapshot | null = null) {
    const clock = fakeTimers();
    const onSynced = mock(() => {});
    const catalog = new CatalogService({
      sync,
      store: new MemorySnapshotStore(stored),
      refreshIntervalMs: DAY,
      now: () => NOW,
      logger: silentLogger,
      onSynced,
      retry: { baseMs: 1000, maxMs: 4000 },
      timers: clock.timers,
    });
    return { catalog, clock, onSynced };
  }

  it('tenta de novo com espera crescente até a primeira sincronização dar certo', async () => {
    const sync = failing(4);
    const { catalog, clock, onSynced } = build(sync);

    await catalog.init();
    expect(catalog.status().ready).toBe(false);
    expect(catalog.status().lastError?.message).toBe('timeout 1');
    expect(clock.delays()).toEqual([1000]);

    await clock.fire(catalog);
    expect(clock.delays()).toEqual([2000]);
    await clock.fire(catalog);
    expect(clock.delays()).toEqual([4000]);
    await clock.fire(catalog);
    expect(clock.delays()).toEqual([4000]); // teto

    await clock.fire(catalog);
    expect(sync).toHaveBeenCalledTimes(5);
    expect(catalog.status().ready).toBe(true);
    expect(catalog.status().lastError).toBeNull();
    expect(onSynced).toHaveBeenCalledTimes(1); // preços são avisados
    expect(clock.delays()).toEqual([]);
  });

  it('não agenda nova tentativa quando já há snapshot para servir', async () => {
    const old = makeSnapshot({ generatedAt: new Date(NOW.getTime() - 2 * DAY).toISOString() });
    const { catalog, clock } = build(failing(10), old);

    await catalog.init();
    await catalog.refresh();

    expect(catalog.getMeta()?.version).toBe('v1');
    expect(clock.delays()).toEqual([]);
  });

  it('não acumula tentativas e cancela a pendente quando outra sincronização dá certo', async () => {
    const sync = failing(2);
    const { catalog, clock } = build(sync);

    await catalog.init();
    await catalog.refresh(); // ex.: o ciclo periódico falha de novo
    expect(clock.delays()).toEqual([1000]);

    await catalog.refresh(); // ciclo periódico dá certo antes da nova tentativa
    expect(catalog.status().ready).toBe(true);
    expect(clock.delays()).toEqual([]);
  });

  it('stop() cancela a nova tentativa pendente', async () => {
    const { catalog, clock } = build(failing(10));

    await catalog.init();
    expect(clock.delays()).toEqual([1000]);
    catalog.stop();
    expect(clock.delays()).toEqual([]);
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
