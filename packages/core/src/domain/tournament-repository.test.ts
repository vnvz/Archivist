import { describe, expect, it } from 'bun:test';
import { DeckRepositoryError } from './deck-repository';
import { addRound, createTournament, newRound } from './tournament-ops';
import {
  MemoryTournamentRepository,
  parseStoredTournament,
  prepareTournamentSave,
} from './tournament-repository';

const NOW = '2026-11-27T12:00:00.000Z';
const sample = () => {
  const t = createTournament({
    id: 't1',
    name: 'Liga',
    date: '2026-11-20',
    format: 'STANDARD',
    now: NOW,
  });
  return addRound(t, {
    ...newRound(t, 'r1'),
    opponentChampion: { cardId: 'GKEpAulogu', name: 'Silvie, Loved by All' },
    games: { wins: 2, losses: 1, draws: 0 },
    firstGameStart: { decidedBy: 'random', iStarted: true },
  });
};

describe('esquema do torneio', () => {
  it('lê o que grava (ida e volta)', () => {
    const t = sample();
    const parsed = parseStoredTournament(JSON.parse(JSON.stringify(t)));
    expect(parsed).toEqual({ ok: true, tournament: t, migrated: false });
  });

  it('campos opcionais ausentes viram vazios', () => {
    const raw = JSON.parse(JSON.stringify(sample()));
    delete raw.location;
    delete raw.notes;
    delete raw.rounds[0].comment;
    const parsed = parseStoredTournament(raw);
    expect(parsed.ok && parsed.tournament.location).toBe('');
    expect(parsed.ok && parsed.tournament.rounds[0]!.comment).toBe('');
  });

  it('registro corrompido é ilegível (com o caminho do problema), nunca descartado', () => {
    const raw = JSON.parse(JSON.stringify(sample()));
    raw.rounds[0].result = 'won';
    const parsed = parseStoredTournament(raw);
    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.problem).toBe('invalid');
    expect(!parsed.ok && parsed.message).toContain('rounds[0].result');
    for (const bad of [null, 1, 'x', { schemaVersion: 1 }]) {
      expect(parseStoredTournament(bad).ok).toBe(false);
    }
  });

  it('versão 1 (0.13.0) é lida como aberta e marcada como migrada', () => {
    const raw = JSON.parse(JSON.stringify(sample()));
    raw.schemaVersion = 1;
    delete raw.finished;
    const parsed = parseStoredTournament(raw);
    expect(parsed.ok && parsed.tournament.finished).toBe(false);
    expect(parsed.ok && parsed.migrated).toBe(true);
    expect(parsed.ok && parsed.tournament.schemaVersion).toBe(2);
  });

  it('no show e finalizado (versão 2): ida e volta', () => {
    const raw = JSON.parse(JSON.stringify({ ...sample(), finished: true }));
    raw.rounds[0].result = 'noShow';
    const parsed = parseStoredTournament(raw);
    expect(parsed.ok && parsed.tournament.finished).toBe(true);
    expect(parsed.ok && parsed.tournament.rounds[0]!.result).toBe('noShow');
  });

  it('versão mais nova é recusada como "future-version"', () => {
    const parsed = parseStoredTournament({ ...sample(), schemaVersion: 99 });
    expect(!parsed.ok && parsed.problem).toBe('future-version');
  });

  it('foto e decklist na lista usada', () => {
    const photo = {
      kind: 'photo',
      photoId: 'abc-1',
      mime: 'image/webp',
      width: 1200,
      height: 1600,
      bytes: 500000,
      savedAt: NOW,
    };
    expect(parseStoredTournament({ ...sample(), list: photo }).ok).toBe(true);
    expect(parseStoredTournament({ ...sample(), list: { ...photo, mime: 'image/png' } }).ok).toBe(
      false,
    );
    expect(parseStoredTournament({ ...sample(), list: { ...photo, photoId: '../x' } }).ok).toBe(
      false,
    );
    const deck = { kind: 'decklist', code: 'GADB1;A;STANDARD', sourceDeckId: null, savedAt: NOW };
    expect(parseStoredTournament({ ...sample(), list: deck }).ok).toBe(true);
  });
});

describe('repositório de torneios', () => {
  it('revisão: cria com 1, recusa conflito e registro ilegível', async () => {
    const repo = new MemoryTournamentRepository([['bad', { schemaVersion: 1 }]]);
    const saved = await repo.save(sample(), null);
    expect(saved.revision).toBe(1);
    await expect(repo.save(saved, 0)).rejects.toBeInstanceOf(DeckRepositoryError);
    expect((await repo.save(saved, 1)).revision).toBe(2);
    expect(() =>
      prepareTournamentSave({ schemaVersion: 1 }, { ...sample(), id: 'bad' }, 1),
    ).toThrow(DeckRepositoryError);
    const records = await repo.list();
    expect(records.map((r) => r.kind).sort()).toEqual(['tournament', 'unreadable']);
  });
});
