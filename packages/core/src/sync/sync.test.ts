import { describe, expect, it } from 'bun:test';
import { addCard } from '../domain/deck-ops';
import { createDeck, type Deck } from '../domain/deck';
import { MemoryDeckRepository } from '../domain/deck-repository';
import { addWant, createWantlist } from '../domain/wantlist';
import { MemoryWantlistRepository } from '../domain/wantlist-repository';
import { addTierItems, createTierlist } from '../domain/tierlist';
import { MemoryTierlistRepository } from '../domain/tierlist-repository';
import { addRound, createTournament, newRound } from '../domain/tournament-ops';
import { MemoryTournamentRepository } from '../domain/tournament-repository';
import { addToBinder, createBinder, setBinderFinish } from '../domain/binder';
import { MemoryBinderRepository } from '../domain/binder-repository';
import {
  binderSyncCollection,
  deckSyncCollection,
  tierlistSyncCollection,
  tournamentSyncCollection,
  wantlistSyncCollection,
} from './collections';
import {
  MemorySyncBaseStore,
  MemorySyncRemote,
  SyncRemoteError,
  planSync,
  refusedKey,
  sameContent,
  syncAll,
  type SyncChange,
  type SyncRemote,
} from './sync';

const NOW = '2026-11-18T00:00:00.000Z';
const USER = 'user-1';
// Cartas reais (packages/core/test/fixtures/catalog-cards.json).
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const SPIRIT = { cardId: 'LMyKyVC2O9', name: 'Spirit of Fire' };

/** Um navegador: repositórios locais e bases de sincronização próprios. */
function device(remote: SyncRemote, name: string) {
  const decks = new MemoryDeckRepository();
  const wantlists = new MemoryWantlistRepository();
  const bases = new MemorySyncBaseStore();
  const changes: SyncChange[] = [];
  let n = 0;
  const sync = (userId = USER) =>
    syncAll({
      userId,
      remote,
      bases,
      collections: [
        deckSyncCollection(decks, (c) => changes.push(c)),
        wantlistSyncCollection(wantlists, (c) => changes.push(c)),
      ],
      newId: () => `${name}-copy-${++n}`,
      copyName: (deckName) => `${deckName} (other device)`,
    });
  return { decks, wantlists, bases, changes, sync };
}

const deck = (id: string, name = 'Deck') => createDeck({ id, name, format: 'STANDARD', now: NOW });

async function deckNames(repo: MemoryDeckRepository) {
  return (await repo.list()).flatMap((r) => (r.kind === 'deck' ? [r.deck.name] : [])).sort();
}

async function getDeck(repo: MemoryDeckRepository, id: string): Promise<Deck> {
  const record = await repo.get(id);
  if (record?.kind !== 'deck') throw new Error(`deck ${id} missing`);
  return record.deck;
}

