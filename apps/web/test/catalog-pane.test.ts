import { describe, expect, it } from 'bun:test';
import {
  CATALOG_COLLAPSED_KEY,
  readCatalogCollapsed,
  saveCatalogCollapsed,
} from '../src/ui/catalog-pane';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const failing = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('catálogo recolhível', () => {
  it('aberto por padrão', () => {
    expect(readCatalogCollapsed(memoryStorage())).toBe(false);
    expect(readCatalogCollapsed(null)).toBe(false);
  });

  it('lembra a escolha', () => {
    const storage = memoryStorage();
    saveCatalogCollapsed(true, storage);
    expect(storage.data.get(CATALOG_COLLAPSED_KEY)).toBe('collapsed');
    expect(readCatalogCollapsed(storage)).toBe(true);
    saveCatalogCollapsed(false, storage);
    expect(readCatalogCollapsed(storage)).toBe(false);
  });

  it('valor desconhecido vale como aberto', () => {
    expect(readCatalogCollapsed(memoryStorage({ [CATALOG_COLLAPSED_KEY]: 'x' }))).toBe(false);
  });

  it('armazenamento com falha não quebra', () => {
    expect(readCatalogCollapsed(failing)).toBe(false);
    expect(() => saveCatalogCollapsed(true, failing)).not.toThrow();
  });
});
