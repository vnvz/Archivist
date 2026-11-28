import { describe, expect, it } from 'bun:test';
import type { Tournament, TournamentRound } from '../domain/tournament';
import {
  EMPTY_TOURNAMENT_FILTER,
  filterTournaments,
  gameRecord,
  matchRecord,
  tournamentStats,
} from './tournament-stats';

let seq = 0;
const r = (patch: Partial<TournamentRound>): TournamentRound => ({
  id: `r${seq++}`,
  label: '',
  stage: 'swiss',
  opponentName: '',
  opponentChampion: null,
  opponentDeckName: '',
  matchType: 'bo3',
  games: null,
  firstGameStart: null,
  result: 'win',
  comment: '',
  ...patch,
});
const champ = (name: string, cardId: string | null = null) => ({ cardId, name });
const dice = (iStarted: boolean) => ({ decidedBy: 'random' as const, iStarted });

describe('retrospecto', () => {
  it('bye conta como vitória (retrospecto e %), mostrado à parte', () => {
    const rec = matchRecord([
      r({ result: 'win' }),
      r({ result: 'bye' }),
      r({ result: 'loss' }),
      r({ result: 'draw' }),
    ]);
    expect(rec).toEqual({
      wins: 2,
      losses: 1,
      draws: 1,
      byes: 1,
      noShows: 0,
      matches: 4,
      winRate: 0.5,
    });
  });

  it('conjunto vazio: % nula', () => {
    expect(matchRecord([]).winRate).toBeNull();
    const s = tournamentStats([]);
    expect(s.record.matches).toBe(0);
    expect(s.dice.wonRate).toBeNull();
    expect(s.byChampion).toEqual([]);
  });

  it('placar em jogos: só rodadas com placar; bye como 2-0-0 (Bo3) e 1-0-0 (Bo1)', () => {
    const games = gameRecord([
      r({ games: { wins: 2, losses: 1, draws: 0 } }),
      r({ result: 'bye', matchType: 'bo3' }),
      r({ result: 'bye', matchType: 'bo1' }),
      r({ result: 'loss', games: null }),
    ]);
    expect(games).toEqual({ wins: 5, losses: 1, draws: 0, rounds: 3 });
  });
});

describe('por Champion adversário', () => {
  it('agrupa pela carta ou pelo nome digitado, sem juntar níveis; byes de fora', () => {
    const s = tournamentStats([
      r({ opponentChampion: champ('Silvie, Wilds Whisperer', 'lv2'), result: 'win' }),
      r({ opponentChampion: champ('Silvie, Wilds Whisperer', 'lv2'), result: 'loss' }),
      r({ opponentChampion: champ('Silvie, Slime Sovereign', 'lv3'), result: 'win' }),
      r({ opponentChampion: champ('Lorraine'), result: 'win' }),
      r({ opponentChampion: champ(' lorraine '), result: 'draw' }),
      r({ result: 'bye' }),
      r({ result: 'loss' }),
    ]);
    expect(s.byChampion.map((c) => [c.key, c.record.matches])).toEqual([
      ['name:lorraine', 2],
      ['card:lv2', 2],
      ['card:lv3', 1],
    ]);
    expect(s.withoutChampion).toBe(1);
  });
});

describe('dado e começar o jogo 1', () => {
  const rounds = [
    r({ firstGameStart: dice(true), result: 'win' }),
    r({ firstGameStart: dice(true), result: 'loss' }),
    r({ firstGameStart: dice(false), result: 'loss' }),
    r({
      stage: 'playoff',
      firstGameStart: { decidedBy: 'standing', iStarted: true },
      result: 'win',
    }),
    r({ firstGameStart: null, result: 'win' }),
    r({ result: 'bye' }),
  ];
  const s = tournamentStats(rounds);

  it('dado só em rodadas normais; mostra quantas ficaram de fora', () => {
    expect(s.dice.recorded).toBe(3);
    expect(s.dice.wonRate).toBeCloseTo(2 / 3);
    expect(s.dice.started).toMatchObject({ wins: 1, losses: 1 });
    expect(s.dice.notStarted).toMatchObject({ wins: 0, losses: 1 });
    // De fora: o playoff e a rodada sem registro (o bye nem conta como jogada).
    expect(s.dice.excluded).toBe(2);
  });

  it('começar o jogo 1 inclui o playoff', () => {
    expect(s.start.started.matches).toBe(3);
    expect(s.start.notStarted.matches).toBe(1);
    expect(s.start.excluded).toBe(1);
  });

  it('Bo1 × Bo3, sem os byes', () => {
    const t = tournamentStats([
      r({ matchType: 'bo1' }),
      r({ matchType: 'bo3', result: 'loss' }),
      r({ result: 'bye', matchType: 'bo1' }),
    ]);
    expect(t.byType.bo1.matches).toBe(1);
    expect(t.byType.bo3.matches).toBe(1);
  });
});

describe('filtros', () => {
  const t = (id: string, date: string, format: string, deck: string, name = id) =>
    ({
      id,
      date,
      format,
      name,
      deck: { deckId: null, name: deck, champion: null },
      createdAt: date,
      rounds: [],
    }) as unknown as Tournament;
  const list = [
    t('a', '2026-10-01', 'STANDARD', 'Slimes'),
    t('b', '2026-11-01', 'DRAFT', 'Arthur'),
    t('c', '2026-11-20', 'STANDARD', 'slimes', 'Copa Ação'),
  ];

  it('ordena por data (mais recente primeiro) e filtra por período, formato, deck e nome', () => {
    expect(filterTournaments(list, EMPTY_TOURNAMENT_FILTER).map((x) => x.id)).toEqual([
      'c',
      'b',
      'a',
    ]);
    expect(
      filterTournaments(list, { ...EMPTY_TOURNAMENT_FILTER, from: '2026-11-01' }).map((x) => x.id),
    ).toEqual(['c', 'b']);
    expect(
      filterTournaments(list, {
        ...EMPTY_TOURNAMENT_FILTER,
        format: 'STANDARD',
        deckName: 'SLIMES',
      }).map((x) => x.id),
    ).toEqual(['c', 'a']);
    expect(
      filterTournaments(list, { ...EMPTY_TOURNAMENT_FILTER, text: 'acao' }).map((x) => x.id),
    ).toEqual(['c']);
  });
});

describe('no show (2026-11-28)', () => {
  it('conta como vitória, à parte; fora do dado, de começar e do Champion', () => {
    const s = tournamentStats([
      r({ result: 'noShow', opponentChampion: champ('Lorraine') }),
      r({ result: 'loss', firstGameStart: dice(true), opponentChampion: champ('Lorraine') }),
    ]);
    expect(s.record).toMatchObject({ wins: 1, losses: 1, noShows: 1, byes: 0, matches: 2 });
    expect(s.byChampion[0]!.record.matches).toBe(1);
    expect(s.dice.excluded).toBe(0);
    expect(s.start.excluded).toBe(0);
    expect(s.byType.bo3.matches).toBe(1);
  });
});
