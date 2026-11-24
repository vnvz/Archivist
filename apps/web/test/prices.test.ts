import { describe, expect, it } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import { PRICE_SNAPSHOT_SCHEMA_VERSION, type PriceSnapshot } from '@ga-deckbuilder/core';
import { CURRENCY_KEY, readCurrency, saveCurrency } from '../src/prices/currency-pref';
import { IndexedDbPriceCache, PRICES_DB_NAME } from '../src/prices/indexeddb-cache';
import { formatDay, parseTcgcsvDate } from '../src/prices/date';

// Preço real: Break Apart, HVN #035 (TCGCSV, 2026-11-23).
const snapshot: PriceSnapshot = {
  schemaVersion: PRICE_SNAPSHOT_SCHEMA_VERSION,
  version: 'v1',
  generatedAt: '2026-11-24T06:17:00.000Z',
  source: { tcgcsvUpdatedAt: '2026-11-23T20:05:58+0000', catalogVersion: '8cdc2dac0020330e' },
  currency: 'USD',
  editions: {
    '1nis8uaztx': {
      productId: 622400,
      normal: { market: 0.1, low: 0.04 },
      foil: { market: 0.99, low: 0.34 },
    },
  },
  unmatched: { pmetmgpwkk: 'no-tcgplayer-set' },
  fx: null,
};

describe('IndexedDbPriceCache', () => {
  it('guarda e lê o snapshot num banco próprio', async () => {
    const factory = new IDBFactory();
    const cache = new IndexedDbPriceCache(factory);
    expect(await cache.get()).toBeNull();
    await cache.put(snapshot);
    expect(await cache.get()).toEqual(snapshot);
    const names = (await factory.databases()).map((db) => db.name);
    expect(names).toEqual([PRICES_DB_NAME]);
  });

  it('esquema antigo ou dado inválido conta como ausente', async () => {
    const factory = new IDBFactory();
    const cache = new IndexedDbPriceCache(factory);
    await cache.put({ ...snapshot, schemaVersion: 0 } as unknown as PriceSnapshot);
    expect(await cache.get()).toBeNull();
  });
});

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const broken = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

describe('preferência de moeda', () => {
  it('sem escolha: a moeda da região do idioma do navegador', () => {
    expect(readCurrency(memoryStorage(), ['pt-BR', 'en'])).toBe('BRL');
    expect(readCurrency(memoryStorage(), ['en'])).toBe('USD');
  });

  it('guarda e lê a escolha', () => {
    const storage = memoryStorage();
    saveCurrency('EUR', storage);
    expect(storage.getItem(CURRENCY_KEY)).toBe('EUR');
    expect(readCurrency(storage, ['pt-BR'])).toBe('EUR');
  });

  it('valor inválido ou armazenamento quebrado: volta para a moeda do idioma', () => {
    const storage = memoryStorage();
    storage.setItem(CURRENCY_KEY, '<script>');
    expect(readCurrency(storage, ['pt-BR'])).toBe('BRL');
    expect(readCurrency(broken, ['pt-BR'])).toBe('BRL');
    expect(() => saveCurrency('BRL', broken)).not.toThrow();
    expect(readCurrency(null, [])).toBe('USD');
  });
});

describe('datas dos preços', () => {
  it('data da cotação sem deslocar o dia pelo fuso', () => {
    expect(formatDay('2026-11-23', 'pt-BR')).toBe('23/11/2026');
    expect(formatDay('2026-11-23', 'en')).toBe('11/23/26');
  });

  it('lê o `last-updated.txt` do TCGCSV (fuso sem dois-pontos)', () => {
    expect(parseTcgcsvDate('2026-11-23T20:05:58+0000')?.toISOString()).toBe(
      '2026-11-23T20:05:58.000Z',
    );
    expect(parseTcgcsvDate('lixo')).toBeNull();
  });
});
