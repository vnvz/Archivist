import type { FormatId } from '../domain/card';
import { byeGames } from '../domain/tournament-ops';
import type { MatchType, Tournament, TournamentRound } from '../domain/tournament';

/**
 * Estatísticas do log de torneios (spec 09 §4.2), sobre um torneio ou um conjunto filtrado.
 * Decisões do usuário e do TRG: o **bye conta como vitória** no retrospecto e na % (e entra
 * como 2-0-0 / 1-0-0 no placar em jogos), mas fica fora do agrupamento por Champion, do dado
 * e do Bo1 × Bo3 (não houve partida jogada). Toda porcentagem vem com o número de partidas.
 */

export interface MatchRecord {
  /** Vitórias, **com** os byes. */
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  /** Quantos dos `wins` foram byes (mostrados à parte: "4-1-0, com 1 bye"). */
  readonly byes: number;
  /** Quantos dos `wins` foram no show (o oponente não apareceu), também à parte. */
  readonly noShows: number;
  /** Partidas no total (vitórias + derrotas + empates). */
  readonly matches: number;
  /** Vitórias ÷ partidas (bye contado como vitória; empates no total). `null` sem partidas. */
  readonly winRate: number | null;
}

export interface GameRecord {
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  /** Rodadas que entraram (com placar, ou bye). */
  readonly rounds: number;
}

export interface ChampionRecord {
  /** `card:<id>` quando escolhido no catálogo; `name:<nome>` quando digitado. */
  readonly key: string;
  readonly cardId: string | null;
  readonly name: string;
  readonly record: MatchRecord;
}

export interface StartSplit {
  /** Resultado quando eu comecei (rodada normal: ganhei o dado). */
  readonly started: MatchRecord;
  /** Resultado quando o oponente começou. */
  readonly notStarted: MatchRecord;
  /** Rodadas jogadas que ficaram de fora (sem registro, ou de outro tipo de decisão). */
  readonly excluded: number;
}

export interface TournamentStats {
  readonly record: MatchRecord;
  readonly games: GameRecord;
  readonly byChampion: readonly ChampionRecord[];
  /** Rodadas jogadas (não bye) sem Champion do oponente registrado. */
  readonly withoutChampion: number;
  /** Dado: só rodadas normais com `decidedBy === 'random'`. */
  readonly dice: StartSplit & {
    /** Dados ganhos ÷ dados registrados; `null` sem registro. */
    readonly wonRate: number | null;
    readonly recorded: number;
  };
  /** Começar o jogo 1: todas as rodadas com registro, inclusive playoff. */
  readonly start: StartSplit;
  readonly byType: Readonly<Record<MatchType, MatchRecord>>;
}

export function matchRecord(rounds: readonly TournamentRound[]): MatchRecord {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let byes = 0;
  let noShows = 0;
  for (const round of rounds) {
    if (round.result === 'win') wins++;
    else if (round.result === 'bye') {
      wins++;
      byes++;
    } else if (round.result === 'noShow') {
      wins++;
      noShows++;
    } else if (round.result === 'loss') losses++;
    else draws++;
  }
  const matches = wins + losses + draws;
  return {
    wins,
    losses,
    draws,
    byes,
    noShows,
    matches,
    winRate: matches ? wins / matches : null,
  };
}

export function gameRecord(rounds: readonly TournamentRound[]): GameRecord {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let counted = 0;
  for (const round of rounds) {
    const games = round.result === 'bye' ? byeGames(round.matchType) : round.games;
    if (!games) continue;
    wins += games.wins;
    losses += games.losses;
    draws += games.draws;
    counted++;
  }
  return { wins, losses, draws, rounds: counted };
}

/** Rodadas em que houve partida (sem bye nem no show). */
const played = (rounds: readonly TournamentRound[]) =>
  rounds.filter((r) => r.result !== 'bye' && r.result !== 'noShow');

