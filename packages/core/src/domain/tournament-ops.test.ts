import { describe, expect, it } from 'bun:test';
import { TOURNAMENT_LIMITS, type Tournament, type TournamentRound } from './tournament';
import {
  TournamentOperationError,
  addRound,
  byeWouldClear,
  clearForBye,
  clearForNoShow,
  noShowWouldClear,
  setTournamentFinished,
  createTournament,
  duplicateTournament,
  gamesProblem,
  moveRound,
  newRound,
  normalizeRound,
  removeRound,
  roundNumber,
  scoreMismatch,
  setFirstGameStart,
  setRoundStage,
  setTournamentList,
  updateRound,
  updateTournament,
} from './tournament-ops';

const NOW = '2026-11-27T12:00:00.000Z';
const base = () =>
  createTournament({
    id: 't1',
    name: '  Liga  local ',
    date: '2026-11-20',
    format: 'STANDARD',
    now: NOW,
  });

function withRounds(n: number): Tournament {
  let t = base();
  for (let i = 1; i <= n; i++) t = addRound(t, newRound(t, `r${i}`));
  return t;
}

const round = (patch: Partial<TournamentRound> = {}): TournamentRound => ({
  ...newRound(base(), 'r'),
  ...patch,
});

describe('torneio', () => {
  it('cria com nome normalizado e valida a data', () => {
    expect(base().name).toBe('Liga local');
    expect(() =>
      createTournament({ id: 'x', name: 'A', date: '2026-02-30', format: 'STANDARD', now: NOW }),
    ).toThrow(TournamentOperationError);
    expect(() =>
      createTournament({ id: 'x', name: '  ', date: '2026-02-01', format: 'STANDARD', now: NOW }),
    ).toThrow(TournamentOperationError);
  });

  it('respeita limites de texto e de jogadores', () => {
    const t = base();
    expect(() => updateTournament(t, { notes: 'x'.repeat(TOURNAMENT_LIMITS.notes + 1) })).toThrow();
    expect(() => updateTournament(t, { playerCount: 1 })).toThrow();
    expect(updateTournament(t, { placement: ' 3º ', playerCount: 32 })).toMatchObject({
      placement: '3º',
      playerCount: 32,
    });
  });

  it('decklist preenche nome e Champion só se estiverem vazios', () => {
    const list = { kind: 'decklist' as const, code: 'GADB1;X', sourceDeckId: 'd1', savedAt: NOW };
    const from = { deckId: 'd1', name: 'Silvie Slime', champion: 'Silvie' };
    expect(setTournamentList(base(), list, from).deck).toEqual(from);
    const named = updateTournament(base(), {});
    const keep = setTournamentList(
      { ...named, deck: { deckId: null, name: 'Meu', champion: null } },
      list,
      from,
    );
    expect(keep.deck).toEqual({ deckId: 'd1', name: 'Meu', champion: 'Silvie' });
  });

  it('duplicar copia sem rodadas por padrão e nunca a foto', () => {
    const t = {
      ...withRounds(2),
      list: {
        kind: 'photo' as const,
        photoId: 'p',
        mime: 'image/webp' as const,
        width: 1,
        height: 1,
        bytes: 1,
        savedAt: NOW,
      },
    };
    const copy = duplicateTournament(t, { id: 't2', name: 'Cópia', now: NOW });
    expect(copy.rounds).toEqual([]);
    expect(copy.list).toBeNull();
    expect(
      duplicateTournament(t, { id: 't3', name: 'C', now: NOW, withRounds: true }).rounds,
    ).toHaveLength(2);
  });
});

