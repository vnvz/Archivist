import { describe, expect, it } from 'bun:test';
import { DeckRepositoryError } from './deck-repository';
import { addTierItems, createTierlist, moveTierItem, TIERLIST_SCHEMA_VERSION } from './tierlist';
import { MemoryTierlistRepository, parseStoredTierlist } from './tierlist-repository';

const sample = () =>
  moveTierItem(
    addTierItems(
      createTierlist({
        id: 'tl',
        name: 'Champions',
        subject: { kind: 'champions', filter: null },
        now: '2026-11-24T00:00:00Z',
      }),
      [
        { cardId: 'aaaaaaaaaa', name: 'A' },
        { cardId: 'bbbbbbbbbb', name: 'B' },
      ],
    ).tierlist,
    'aaaaaaaaaa',
    't1',
  );

describe('parseStoredTierlist', () => {
  it('lê o que grava (ida e volta por JSON)', () => {
    const result = parseStoredTierlist(JSON.parse(JSON.stringify(sample())));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.tierlist).toEqual(sample());
      expect(result.migrated).toBe(false);
    }
  });

  it('versão mais nova: ilegível como "future-version" (não descarta)', () => {
    const result = parseStoredTierlist({ ...sample(), schemaVersion: TIERLIST_SCHEMA_VERSION + 1 });
    expect(result).toMatchObject({ ok: false, problem: 'future-version' });
  });

  it('corrompido: ilegível, com a causa', () => {
    expect(parseStoredTierlist(null)).toMatchObject({ ok: false, problem: 'invalid' });
    expect(parseStoredTierlist({ ...sample(), tiers: [] })).toMatchObject({ ok: false });
    expect(
      parseStoredTierlist({ ...sample(), tiers: [{ id: 't1', label: 'S', color: 'vermelho' }] }),
    ).toMatchObject({ ok: false });
    expect(parseStoredTierlist({ ...sample(), unranked: 'x' })).toMatchObject({ ok: false });
  });

  it('carta repetida fica só na primeira posição; tier órfão vai para "Sem tier"', () => {
    const raw = JSON.parse(JSON.stringify(sample()));
    raw.unranked.push({ cardId: 'aaaaaaaaaa', nameSnapshot: 'A', editionId: null });
    raw.placements['velho'] = [{ cardId: 'cccccccccc', nameSnapshot: 'C', editionId: null }];
    const result = parseStoredTierlist(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.migrated).toBe(true);
    expect(result.tierlist.placements['t1']!.map((i) => i.cardId)).toEqual(['aaaaaaaaaa']);
    expect(result.tierlist.unranked.map((i) => i.cardId)).toEqual(['bbbbbbbbbb', 'cccccccccc']);
  });

  it('filtro salvo com campos estranhos volta ao padrão sem invalidar', () => {
    const raw = {
      ...sample(),
      subject: {
        kind: 'cards',
        filter: { query: { types: ['ALLY', 3], costKind: 'x' }, levels: [1, 'a'] },
      },
    };
    const result = parseStoredTierlist(raw);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.tierlist.subject.filter?.query.types).toEqual(['ALLY']);
      expect(result.tierlist.subject.filter?.query.costKind).toBe('any');
      expect(result.tierlist.subject.filter?.levels).toEqual([1]);
    }
  });
});

describe('MemoryTierlistRepository', () => {
  it('revisão: cria com 1, exige a atual, recusa ilegível', async () => {
    const repo = new MemoryTierlistRepository([['quebrada', { schemaVersion: 1 }]]);
    const saved = await repo.save(sample(), null);
    expect(saved.revision).toBe(1);
    await expect(repo.save(saved, 0)).rejects.toBeInstanceOf(DeckRepositoryError);
    expect((await repo.save(saved, 1)).revision).toBe(2);
    const list = await repo.list();
    expect(list.map((r) => r.kind).sort()).toEqual(['tierlist', 'unreadable']);
    await expect(repo.save({ ...sample(), id: 'quebrada' }, null)).rejects.toBeInstanceOf(
      DeckRepositoryError,
    );
  });
});