describe('syncAll', () => {
  it('primeiro login envia decks e wantlists locais; a segunda rodada não faz nada', async () => {
    const remote = new MemorySyncRemote();
    const a = device(remote, 'a');
    await a.decks.save(addCard(deck('d1', 'Fogo'), 'main', SLIME, 3), null);
    await a.wantlists.save(
      addWant(createWantlist({ id: 'w1', name: 'Trocas', now: NOW }), SPIRIT),
      null,
    );

    expect(await a.sync()).toEqual({
      uploaded: 2,
      downloaded: 0,
      deleted: 0,
      conflicts: 0,
      deferred: 0,
      refused: [],
    });
    expect([...remote.rows.keys()].length).toBe(2);
    expect(await a.sync()).toEqual({
      uploaded: 0,
      downloaded: 0,
      deleted: 0,
      conflicts: 0,
      deferred: 0,
      refused: [],
    });
  });

  it('outro dispositivo baixa, e edições e exclusões propagam', async () => {
    const remote = new MemorySyncRemote();
    const a = device(remote, 'a');
    const b = device(remote, 'b');
    await a.decks.save(deck('d1', 'Fogo'), null);
    await a.sync();

    expect((await b.sync()).downloaded).toBe(1);
    expect(await deckNames(b.decks)).toEqual(['Fogo']);
    expect(b.changes).toEqual([{ type: 'saved', id: 'd1', revision: 1 }]);

    const onA = await getDeck(a.decks, 'd1');
    await a.decks.save(addCard(onA, 'main', SLIME, 2), onA.revision);
    expect((await a.sync()).uploaded).toBe(1);
    expect((await b.sync()).downloaded).toBe(1);
    expect((await getDeck(b.decks, 'd1')).zones.main).toHaveLength(1);

    await b.decks.delete('d1');
    expect((await b.sync()).deleted).toBe(1);
    expect((await a.sync()).deleted).toBe(1);
    expect(await a.decks.get('d1')).toBeNull();
    // Exclusão completa dos dois lados: bases esquecidas, nada mais a fazer.
    expect(a.bases.records.size).toBe(0);
    expect(await b.sync()).toMatchObject({ uploaded: 0, downloaded: 0, deleted: 0 });
  });

  it('edição nos dois dispositivos guarda as duas versões (cópia), sem perder nada', async () => {
    const remote = new MemorySyncRemote();
    const a = device(remote, 'a');
    const b = device(remote, 'b');
    await a.decks.save(deck('d1', 'Fogo'), null);
    await a.sync();
    await b.sync();

    const onA = await getDeck(a.decks, 'd1');
    await a.decks.save(addCard(onA, 'main', SLIME), onA.revision);
    const onB = await getDeck(b.decks, 'd1');
    await b.decks.save({ ...addCard(onB, 'main', SPIRIT), name: 'Fogo B' }, onB.revision);

    await a.sync();
    expect((await b.sync()).conflicts).toBe(1);
    // B mantém a sua no id original e guarda a da nuvem (de A) como cópia.
    expect(await deckNames(b.decks)).toEqual(['Fogo (other device)', 'Fogo B']);
    await a.sync();
    expect(await deckNames(a.decks)).toEqual(['Fogo (other device)', 'Fogo B']);
    expect(await b.sync()).toMatchObject({ uploaded: 0, downloaded: 0, conflicts: 0 });
  });

  it('edição vence exclusão', async () => {
    const remote = new MemorySyncRemote();
    const a = device(remote, 'a');
    const b = device(remote, 'b');
    await a.decks.save(deck('d1'), null);
    await a.sync();
    await b.sync();

    await a.decks.delete('d1');
    await a.sync();
    const onB = await getDeck(b.decks, 'd1');
    await b.decks.save(addCard(onB, 'main', SLIME), onB.revision);
    expect((await b.sync()).uploaded).toBe(1);
    expect((await a.sync()).downloaded).toBe(1);
    expect((await getDeck(a.decks, 'd1')).zones.main).toHaveLength(1);
  });

  it('exclusão local antiga não apaga uma edição mais nova da nuvem', async () => {
    const remote = new MemorySyncRemote();
    const a = device(remote, 'a');
    const b = device(remote, 'b');
    await a.decks.save(deck('d1'), null);
    await a.sync();
    await b.sync();
    const onA = await getDeck(a.decks, 'd1');
    await a.decks.save(addCard(onA, 'main', SLIME), onA.revision);
    await a.sync();

    await b.decks.delete('d1'); // B ainda não viu a edição de A
    expect((await b.sync()).downloaded).toBe(1);
    expect((await getDeck(b.decks, 'd1')).zones.main).toHaveLength(1);
  });

  it('mesmo conteúdo sem base (ex.: entrou de novo) não vira conflito', async () => {
    const remote = new MemorySyncRemote();
    const a = device(remote, 'a');
    await a.decks.save(deck('d1'), null);
    await a.sync();
    a.bases.records.clear();
    expect(await a.sync()).toMatchObject({ uploaded: 0, conflicts: 0 });
    expect(a.bases.records.size).toBe(1);
  });

  it('registros ilegíveis ficam de fora; versão mais nova na nuvem não substitui o local', async () => {
    const remote = new MemorySyncRemote();
    const decks = new MemoryDeckRepository([['bad', { schemaVersion: 'x' }]]);
    const bases = new MemorySyncBaseStore();
    const sync = () =>
      syncAll({
        userId: USER,
        remote,
        bases,
        collections: [deckSyncCollection(decks)],
        newId: () => 'copy',
        copyName: (n) => n,
      });
    await decks.save(deck('d1'), null);
    await sync();
    expect([...remote.rows.values()].map((row) => row.id)).toEqual(['d1']);

    // Outro dispositivo, com o app mais novo, grava um formato desconhecido.
    await remote.update('deck', 'd1', { ...deck('d1'), schemaVersion: 999 }, 1);
    expect((await sync()).deferred).toBe(1);
    expect((await getDeck(decks, 'd1')).schemaVersion).not.toBe(999);
    expect(await decks.get('bad')).toMatchObject({ kind: 'unreadable' });
  });

  it('alteração local durante o download adia só aquele registro', async () => {
    const remote = new MemorySyncRemote();
    const a = device(remote, 'a');
    const b = device(remote, 'b');
    await a.decks.save(deck('d1'), null);
    await a.sync();
    await b.sync();
    const onA = await getDeck(a.decks, 'd1');
    await a.decks.save(addCard(onA, 'main', SLIME), onA.revision);
    await a.sync();

    // B grava no meio da sincronização (entre a leitura e o download).
    const repo = b.decks;
    const originalSave = repo.save.bind(repo);
    let raced = false;
    repo.save = async (value, expected) => {
      if (!raced) {
        raced = true;
        const current = await getDeck(repo, 'd1');
        await originalSave({ ...current, name: 'Editado' }, current.revision);
      }
      return originalSave(value, expected);
    };
    expect((await b.sync()).deferred).toBe(1);
    expect((await getDeck(b.decks, 'd1')).name).toBe('Editado');
  });

  it('bases são por conta: outra conta recebe os dados locais como novos', async () => {
    const remote = new MemorySyncRemote();
    const a = device(remote, 'a');
    await a.decks.save(deck('d1'), null);
    await a.sync('user-1');
    const other = new MemorySyncRemote();
    const sync = () =>
      syncAll({
        userId: 'user-2',
        remote: other,
        bases: a.bases,
        collections: [deckSyncCollection(a.decks)],
        newId: () => 'x',
        copyName: (n) => n,
      });
    expect((await sync()).uploaded).toBe(1);
    expect(a.bases.records.size).toBe(2);
  });

  it('erro da nuvem interrompe a rodada', async () => {
    const remote = new MemorySyncRemote();
    remote.heads = async () => {
      throw new SyncRemoteError('offline', 'network');
    };
    const a = device(remote, 'a');
    await a.decks.save(deck('d1'), null);
    await expect(a.sync()).rejects.toBeInstanceOf(SyncRemoteError);
  });
});