describe('rodadas', () => {
  it('adiciona herdando a fase e o tipo da anterior; limite de 30', () => {
    let t = base();
    t = addRound(t, { ...newRound(t, 'a'), stage: 'playoff', matchType: 'bo1' });
    expect(newRound(t, 'b')).toMatchObject({ stage: 'playoff', matchType: 'bo1' });
    const full = withRounds(TOURNAMENT_LIMITS.rounds);
    expect(() => addRound(full, newRound(full, 'z'))).toThrow(TournamentOperationError);
  });

  it('mover renumera os rótulos padrão e preserva os editados', () => {
    let t = withRounds(3);
    t = updateRound(t, { ...t.rounds[2]!, label: 'Top 8' });
    t = moveRound(t, 'r3', 0);
    expect(t.rounds.map((r) => r.id)).toEqual(['r3', 'r1', 'r2']);
    expect(t.rounds[0]!.label).toBe('Top 8');
    expect(roundNumber(t, 'r1')).toBe(2);
    t = removeRound(t, 'r1');
    expect(roundNumber(t, 'r2')).toBe(2);
    expect(() => removeRound(t, 'nope')).toThrow(TournamentOperationError);
  });

  it('placar coerente com o tipo (Bo1 até 1 jogo; Bo3 até 3, ninguém passa de 2)', () => {
    expect(gamesProblem('bo1', { wins: 1, losses: 0, draws: 0 })).toBeNull();
    expect(gamesProblem('bo1', { wins: 1, losses: 1, draws: 0 })).toBe('bo1-total');
    expect(gamesProblem('bo3', { wins: 2, losses: 1, draws: 0 })).toBeNull();
    expect(gamesProblem('bo3', { wins: 3, losses: 0, draws: 0 })).toBe('bo3-two');
    expect(gamesProblem('bo3', { wins: 2, losses: 1, draws: 1 })).toBe('bo3-total');
    expect(() =>
      normalizeRound(round({ matchType: 'bo1', games: { wins: 2, losses: 0, draws: 0 } })),
    ).toThrow();
  });

  it('placar incoerente com o resultado só avisa, não corrige', () => {
    const r = round({ result: 'loss', games: { wins: 2, losses: 1, draws: 0 } });
    expect(scoreMismatch(r)).toBe(true);
    expect(normalizeRound(r).result).toBe('loss');
    expect(scoreMismatch(round({ result: 'win', games: { wins: 2, losses: 1, draws: 0 } }))).toBe(
      false,
    );
    expect(scoreMismatch(round({ result: 'draw', games: { wins: 1, losses: 1, draws: 1 } }))).toBe(
      false,
    );
    expect(scoreMismatch(round({ result: 'win', games: null }))).toBe(false);
  });

  it('bye limpa oponente, Champion, deck, quem começou e placar; mantém o comentário', () => {
    const filled = round({
      opponentName: 'Ana',
      opponentChampion: { cardId: 'c1', name: 'Silvie' },
      opponentDeckName: 'Slimes',
      games: { wins: 2, losses: 0, draws: 0 },
      firstGameStart: { decidedBy: 'random', iStarted: true },
      comment: 'Faltou gente',
    });
    expect(byeWouldClear(filled)).toBe(true);
    const bye = clearForBye(filled);
    expect(bye).toMatchObject({
      result: 'bye',
      opponentName: '',
      opponentChampion: null,
      opponentDeckName: '',
      games: null,
      firstGameStart: null,
      comment: 'Faltou gente',
    });
    expect(byeWouldClear(bye)).toBe(false);
    expect(normalizeRound({ ...filled, result: 'bye' }).opponentName).toBe('');
  });

  it('trocar a fase ajusta decidedBy e mantém iStarted', () => {
    const r = setFirstGameStart(round({ stage: 'swiss' }), true);
    expect(r.firstGameStart).toEqual({ decidedBy: 'random', iStarted: true });
    const playoff = setRoundStage(r, 'playoff');
    expect(playoff.firstGameStart).toEqual({ decidedBy: 'standing', iStarted: true });
    expect(setFirstGameStart(playoff, null).firstGameStart).toBeNull();
    // normalizeRound também corrige um decidedBy fora da fase.
    expect(normalizeRound({ ...r, stage: 'playoff' }).firstGameStart?.decidedBy).toBe('standing');
  });

  it('limites de texto da rodada', () => {
    expect(() => normalizeRound(round({ comment: 'x'.repeat(501) }))).toThrow();
    expect(() => normalizeRound(round({ opponentName: 'x'.repeat(61) }))).toThrow();
    expect(
      normalizeRound(round({ opponentChampion: { cardId: null, name: '   ' } })).opponentChampion,
    ).toBeNull();
  });
});

describe('no show e finalizar (2026-11-28)', () => {
  it('no show limpa placar e quem começou, mas guarda o oponente', () => {
    const filled = round({
      opponentName: 'Ana',
      opponentChampion: { cardId: 'c1', name: 'Silvie' },
      games: { wins: 2, losses: 0, draws: 0 },
      firstGameStart: { decidedBy: 'random', iStarted: true },
    });
    expect(noShowWouldClear(filled)).toBe(true);
    const ns = clearForNoShow(filled);
    expect(ns).toMatchObject({
      result: 'noShow',
      games: null,
      firstGameStart: null,
      opponentName: 'Ana',
    });
    expect(ns.opponentChampion?.name).toBe('Silvie');
    expect(normalizeRound({ ...filled, result: 'noShow' }).games).toBeNull();
    expect(scoreMismatch({ ...filled, result: 'noShow' })).toBe(false);
  });

  it('torneio novo começa aberto; finalizar e reabrir; a cópia sai aberta', () => {
    const t = base();
    expect(t.finished).toBe(false);
    const done = setTournamentFinished(t, true);
    expect(done.finished).toBe(true);
    expect(setTournamentFinished(done, true)).toBe(done);
    expect(duplicateTournament(done, { id: 'x', name: 'C', now: NOW }).finished).toBe(false);
  });
});