function championKey(
  round: TournamentRound,
): { key: string; cardId: string | null; name: string } | null {
  const champion = round.opponentChampion;
  if (!champion) return null;
  // Exatamente como o jogador registrou: pela carta escolhida, ou pelo nome digitado.
  // Sem juntar níveis nem linhagens (decisão do usuário, spec 09 §2).
  return champion.cardId
    ? { key: `card:${champion.cardId}`, cardId: champion.cardId, name: champion.name }
    : {
        key: `name:${champion.name.trim().toLowerCase()}`,
        cardId: null,
        name: champion.name.trim(),
      };
}

function startSplit(
  rounds: readonly TournamentRound[],
  include: (round: TournamentRound) => boolean,
): StartSplit {
  const games = played(rounds);
  const counted = games.filter((r) => r.firstGameStart && include(r));
  return {
    started: matchRecord(counted.filter((r) => r.firstGameStart!.iStarted)),
    notStarted: matchRecord(counted.filter((r) => !r.firstGameStart!.iStarted)),
    excluded: games.length - counted.length,
  };
}

export function tournamentStats(rounds: readonly TournamentRound[]): TournamentStats {
  const games = played(rounds);
  const groups = new Map<
    string,
    { cardId: string | null; name: string; rounds: TournamentRound[] }
  >();
  let withoutChampion = 0;
  for (const round of games) {
    const key = championKey(round);
    if (!key) {
      withoutChampion++;
      continue;
    }
    const group = groups.get(key.key) ?? { cardId: key.cardId, name: key.name, rounds: [] };
    group.rounds.push(round);
    groups.set(key.key, group);
  }
  const byChampion = [...groups]
    .map(([key, group]) => ({
      key,
      cardId: group.cardId,
      name: group.name,
      record: matchRecord(group.rounds),
    }))
    .sort((a, b) => b.record.matches - a.record.matches || a.name.localeCompare(b.name, 'en'));

  const dice = startSplit(
    rounds,
    (r) => r.stage === 'swiss' && r.firstGameStart?.decidedBy === 'random',
  );
  const diceRecorded = dice.started.matches + dice.notStarted.matches;

  return {
    record: matchRecord(rounds),
    games: gameRecord(rounds),
    byChampion,
    withoutChampion,
    dice: {
      ...dice,
      recorded: diceRecorded,
      wonRate: diceRecorded ? dice.started.matches / diceRecorded : null,
    },
    start: startSplit(rounds, () => true),
    byType: {
      bo1: matchRecord(games.filter((r) => r.matchType === 'bo1')),
      bo3: matchRecord(games.filter((r) => r.matchType === 'bo3')),
    },
  };
}

// ---------------------------------------------------------------------------
// Filtros da lista (período, formato, deck usado)
// ---------------------------------------------------------------------------

export interface TournamentFilter {
  /** `YYYY-MM-DD`, inclusive; `null` = sem limite. */
  readonly from: string | null;
  readonly to: string | null;
  readonly format: FormatId | null;
  /** Nome do deck usado (comparado sem maiúsculas); `null` = todos. */
  readonly deckName: string | null;
  /** Busca por nome do torneio. */
  readonly text: string;
}

export const EMPTY_TOURNAMENT_FILTER: TournamentFilter = {
  from: null,
  to: null,
  format: null,
  deckName: null,
  text: '',
};

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function filterTournaments(
  tournaments: readonly Tournament[],
  filter: TournamentFilter,
): Tournament[] {
  const text = fold(filter.text);
  const deck = filter.deckName ? fold(filter.deckName) : null;
  return tournaments
    .filter(
      (t) =>
        (!filter.from || t.date >= filter.from) &&
        (!filter.to || t.date <= filter.to) &&
        (!filter.format || t.format === filter.format) &&
        (!deck || fold(t.deck?.name ?? '') === deck) &&
        (!text || fold(t.name).includes(text)),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

/** Todas as rodadas de um conjunto de torneios (para as estatísticas gerais). */
export const allRounds = (tournaments: readonly Tournament[]): TournamentRound[] =>
  tournaments.flatMap((t) => t.rounds);