describe('planSync', () => {
  const head = (id: string, version: number, deleted = false) =>
    ({ kind: 'deck', id, version, deleted }) as const;
  const base = (id: string, version: number, revision: number) =>
    ({ userId: USER, kind: 'deck', id, version, revision }) as const;
  const local = (id: string, revision: number) =>
    ({ ok: true, value: { id, name: id, revision } }) as const;

  it('cobre os casos principais', () => {
    expect(
      planSync(
        [local('new', 1), local('same', 2), local('mine', 3), local('theirs', 2), local('both', 3)],
        [
          base('same', 5, 2),
          base('mine', 5, 2),
          base('theirs', 5, 2),
          base('both', 5, 2),
          base('gone', 5, 2),
        ],
        [
          head('same', 5),
          head('mine', 5),
          head('theirs', 6),
          head('both', 6),
          head('gone', 5),
          head('only', 1),
        ],
      ),
    ).toEqual([
      { type: 'reconcile', id: 'both' },
      { type: 'delete-remote', id: 'gone', baseVersion: 5 },
      { type: 'push', id: 'mine', baseVersion: 5 },
      { type: 'insert', id: 'new' },
      { type: 'pull', id: 'only' },
      { type: 'pull', id: 'theirs' },
    ]);
  });

  it('ignora registros locais ilegíveis', () => {
    expect(planSync([{ ok: false, id: 'x' }], [], [head('x', 3)])).toEqual([]);
  });
});

