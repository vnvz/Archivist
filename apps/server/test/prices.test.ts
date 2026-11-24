import { afterEach, describe, expect, it, mock } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  GA_SET_TO_TCGPLAYER_GROUPS,
  matchEditions,
  isPriceMeta,
  isPriceSnapshot,
  toPriceMeta,
  type CatalogSnapshot,
  type FxRates,
  type PriceSnapshot,
} from '@ga-deckbuilder/core';
import { createApp, type CatalogProvider, type PriceProvider } from '../src/app';
import { MemorySnapshotStore } from '../src/catalog/store';
import { PriceService } from '../src/prices/service';
import {
  buildStaticPrices,
  FALLBACK_MAX_AGE_MS,
  STATIC_PRICE_FILES,
} from '../src/prices/static-build';
import {
  buildPriceSnapshot,
  fetchPriceSource,
  summarizeReport,
  type PriceSource,
} from '../src/prices/sync';
import { writeStaticCatalog } from '../src/catalog/static-files';
import optionsFixture from '../../../packages/core/test/fixtures/options.sample.json';
import { makeSnapshot, priceCards, silentLogger, tcgPrices, tcgProducts } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-24T06:17:00.000Z');
const UPDATED = '2026-11-23T20:05:58+0000';

const catalog = (version = 'c1'): CatalogSnapshot =>
  makeSnapshot({ version, cards: priceCards, options: { rarity: optionsFixture.rarity } });

const source = (tcgcsvUpdatedAt = UPDATED): PriceSource => ({
  tcgcsvUpdatedAt,
  groups: [
    { groupId: 24070, name: 'Abyssal Heaven' },
    { groupId: 24904, name: '.asphodel/cantabile' },
  ],
  products: tcgProducts,
  prices: tcgPrices,
  missingGroups: [],
});

const fx: FxRates = {
  base: 'USD',
  provider: 'frankfurter',
  rates: { BRL: { rate: 5.9979, date: '2026-11-23' } },
};

const snapshotAt = (date: Date, version = 'c1', updated = UPDATED): PriceSnapshot =>
  buildPriceSnapshot({
    catalog: catalog(version),
    source: source(updated),
    fx,
    now: () => date,
  }).snapshot;

describe('buildPriceSnapshot', () => {
  it('monta um snapshot válido; a versão só depende do conteúdo', () => {
    const a = snapshotAt(NOW);
    const b = snapshotAt(new Date(NOW.getTime() + DAY));
    expect(isPriceSnapshot(a)).toBe(true);
    expect(a.version).toBe(b.version);
    expect(a.source).toEqual({ tcgcsvUpdatedAt: UPDATED, catalogVersion: 'c1' });
    expect(Object.keys(a.editions).length).toBeGreaterThan(30);
    expect(snapshotAt(NOW, 'c2').version).not.toBe(a.version);
  });
});

describe('summarizeReport', () => {
  it('avisa o set novo inferido com a linha pronta para a tabela', () => {
    const { KSP: _ksp, ...setMap } = GA_SET_TO_TCGPLAYER_GROUPS;
    const { report } = matchEditions({
      cards: priceCards,
      rarityOptions: optionsFixture.rarity,
      products: tcgProducts,
      prices: tcgPrices,
      setMap,
    });
    const lines = summarizeReport(report);
    expect(lines).toContain(
      "AVISO: set novo inferido, confirme e copie para set-map.ts: 'KSP': [23132] " +
        '(8/8 edições casaram; grupo sem uso na tabela).',
    );
  });
});

describe('fetchPriceSource', () => {
  it('busca todos os grupos listados (também os novos) e aponta os da tabela ausentes', async () => {
    const client = {
      getLastUpdated: mock(() => Promise.resolve(UPDATED)),
      getGroups: mock(() =>
        Promise.resolve([
          { groupId: 1, name: 'A' },
          { groupId: 9, name: 'Sem uso' },
        ]),
      ),
      getProducts: mock((_id: number) => Promise.resolve([])),
      getPrices: mock((_id: number) => Promise.resolve([])),
    };
    const result = await fetchPriceSource(client, { A: [1], B: [2], C: [] });
    expect(client.getProducts.mock.calls.map(([id]) => id)).toEqual([1, 9]);
    expect(result.missingGroups).toEqual([2]);
    expect(result.tcgcsvUpdatedAt).toBe(UPDATED);
  });
});

