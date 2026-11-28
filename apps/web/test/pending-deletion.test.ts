import { afterEach, describe, expect, it } from 'bun:test';
import {
  commitDeletion,
  deletionStateForTests,
  requestDeletion,
  resetPendingDeletionForTests,
  undoDeletion,
} from '../src/ui/pending-deletion';

/** Estado global de módulo: cada teste começa do zero. */
afterEach(() => resetPendingDeletionForTests());

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('exclusão com Desfazer', () => {
  it('Desfazer não apaga nada', async () => {
    let deleted = 0;
    requestDeletion({
      id: 'a',
      text: 'A',
      failedText: 'falhou A',
      commit: async () => void deleted++,
    });
    undoDeletion();
    commitDeletion(); // nada pendente: não faz nada
    await tick();
    expect(deleted).toBe(0);
  });

  it('fechar o aviso grava a exclusão uma vez só', async () => {
    let deleted = 0;
    requestDeletion({
      id: 'a',
      text: 'A',
      failedText: 'falhou A',
      commit: async () => void deleted++,
    });
    commitDeletion();
    commitDeletion();
    await tick();
    expect(deleted).toBe(1);
  });

  it('uma exclusão nova grava a anterior na hora', async () => {
    const deleted: string[] = [];
    requestDeletion({
      id: 'a',
      text: 'A',
      failedText: 'falhou A',
      commit: async () => void deleted.push('a'),
    });
    requestDeletion({
      id: 'b',
      text: 'B',
      failedText: 'falhou B',
      commit: async () => void deleted.push('b'),
    });
    await tick();
    expect(deleted).toEqual(['a']);
    undoDeletion();
    await tick();
    expect(deleted).toEqual(['a']);
  });

  it('esconde na hora; Desfazer mostra de novo', () => {
    requestDeletion({ id: 'a', text: 'A', failedText: 'falhou A', commit: async () => {} });
    expect(deletionStateForTests().hidden.has('a')).toBe(true);
    undoDeletion();
    expect(deletionStateForTests().hidden.has('a')).toBe(false);
  });

  it('se a gravação falhar, o item volta e o aviso de falha aparece', async () => {
    requestDeletion({
      id: 'a',
      text: 'A',
      failedText: 'falhou A',
      commit: () => Promise.reject(new Error('quota')),
    });
    commitDeletion();
    await tick();
    const state = deletionStateForTests();
    expect(state.hidden.has('a')).toBe(false);
    expect(state.failure?.text).toBe('falhou A');
  });
});