describe('sameContent', () => {
  it('ignora ordem das chaves, revisão e data de alteração', () => {
    expect(
      sameContent(
        { a: 1, b: [1, { c: 2, d: 3 }], revision: 1 },
        { b: [1, { d: 3, c: 2 }], a: 1, revision: 9 },
      ),
    ).toBe(true);
    expect(sameContent({ a: 1, updatedAt: 'x' }, { a: 1, updatedAt: 'y' })).toBe(true);
    expect(sameContent({ a: 1 }, { a: 2 })).toBe(false);
  });
});

describe('tierlists (kind novo, 2026-11-24)', () => {
  const tierlist = (id: string) =>
    addTierItems(
      createTierlist({
        id,
        name: 'Champions',
        subject: { kind: 'champions', filter: null },
        now: NOW,
      }),
      [SPIRIT],
    ).tierlist;

  it('sincroniza tierlists entre dispositivos', async () => {
    const remote = new MemorySyncRemote();
    const repoA = new MemoryTierlistRepository();
    const repoB = new MemoryTierlistRepository();
    const run = (repo: MemoryTierlistRepository, bases: MemorySyncBaseStore) =>
      syncAll({
        userId: USER,
        remote,
        bases,
        collections: [tierlistSyncCollection(repo)],
        newId: () => 'copy',
        copyName: (name) => `${name} (other device)`,
      });
    await repoA.save(tierlist('tl-1'), null);
    await run(repoA, new MemorySyncBaseStore());
    await run(repoB, new MemorySyncBaseStore());
    const record = await repoB.get('tl-1');
    expect(record?.kind).toBe('tierlist');
  });

  it('app antigo (sem a coleção de tierlists) não baixa nem apaga tierlists da nuvem', async () => {
    const remote = new MemorySyncRemote();
    const repo = new MemoryTierlistRepository();
    await repo.save(tierlist('tl-1'), null);
    await syncAll({
      userId: USER,
      remote,
      bases: new MemorySyncBaseStore(),
      collections: [tierlistSyncCollection(repo)],
      newId: () => 'copy',
      copyName: (name) => name,
    });
    const before = await remote.heads();
    // Outro aparelho com uma versão antiga: só decks e wantlists.
    const old = device(remote, 'old');
    await old.sync();
    await old.sync();
    expect(await remote.heads()).toEqual(before);
    expect(before.some((h) => h.kind === 'tierlist' && !h.deleted)).toBe(true);
  });
});

describe('torneios (kind novo, 2026-11-27)', () => {
  const tournament = (id: string) => {
    const t = createTournament({
      id,
      name: 'Liga',
      date: '2026-11-20',
      format: 'STANDARD',
      now: NOW,
    });
    return addRound(t, { ...newRound(t, 'r1'), result: 'loss' });
  };
  const run = (repo: MemoryTournamentRepository, remote: MemorySyncRemote) =>
    syncAll({
      userId: USER,
      remote,
      bases: new MemorySyncBaseStore(),
      collections: [tournamentSyncCollection(repo)],
      newId: () => 'copy',
      copyName: (name) => `${name} (other device)`,
    });

  it('sincroniza torneios entre dispositivos', async () => {
    const remote = new MemorySyncRemote();
    const repoA = new MemoryTournamentRepository();
    const repoB = new MemoryTournamentRepository();
    await repoA.save(tournament('t-1'), null);
    await run(repoA, remote);
    await run(repoB, remote);
    const record = await repoB.get('t-1');
    expect(record?.kind === 'tournament' && record.tournament.rounds[0]?.result).toBe('loss');
  });

  it('app antigo (sem a coleção de torneios) não baixa nem apaga torneios da nuvem', async () => {
    const remote = new MemorySyncRemote();
    const repo = new MemoryTournamentRepository();
    await repo.save(tournament('t-1'), null);
    await run(repo, remote);
    const before = await remote.heads();
    const old = device(remote, 'old');
    await old.sync();
    await old.sync();
    expect(await remote.heads()).toEqual(before);
    expect(before.some((h) => h.kind === 'tournament' && !h.deleted)).toBe(true);
  });
});