function priceService(
  overrides: Partial<ConstructorParameters<typeof PriceService>[0]> = {},
  stored: PriceSnapshot | null = null,
) {
  const store = new MemorySnapshotStore<PriceSnapshot>(stored);
  const fetchSource = mock(() => Promise.resolve(source()));
  const fetchLastUpdated = mock(() => Promise.resolve(UPDATED));
  let current: CatalogSnapshot | null = catalog();
  const service = new PriceService({
    enabled: true,
    getCatalog: () => current,
    fetchSource,
    fetchLastUpdated,
    fetchFx: () => Promise.resolve(fx),
    store,
    refreshIntervalMs: DAY,
    now: () => NOW,
    logger: silentLogger,
    ...overrides,
  });
  return {
    service,
    store,
    fetchSource,
    fetchLastUpdated,
    setCatalog: (c: CatalogSnapshot | null) => (current = c),
  };
}

describe('PriceService', () => {
  it('sem snapshot salvo: sincroniza e persiste', async () => {
    const { service, store, fetchSource } = priceService();
    await service.init();
    expect(fetchSource).toHaveBeenCalledTimes(1);
    expect(service.status().ready).toBe(true);
    expect(store.snapshot?.fx).toEqual(fx);
  });

  it('carrega do disco e não sincroniza se for recente', async () => {
    const recent = snapshotAt(new Date(NOW.getTime() - DAY / 2));
    const { service, fetchSource, fetchLastUpdated } = priceService({}, recent);
    await service.init();
    expect(fetchSource).not.toHaveBeenCalled();
    expect(fetchLastUpdated).not.toHaveBeenCalled();
    expect(service.getMeta()).toEqual(toPriceMeta(recent));
  });

  it('velho, mas o TCGCSV não mudou: não baixa de novo', async () => {
    const old = snapshotAt(new Date(NOW.getTime() - 2 * DAY));
    const { service, fetchSource, fetchLastUpdated } = priceService({}, old);
    await service.init();
    expect(fetchLastUpdated).toHaveBeenCalledTimes(1);
    expect(fetchSource).not.toHaveBeenCalled();
    expect(service.getMeta()?.version).toBe(old.version);
  });

  it('velho e o TCGCSV mudou: baixa de novo', async () => {
    const old = snapshotAt(new Date(NOW.getTime() - 2 * DAY), 'c1', '2026-11-21T20:00:00+0000');
    const { service, fetchSource } = priceService({}, old);
    await service.init();
    expect(fetchSource).toHaveBeenCalledTimes(1);
    expect(service.status().tcgcsvUpdatedAt).toBe(UPDATED);
  });

  it('falha mantém o snapshot anterior e registra o erro', async () => {
    const old = snapshotAt(new Date(NOW.getTime() - 2 * DAY), 'c1', 'antigo');
    const { service } = priceService(
      { fetchSource: () => Promise.reject(new Error('TCGCSV fora do ar')) },
      old,
    );
    await service.init();
    expect(service.getMeta()?.version).toBe(old.version);
    expect(service.status().lastError?.message).toBe('TCGCSV fora do ar');
  });

  it('câmbio que falha não impede os preços (fx nulo)', async () => {
    const { service, store } = priceService({ fetchFx: () => Promise.reject(new Error('x')) });
    await service.init();
    expect(service.status().ready).toBe(true);
    expect(store.snapshot?.fx).toBeNull();
  });

  it('catálogo novo: refaz o casamento com os produtos já baixados', async () => {
    const { service, fetchSource, setCatalog } = priceService();
    await service.init();
    setCatalog(catalog('c2'));
    await service.catalogChanged();
    expect(fetchSource).toHaveBeenCalledTimes(1);
    const encoded = service.getEncoded();
    expect((JSON.parse(encoded?.json ?? '{}') as PriceSnapshot).source.catalogVersion).toBe('c2');
  });

  it('espera o catálogo e respeita PRICES_ENABLED=false', async () => {
    const waiting = priceService();
    waiting.setCatalog(null);
    await waiting.service.init();
    expect(waiting.fetchSource).not.toHaveBeenCalled();

    const disabled = priceService({ enabled: false });
    await disabled.service.init();
    expect(disabled.fetchSource).not.toHaveBeenCalled();
    expect(disabled.service.status()).toMatchObject({ enabled: false, ready: false });
  });
});

