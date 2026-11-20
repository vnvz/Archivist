import { describe, expect, it } from 'bun:test';
import { EDIT_MODE_KEY, initialEditMode, readEditMode, saveEditMode } from '../src/ui/edit-mode';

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

describe('modo Editar / Visualizar (F01)', () => {
  it('sem preferência salva: Editar', () => {
    expect(readEditMode(memoryStorage())).toBe('edit');
    expect(readEditMode(null)).toBe('edit');
  });

  it('guarda e lê o último modo (uma preferência única)', () => {
    const storage = memoryStorage();
    saveEditMode('view', storage);
    expect(storage.getItem(EDIT_MODE_KEY)).toBe('view');
    expect(readEditMode(storage)).toBe('view');
    saveEditMode('edit', storage);
    expect(readEditMode(storage)).toBe('edit');
  });

  it('valor estranho no armazenamento: Editar', () => {
    const storage = memoryStorage();
    storage.setItem(EDIT_MODE_KEY, 'VIEW');
    expect(readEditMode(storage)).toBe('edit');
  });

  it('deck novo abre em Editar mesmo com Visualizar salvo; existente usa o salvo', () => {
    const storage = memoryStorage();
    saveEditMode('view', storage);
    expect(initialEditMode(true, storage)).toBe('edit');
    expect(initialEditMode(false, storage)).toBe('view');
  });

  it('falha do armazenamento não quebra: lê Editar e gravar não lança', () => {
    expect(readEditMode(broken)).toBe('edit');
    expect(() => saveEditMode('view', broken)).not.toThrow();
    expect(initialEditMode(false, broken)).toBe('edit');
  });
});