describe('binders (kind novo, 2026-12-03)', () => {
  // Spirit of Fire, DOA Alter #001 (ids reais).
  const binder = (id: string) =>
    addToBinder(createBinder({ id, name: 'Trade', now: NOW }), {
      ...SPIRIT,
      editionId: 'eslfpwkkbb',
    });
  const run = (
    repo: MemoryBinderRepository,
    remote: MemorySyncRemote,
    bases = new MemorySyncBaseStore(),
  ) =>
    syncAll({
      userId: USER,
      remote,
      bases,
      collections: [binderSyncCollection(repo)],
      newId: () => 'copy',
      copyName: (name) => `${name} (other device)`,
    });

  it('sincroniza binders entre dispositivos (acabamento e condição incluídos)', async () => {
    const remote = new MemorySyncRemote();
    const repoA = new MemoryBinderRepository();
    const repoB = new MemoryBinderRepository();
    const basesA = new MemorySyncBaseStore();
    const saved = await repoA.save(binder('b-1'), null);
    await run(repoA, remote, basesA);
    await run(repoB, remote);
    const key = saved.entries[0]!;
    await repoA.save(setBinderFinish(saved, key, 'curio-foil'), saved.revision);
    await run(repoA, remote, basesA);
    const repoC = new MemoryBinderRepository();
    await run(repoC, remote);
    const record = await repoC.get('b-1');
    expect(record?.kind === 'binder' && record.binder.entries[0]).toMatchObject({
      finish: 'curio-foil',
      condition: 'NM',
    });
    expect((await repoB.get('b-1'))?.kind).toBe('binder');
  });

  it('nunca envia um binder ilegível', async () => {
    const remote = new MemorySyncRemote();
    const repo = new MemoryBinderRepository([['b-x', { ...binder('b-x'), schemaVersion: 99 }]]);
    await run(repo, remote);
    expect(await remote.heads()).toEqual([]);
  });

  it('app antigo (sem a coleção de binders) não baixa nem apaga binders da nuvem', async () => {
    const remote = new MemorySyncRemote();
    const repo = new MemoryBinderRepository();
    await repo.save(binder('b-1'), null);
    await run(repo, remote);
    const before = await remote.heads();
    const old = device(remote, 'old');
    await old.sync();
    await old.sync();
    expect(await remote.heads()).toEqual(before);
    expect(before.some((h) => h.kind === 'binder' && !h.deleted)).toBe(true);
  });
});

/** Nuvem que recusa alguns registros, como o banco com a validação da spec 10. */
class RefusingRemote extends MemorySyncRemote {
  calls = 0;
  constructor(private readonly refuse: (id: string) => 'rejected' | 'quota' | null) {
    super();
  }
  override async insert(kind: Parameters<SyncRemote['insert']>[0], id: string, data: unknown) {
    this.calls++;
    const kindOf = this.refuse(id);
    if (kindOf) throw new SyncRemoteError('Invalid record', kindOf);
    return super.insert(kind, id, data);
  }
  override async update(
    kind: Parameters<SyncRemote['update']>[0],
    id: string,
    data: unknown,
    baseVersion: number,
  ) {
    this.calls++;
    const kindOf = data === null ? null : this.refuse(id);
    if (kindOf) throw new SyncRemoteError('Invalid record', kindOf);
    return super.update(kind, id, data, baseVersion);
  }
}