describe('rotas /api/prices', () => {
  const catalogProvider: CatalogProvider = {
    getMeta: () => null,
    getEncoded: () => null,
    status: () => ({
      ready: false,
      syncing: false,
      version: null,
      generatedAt: null,
      cardCount: 0,
      lastError: null,
    }),
  };
  const snapshot = snapshotAt(NOW);
  const json = JSON.stringify(snapshot);
  const ready: PriceProvider = {
    getMeta: () => toPriceMeta(snapshot),
    getEncoded: () => ({
      etag: `"${snapshot.version}"`,
      json,
      gzip: new Uint8Array(Bun.gzipSync(json)),
    }),
    status: () => ({
      enabled: true,
      ready: true,
      syncing: false,
      version: snapshot.version,
      generatedAt: snapshot.generatedAt,
      tcgcsvUpdatedAt: UPDATED,
      editionCount: 1,
      lastError: null,
    }),
  };
  const get = (path: string, headers: Record<string, string> = {}) =>
    new Request(`http://localhost${path}`, { headers });

  it('503 antes da primeira sincronização (ou sem serviço de preços)', async () => {
    const app = createApp(catalogProvider);
    const res = await app.handle(get('/api/prices'));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe('prices-unavailable');
    expect((await app.handle(get('/api/prices/meta'))).status).toBe(503);
  });

  it('meta, ETag/304 e gzip', async () => {
    const app = createApp(catalogProvider, { prices: ready });
    const meta: unknown = await (await app.handle(get('/api/prices/meta'))).json();
    expect(isPriceMeta(meta)).toBe(true);

    const full = await app.handle(get('/api/prices'));
    expect(full.headers.get('etag')).toBe(`"${snapshot.version}"`);
    expect(await full.json()).toEqual(snapshot);

    const cached = await app.handle(
      get('/api/prices', { 'if-none-match': `"${snapshot.version}"` }),
    );
    expect(cached.status).toBe(304);

    const zipped = await app.handle(get('/api/prices', { 'accept-encoding': 'gzip' }));
    expect(zipped.headers.get('content-encoding')).toBe('gzip');
  });

  it('/api/health inclui o estado dos preços', async () => {
    const app = createApp(catalogProvider, { prices: ready });
    const body = (await (await app.handle(get('/api/health'))).json()) as {
      prices: { ready: boolean };
    };
    expect(body.prices.ready).toBe(true);
  });
});

describe('buildStaticPrices', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });
  const log = { info: () => {}, warn: mock((_m: string) => {}) };

  async function outDir(withCatalog = true) {
    const dir = await mkdtemp(join(tmpdir(), 'ga-prices-'));
    dirs.push(dir);
    if (withCatalog) await writeStaticCatalog(catalog(), dir);
    return dir;
  }

  const tcgcsv = (fail: boolean) => ({
    getLastUpdated: () =>
      fail ? Promise.reject(new Error('fora do ar')) : Promise.resolve(UPDATED),
    getGroups: () => Promise.resolve([...source().groups]),
    getProducts: (id: number) => Promise.resolve(tcgProducts.filter((p) => p.groupId === id)),
    getPrices: () => Promise.resolve(tcgPrices),
  });
  const fxClient = { getUsdRates: () => Promise.resolve(fx) };
  const read = async (dir: string) => ({
    snapshot: (await Bun.file(join(dir, STATIC_PRICE_FILES.snapshot)).json()) as unknown,
    meta: (await Bun.file(join(dir, STATIC_PRICE_FILES.meta)).json()) as unknown,
  });

  it('grava snapshot e meta a partir do catálogo do build', async () => {
    const dir = await outDir();
    const outcome = await buildStaticPrices({
      outDir: dir,
      tcgcsv: tcgcsv(false),
      fx: fxClient,
      fetchFallback: null,
      now: () => NOW,
      log,
    });
    expect(outcome).toBe('fresh');
    const { snapshot, meta } = await read(dir);
    expect(isPriceSnapshot(snapshot)).toBe(true);
    expect(isPriceMeta(meta)).toBe(true);
  });

  it('TCGCSV falhou: usa o snapshot anterior recente', async () => {
    const dir = await outDir();
    const previous = snapshotAt(new Date(NOW.getTime() - DAY));
    const outcome = await buildStaticPrices({
      outDir: dir,
      tcgcsv: tcgcsv(true),
      fx: fxClient,
      fetchFallback: () => Promise.resolve(previous),
      now: () => NOW,
      log,
    });
    expect(outcome).toBe('fallback');
    expect((await read(dir)).snapshot).toEqual(previous);
  });

  it('nunca falha: sem reserva válida não grava nada', async () => {
    const tooOld = snapshotAt(new Date(NOW.getTime() - FALLBACK_MAX_AGE_MS - 1));
    for (const fetchFallback of [
      null,
      () => Promise.resolve(tooOld),
      () => Promise.resolve({ html: true }),
      () => Promise.reject(new Error('404')),
    ]) {
      const dir = await outDir(false);
      const outcome = await buildStaticPrices({
        outDir: dir,
        tcgcsv: tcgcsv(false),
        fx: fxClient,
        fetchFallback,
        now: () => NOW,
        log,
      });
      expect(outcome).toBe('none');
      expect(await Bun.file(join(dir, STATIC_PRICE_FILES.snapshot)).exists()).toBe(false);
    }
  });
});
