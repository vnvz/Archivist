import { describe, expect, it } from 'bun:test';
import { countZone, createDeck } from './deck';
import { addCard, duplicateDeck, setFavorite } from './deck-ops';
import {
  DeckOrganizeError,
  MAX_VERSIONS,
  collectOrganization,
  deleteVersion,
  diffDeckContents,
  matchesOrganization,
  normalizeTags,
  restoreVersion,
  saveVersion,
  setFolder,
  setTags,
} from './deck-organize';

// IDs e nomes reais (packages/core/test/fixtures/catalog-cards.json).
const SPIRIT = { cardId: 'LMyKyVC2O9', name: 'Spirit of Fire' };
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const LOST = { cardId: 'egbscxwjbq', name: 'Lost in Thought' };
const NOW = '2026-11-13T00:00:00.000Z';
const deck = (id = 'd1', format = 'STANDARD') =>
  createDeck({ id, name: 'Teste', format, now: NOW });

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof DeckOrganizeError ? error.code : 'other';
  }
  return null;
};

describe('pastas', () => {
  it('normaliza espaços; vazio = sem pasta; mesmo valor devolve o mesmo objeto', () => {
    const d = setFolder(deck(), '  Torneios   2026 ');
    expect(d.folder).toBe('Torneios 2026');
    expect(setFolder(d, 'Torneios 2026')).toBe(d);
    expect(setFolder(d, '   ').folder).toBeNull();
    expect(code(() => setFolder(d, 'x'.repeat(41)))).toBe('invalid-folder');
  });
});

describe('tags', () => {
  it('remove vazias e repetidas sem diferenciar maiúsculas, mantendo a primeira grafia', () => {
    expect(normalizeTags([' Slime ', 'slime', '', 'Aggro  rápido'])).toEqual([
      'Slime',
      'Aggro rápido',
    ]);
    const d = setTags(deck(), ['Slime']);
    expect(setTags(d, ['Slime'])).toBe(d);
    expect(code(() => setTags(d, ['x'.repeat(31)]))).toBe('invalid-tag');
    expect(
      code(() =>
        setTags(
          d,
          Array.from({ length: 21 }, (_, i) => `t${i}`),
        ),
      ),
    ).toBe('too-many');
  });

  it('cópia mantém pasta e tags, mas não favorito nem versões', () => {
    let d = setTags(setFolder(setFavorite(deck(), true), 'Casual'), ['Slime']);
    d = saveVersion(d, { id: 'v1', label: '', now: NOW });
    const copy = duplicateDeck(d, { id: 'd2', name: 'Cópia', now: NOW });
    expect(copy.folder).toBe('Casual');
    expect(copy.tags).toEqual(['Slime']);
    expect(copy.favorite).toBe(false);
    expect(copy.versions).toEqual([]);
  });
});

describe('collectOrganization / matchesOrganization', () => {
  const a = setTags(setFolder(deck('a'), 'Torneios'), ['Slime', 'Aggro']);
  const b = setTags(setFolder(deck('b'), 'torneios'), ['slime']);
  const c = deck('c');

  it('lista pastas e tags usadas, com contagem e sem duplicar por maiúsculas', () => {
    const org = collectOrganization([a, b, c]);
    expect(org.folders).toEqual([{ name: 'Torneios', count: 2 }]);
    expect(org.tags).toEqual([
      { name: 'Aggro', count: 1 },
      { name: 'Slime', count: 2 },
    ]);
  });

  it('filtra por pasta (qualquer, sem pasta, uma pasta) e por todas as tags', () => {
    const ids = (folder: string | null | undefined, tags: string[]) =>
      [a, b, c].filter((d) => matchesOrganization(d, folder, tags)).map((d) => d.id);
    expect(ids(undefined, [])).toEqual(['a', 'b', 'c']);
    expect(ids(null, [])).toEqual(['c']);
    expect(ids('TORNEIOS', [])).toEqual(['a', 'b']);
    expect(ids(undefined, ['slime', 'aggro'])).toEqual(['a']);
  });
});

describe('versões', () => {
  const v0 = addCard(addCard(deck(), 'main', SLIME, 4), 'material', SPIRIT);

  it('salva o conteúdo atual; editar depois não altera a versão', () => {
    const saved = saveVersion(v0, { id: 'v1', label: '  antes  ', now: NOW });
    expect(saved.versions).toHaveLength(1);
    expect(saved.versions[0]?.label).toBe('antes');
    const edited = addCard(saved, 'main', LOST, 2);
    expect(countZone(edited, 'main')).toBe(6);
    expect(edited.versions[0]?.zones.main).toHaveLength(1);
  });

  it('restaura formato e zonas, mantendo as versões', () => {
    const saved = saveVersion(v0, { id: 'v1', label: '', now: NOW });
    const edited = addCard(saved, 'main', LOST, 2);
    const restored = restoreVersion(edited, 'v1');
    expect(countZone(restored, 'main')).toBe(4);
    expect(restored.versions).toBe(edited.versions);
    expect(code(() => restoreVersion(edited, 'nada'))).toBe('not-found');
  });

  it('exclui uma versão e respeita o limite', () => {
    const saved = saveVersion(v0, { id: 'v1', label: '', now: NOW });
    expect(deleteVersion(saved, 'v1').versions).toEqual([]);
    expect(deleteVersion(saved, 'nada')).toBe(saved);
    let full = v0;
    for (let i = 0; i < MAX_VERSIONS; i++)
      full = saveVersion(full, { id: `v${i}`, label: '', now: NOW });
    expect(code(() => saveVersion(full, { id: 'x', label: '', now: NOW }))).toBe('too-many');
  });
});

describe('diffDeckContents', () => {
  it('lista só o que mudou, por zona, com antes e depois', () => {
    const before = addCard(addCard(deck(), 'main', SLIME, 4), 'main', LOST, 2);
    const after = addCard(addCard(deck(), 'main', SLIME, 3), 'sideboard', LOST, 1);
    const diff = diffDeckContents(before, after);
    expect(diff.formatChanged).toBe(false);
    expect(diff.zones).toEqual([
      {
        zone: 'main',
        lines: [
          { cardId: LOST.cardId, name: 'Lost in Thought', before: 2, after: 0 },
          { cardId: SLIME.cardId, name: 'Slime Eruption', before: 4, after: 3 },
        ],
      },
      {
        zone: 'sideboard',
        lines: [{ cardId: LOST.cardId, name: 'Lost in Thought', before: 0, after: 1 }],
      },
    ]);
    expect(diffDeckContents(before, before).zones).toEqual([]);
  });
});