describe('registros recusados pela nuvem (spec 10)', () => {
  it('a recusa de um registro não interrompe a rodada; ele fica só no navegador', async () => {
    const remote = new RefusingRemote((id) => (id === 'ruim' ? 'rejected' : null));
    const a = device(remote, 'a');
    await a.decks.save(deck('ruim', 'Adulterado'), null);
    await a.decks.save(deck('bom', 'Normal'), null);
    const summary = await a.sync();
    expect(summary.uploaded).toBe(1);
    expect(summary.refused).toEqual([
      { kind: 'deck', id: 'ruim', name: 'Adulterado', revision: 1, reason: 'invalid' },
    ]);
    expect(await deckNames(a.decks)).toEqual(['Adulterado', 'Normal']);
    expect([...remote.rows.keys()].map((k) => k.split(' ')[1])).toEqual(['bom']);
  });

  it('não reenvia o mesmo registro na mesma revisão; uma edição libera o envio', async () => {
    let refuse = true;
    const remote = new RefusingRemote((id) => (id === 'd1' && refuse ? 'quota' : null));
    const a = device(remote, 'a');
    await a.decks.save(deck('d1', 'Grande'), null);
    const first = await a.sync();
    expect(first.refused.map((r) => r.reason)).toEqual(['quota']);
    const refused = new Map(first.refused.map((r) => [refusedKey(r.kind, r.id, r.revision), r]));

    remote.calls = 0;
    const again = await syncAll({
      userId: USER,
      remote,
      bases: a.bases,
      collections: [deckSyncCollection(a.decks)],
      newId: () => 'x',
      copyName: (n) => n,
      refused,
    });
    expect(remote.calls).toBe(0);
    expect(again.refused).toHaveLength(1);

    refuse = false;
    const current = await getDeck(a.decks, 'd1');
    await a.decks.save({ ...current, name: 'Menor' }, current.revision);
    const edited = await syncAll({
      userId: USER,
      remote,
      bases: a.bases,
      collections: [deckSyncCollection(a.decks)],
      newId: () => 'x',
      copyName: (n) => n,
      refused,
    });
    expect(edited.uploaded).toBe(1);
    expect(edited.refused).toEqual([]);
  });

  it('conflito com a versão local recusada: guarda a da nuvem numa cópia, uma vez só', async () => {
    const remote = new RefusingRemote(() => null);
    const a = device(remote, 'a');
    const b = device(remote, 'b');
    await a.decks.save(deck('d1', 'Original'), null);
    await a.sync();
    await b.sync();
    // Os dois editam; a versão de B passa a ser recusada pela nuvem.
    const inA = await getDeck(a.decks, 'd1');
    await a.decks.save({ ...inA, name: 'Versão A' }, inA.revision);
    await a.sync();
    const inB = await getDeck(b.decks, 'd1');
    await b.decks.save({ ...inB, name: 'Versão B' }, inB.revision);
    const refusing = new RefusingRemote((id) => (id === 'd1' ? 'rejected' : null));
    for (const [k, v] of remote.rows) refusing.rows.set(k, v);
    const syncB = () =>
      syncAll({
        userId: USER,
        remote: refusing,
        bases: b.bases,
        collections: [deckSyncCollection(b.decks)],
        newId: () => `copia-${Math.random()}`,
        copyName: (n) => `${n} (outro dispositivo)`,
      });
    const first = await syncB();
    expect(first.refused.map((r) => r.id)).toEqual(['d1']);
    expect(await deckNames(b.decks)).toEqual(['Versão A (outro dispositivo)', 'Versão B']);
    // Sem a lista de recusas (ex.: depois de recarregar a página): nenhuma cópia nova.
    await syncB();
    expect(await deckNames(b.decks)).toEqual(['Versão A (outro dispositivo)', 'Versão B']);
  });
});
