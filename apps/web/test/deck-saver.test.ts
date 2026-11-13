import { describe, expect, it } from 'bun:test';
import {
  DeckRepositoryError,
  MemoryDeckRepository,
  addCard,
  createDeck,
  type Deck,
  type DeckRepository,
} from '@ga-deckbuilder/core';
import { DeckSaver, type Scheduler } from '../src/persistence/deck-saver';

const NOW = '2026-11-13T00:00:00.000Z';
const SLIME = { cardId: 'm3zkl7lpvn', name: 'Slime Eruption' };
const LOST = { cardId: 'egbscxwjbq', name: 'Lost in Thought' };
const base = createDeck({ id: 'd1', name: 'D', format: 'STANDARD', now: NOW });

/** Relógio manual: executa os callbacks agendados quando pedido. */
function manualScheduler() {
  const queue: { callback: () => void; ms: number; cancelled: boolean }[] = [];
  const schedule: Scheduler = (callback, ms) => {
    const item = { callback, ms, cancelled: false };
    queue.push(item);
    return () => {
      item.cancelled = true;
    };
  };
  const active = () => queue.filter((item) => !item.cancelled);
  const runAll = async () => {
    const items = active();
    for (const item of items) {
      item.cancelled = true;
      item.callback();
    }
    await new Promise((r) => setTimeout(r, 0));
  };
  return { schedule, active, runAll };
}

/** Repositório que falha nas primeiras `n` gravações. */
class FlakyRepository extends MemoryDeckRepository {
  constructor(private failuresLeft: number) {
    super();
  }
  override async save(deck: Deck, expected: number | null): Promise<Deck> {
    if (this.failuresLeft > 0) {
      this.failuresLeft -= 1;
      throw new DeckRepositoryError('storage', 'Cota esgotada (simulado).');
    }
    return super.save(deck, expected);
  }
}

async function storedDeck(repo: DeckRepository) {
  const record = await repo.get('d1');
  if (record?.kind !== 'deck') throw new Error('deck não gravado');
  return record.deck;
}

describe('DeckSaver', () => {
  it('agrupa alterações rápidas em uma gravação após o atraso', async () => {
    const repo = new MemoryDeckRepository();
    await repo.save(base, null);
    const clock = manualScheduler();
    const saver = new DeckSaver(repo, 1, { schedule: clock.schedule, delayMs: 400 });

    const a = addCard(base, 'main', SLIME, 1);
    const b = addCard(a, 'main', SLIME, 1);
    saver.update(a);
    saver.update(b);
    expect(saver.getStatus().state).toBe('pending');
    expect(clock.active()).toHaveLength(1);
    expect(clock.active()[0]?.ms).toBe(400);

    await clock.runAll();
    expect(saver.getStatus()).toEqual({ state: 'saved', message: null, revision: 2 });
    expect((await storedDeck(repo)).zones.main[0]?.quantity).toBe(2);
    expect(saver.hasUnsavedChanges()).toBe(false);
  });

  it('flush grava na hora e grava de novo o que chegou durante a gravação', async () => {
    const repo = new MemoryDeckRepository();
    await repo.save(base, null);
    const clock = manualScheduler();
    const saved: number[] = [];
    const saver = new DeckSaver(repo, 1, {
      schedule: clock.schedule,
      onSaved: (deck) => saved.push(deck.revision),
    });

    saver.update(addCard(base, 'main', SLIME, 1));
    const first = saver.flush();
    saver.update(addCard(addCard(base, 'main', SLIME, 1), 'main', LOST, 2));
    await first;
    await saver.flush();

    expect(saved).toEqual([2, 3]);
    expect((await storedDeck(repo)).zones.main).toHaveLength(2);
    expect(saver.getStatus().state).toBe('saved');
  });

  it('mantém as alterações e tenta de novo com espera crescente após falhas', async () => {
    const repo = new FlakyRepository(2);
    const clock = manualScheduler();
    const saver = new DeckSaver(repo, null, {
      schedule: clock.schedule,
      retryDelaysMs: [1000, 5000],
    });

    saver.update(addCard(base, 'main', SLIME, 4));
    await clock.runAll(); // 1ª tentativa falha
    expect(saver.getStatus().state).toBe('error');
    expect(saver.getStatus().message).toContain('Cota esgotada');
    expect(saver.hasUnsavedChanges()).toBe(true);
    expect(clock.active()[0]?.ms).toBe(1000);

    await clock.runAll(); // 2ª falha
    expect(clock.active()[0]?.ms).toBe(5000);

    await clock.runAll(); // 3ª grava
    expect(saver.getStatus()).toEqual({ state: 'saved', message: null, revision: 1 });
    expect(countMain(await storedDeck(repo))).toBe(4);
  });

  it('para em conflito e permite sobrescrever com a versão desta aba', async () => {
    const repo = new MemoryDeckRepository();
    await repo.save(base, null);
    const clock = manualScheduler();
    const saver = new DeckSaver(repo, 1, { schedule: clock.schedule });

    // Outra aba grava antes.
    await repo.save(addCard(base, 'main', LOST, 1), 1);

    const mine = addCard(base, 'main', SLIME, 4);
    saver.update(mine);
    await clock.runAll();
    expect(saver.getStatus().state).toBe('conflict');
    expect(saver.hasUnsavedChanges()).toBe(true);

    // Novas edições em conflito não disparam gravações.
    saver.update(addCard(mine, 'main', SLIME, 1));
    expect(clock.active()).toHaveLength(0);

    await saver.overwrite(addCard(mine, 'main', SLIME, 1));
    expect(saver.getStatus()).toEqual({ state: 'saved', message: null, revision: 3 });
    expect(countMain(await storedDeck(repo))).toBe(5);
  });

  it('fica somente leitura se o registro gravado não pode ser sobrescrito', async () => {
    const repo = new MemoryDeckRepository([['d1', { ...base, schemaVersion: 99 }]]);
    const clock = manualScheduler();
    const saver = new DeckSaver(repo, 0, { schedule: clock.schedule });
    saver.update(addCard(base, 'main', SLIME, 1));
    await clock.runAll();
    expect(saver.getStatus().state).toBe('read-only');
  });

  it('notifica os assinantes a cada mudança de estado', async () => {
    const repo = new MemoryDeckRepository();
    const clock = manualScheduler();
    const saver = new DeckSaver(repo, null, { schedule: clock.schedule });
    const states: string[] = [];
    saver.subscribe(() => states.push(saver.getStatus().state));
    saver.update(base);
    await clock.runAll();
    expect(states).toEqual(['pending', 'saving', 'saved']);
  });
});

function countMain(deck: Deck) {
  return deck.zones.main.reduce((sum, e) => sum + e.quantity, 0);
}
