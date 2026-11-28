import type { FormatId } from './card';
import {
  TOURNAMENT_LIMITS,
  TOURNAMENT_SCHEMA_VERSION,
  isValidDate,
  type FirstGameStart,
  type GameScore,
  type RoundResult,
  type MatchType,
  type OpponentChampion,
  type RoundId,
  type RoundStage,
  type Tournament,
  type TournamentDeck,
  type TournamentId,
  type TournamentList,
  type TournamentRound,
} from './tournament';

/**
 * Operações puras do log de torneios (spec 09 §4). Nenhuma corrige o que o jogador escolheu:
 * o resultado é sempre o marcado, e um placar incoerente só gera aviso (`scoreMismatch`).
 */

export type TournamentOperationErrorCode =
  | 'invalid-name'
  | 'invalid-date'
  | 'too-long'
  | 'too-many-rounds'
  | 'invalid-games'
  | 'invalid-player-count'
  | 'unknown-round';

/** Erro de operação; a interface escolhe a mensagem traduzida por `code`. */
export class TournamentOperationError extends Error {
  override readonly name = 'TournamentOperationError';
  constructor(
    readonly code: TournamentOperationErrorCode,
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

const collapse = (value: string) => value.replace(/\s+/g, ' ').trim();

function limited(value: string, max: number, field: string, multiline = false): string {
  const clean = multiline ? value.replace(/\r\n?/g, '\n').trim() : collapse(value);
  if (clean.length > max) {
    throw new TournamentOperationError('too-long', `${field}: more than ${max} characters`, field);
  }
  return clean;
}

export function normalizeTournamentName(name: string): string {
  const value = limited(name, TOURNAMENT_LIMITS.name, 'name');
  if (value === '') throw new TournamentOperationError('invalid-name', 'Empty name', 'name');
  return value;
}

// ---------------------------------------------------------------------------
// Torneio
// ---------------------------------------------------------------------------

export interface NewTournamentInput {
  readonly id: TournamentId;
  readonly name: string;
  readonly date: string;
  readonly format: FormatId;
  readonly now: string;
}

export function createTournament(input: NewTournamentInput): Tournament {
  if (!isValidDate(input.date)) {
    throw new TournamentOperationError('invalid-date', 'Invalid date', 'date');
  }
  return {
    schemaVersion: TOURNAMENT_SCHEMA_VERSION,
    id: input.id,
    name: normalizeTournamentName(input.name),
    date: input.date,
    location: '',
    format: input.format,
    deck: null,
    list: null,
    placement: '',
    playerCount: null,
    notes: '',
    rounds: [],
    finished: false,
    createdAt: input.now,
    updatedAt: input.now,
    revision: 0,
  };
}

/** Finaliza (só leitura) ou reabre o torneio. */
export function setTournamentFinished(tournament: Tournament, finished: boolean): Tournament {
  return tournament.finished === finished ? tournament : { ...tournament, finished };
}

/** Campos do cabeçalho do torneio editáveis de uma vez. */
export interface TournamentPatch {
  readonly name?: string;
  readonly date?: string;
  readonly location?: string;
  readonly format?: FormatId;
  readonly placement?: string;
  readonly playerCount?: number | null;
  readonly notes?: string;
}

export function updateTournament(tournament: Tournament, patch: TournamentPatch): Tournament {
  const next = { ...tournament };
  if (patch.name !== undefined) next.name = normalizeTournamentName(patch.name);
  if (patch.date !== undefined) {
    if (!isValidDate(patch.date)) {
      throw new TournamentOperationError('invalid-date', 'Invalid date', 'date');
    }
    next.date = patch.date;
  }
  if (patch.location !== undefined) {
    next.location = limited(patch.location, TOURNAMENT_LIMITS.location, 'location');
  }
  if (patch.format !== undefined) next.format = patch.format;
  if (patch.placement !== undefined) {
    next.placement = limited(patch.placement, TOURNAMENT_LIMITS.placement, 'placement');
  }
  if (patch.playerCount !== undefined) {
    const n = patch.playerCount;
    if (n !== null && (!Number.isInteger(n) || n < 2 || n > TOURNAMENT_LIMITS.playerCount)) {
      throw new TournamentOperationError(
        'invalid-player-count',
        'Invalid player count',
        'playerCount',
      );
    }
    next.playerCount = n;
  }
  if (patch.notes !== undefined) {
    next.notes = limited(patch.notes, TOURNAMENT_LIMITS.notes, 'notes', true);
  }
  return next;
}

/** Deck usado (nome e Champion); `null` = não informado. */
export function setTournamentDeck(tournament: Tournament, deck: TournamentDeck | null): Tournament {
  if (!deck) return { ...tournament, deck: null };
  const name = limited(deck.name, TOURNAMENT_LIMITS.deckName, 'deckName');
  const champion = deck.champion
    ? limited(deck.champion, TOURNAMENT_LIMITS.championName, 'deckChampion')
    : null;
  if (name === '' && !champion && !deck.deckId) return { ...tournament, deck: null };
  return { ...tournament, deck: { deckId: deck.deckId, name, champion: champion || null } };
}

/**
 * Lista usada (decklist ou foto; spec 09 §4.1). Ao escolher uma decklist, nome e Champion
 * do deck usado são preenchidos **só se estiverem vazios**.
 */
export function setTournamentList(
  tournament: Tournament,
  list: TournamentList | null,
  fromDeck?: { readonly deckId: string; readonly name: string; readonly champion: string | null },
): Tournament {
  let next: Tournament = { ...tournament, list };
  if (list?.kind === 'decklist' && fromDeck) {
    const current = tournament.deck;
    next = setTournamentDeck(next, {
      deckId: current?.deckId ?? fromDeck.deckId,
      name: current?.name || fromDeck.name,
      champion: current?.champion ?? fromDeck.champion,
    });
  }
  return next;
}

export const touchTournament = (tournament: Tournament, now: string): Tournament => ({
  ...tournament,
  updatedAt: now,
});

export interface DuplicateTournamentInput {
  readonly id: TournamentId;
  readonly name: string;
  readonly now: string;
  /** Copiar também as rodadas (padrão: não). A foto da lista nunca é copiada. */
  readonly withRounds?: boolean;
}

export function duplicateTournament(
  source: Tournament,
  input: DuplicateTournamentInput,
): Tournament {
  const copy = structuredClone(source);
  return {
    ...copy,
    id: input.id,
    name: normalizeTournamentName(input.name),
    // A foto é um arquivo da conta: a cópia não aponta para o mesmo arquivo.
    list: copy.list?.kind === 'photo' ? null : copy.list,
    rounds: input.withRounds ? copy.rounds : [],
    finished: false,
    createdAt: input.now,
    updatedAt: input.now,
    revision: 0,
  };
}

// ---------------------------------------------------------------------------
// Rodadas
// ---------------------------------------------------------------------------

/** Rodada nova; a fase vem da anterior (spec 09 §6: "a próxima herda a fase"). */
export function newRound(tournament: Tournament, id: RoundId): TournamentRound {
  const previous = tournament.rounds.at(-1);
  return {
    id,
    label: '',
    stage: previous?.stage ?? 'swiss',
    opponentName: '',
    opponentChampion: null,
    opponentDeckName: '',
    matchType: previous?.matchType ?? 'bo3',
    games: null,
    firstGameStart: null,
    result: 'win',
    comment: '',
  };
}

/** Número exibido no rótulo padrão ("Rodada N"): a posição na lista, a partir de 1. */
export const roundNumber = (tournament: Tournament, id: RoundId): number =>
  tournament.rounds.findIndex((round) => round.id === id) + 1;

/** Placar válido para o tipo (Bo1: até 1 jogo; Bo3: até 3 jogos, ninguém passa de 2). */
/** Placar impossível para o tipo de partida (spec 09 §5). */
export type GamesProblem = 'negative' | 'bo1-total' | 'bo3-total' | 'bo3-two';

export function gamesProblem(matchType: MatchType, games: GameScore | null): GamesProblem | null {
  if (!games) return null;
  const values = [games.wins, games.losses, games.draws];
  if (values.some((n) => !Number.isInteger(n) || n < 0)) return 'negative';
  const total = values.reduce((a, b) => a + b, 0);
  if (matchType === 'bo1') return total > 1 ? 'bo1-total' : null;
  if (total > 3) return 'bo3-total';
  if (games.wins > 2 || games.losses > 2) return 'bo3-two';
  return null;
}

/**
 * O placar contradiz o resultado escolhido? (ex.: 2–1 marcado como derrota). Só aviso:
 * fim de tempo, punição e concessão produzem casos reais assim (spec 09 §4).
 */
export function scoreMismatch(round: TournamentRound): boolean {
  if (round.result === 'bye' || round.result === 'noShow' || !round.games) return false;
  const { wins, losses } = round.games;
  if (wins === 0 && losses === 0 && round.games.draws === 0) return false;
  const implied: RoundResult = wins > losses ? 'win' : losses > wins ? 'loss' : 'draw';
  return implied !== round.result;
}

/** Normaliza e valida uma rodada (textos, placar, coerência do bye e do `decidedBy`). */
export function normalizeRound(round: TournamentRound): TournamentRound {
  const problem = gamesProblem(round.matchType, round.games);
  if (problem) throw new TournamentOperationError('invalid-games', problem, 'games');
  const champion = round.opponentChampion
    ? { ...round.opponentChampion, name: collapse(round.opponentChampion.name) }
    : null;
  if (champion && champion.name.length > TOURNAMENT_LIMITS.championName) {
    throw new TournamentOperationError('too-long', 'champion name', 'opponentChampion');
  }
  const base: TournamentRound = {
    ...round,
    label: limited(round.label, TOURNAMENT_LIMITS.roundLabel, 'label'),
    opponentName: limited(round.opponentName, TOURNAMENT_LIMITS.opponentName, 'opponentName'),
    opponentDeckName: limited(
      round.opponentDeckName,
      TOURNAMENT_LIMITS.opponentDeckName,
      'opponentDeckName',
    ),
    opponentChampion: champion && champion.name !== '' ? champion : null,
    comment: limited(round.comment, TOURNAMENT_LIMITS.comment, 'comment', true),
    firstGameStart: round.firstGameStart
      ? { ...round.firstGameStart, decidedBy: decidedByFor(round.stage) }
      : null,
  };
  if (base.result === 'bye') return clearForBye(base);
  return base.result === 'noShow' ? clearForNoShow(base) : base;
}

const decidedByFor = (stage: RoundStage): FirstGameStart['decidedBy'] =>
  stage === 'playoff' ? 'standing' : 'random';

/** Bye: sem oponente, Champion, deck do oponente, quem começou nem placar (comentário fica). */
export function clearForBye(round: TournamentRound): TournamentRound {
  return {
    ...round,
    result: 'bye',
    opponentName: '',
    opponentChampion: null,
    opponentDeckName: '',
    firstGameStart: null,
    games: null,
  };
}

/**
 * No show: sem placar nem quem começou (a partida não foi jogada). Nome, Champion e deck do
 * oponente ficam, se o jogador souber; o comentário também.
 */
export function clearForNoShow(round: TournamentRound): TournamentRound {
  return { ...round, result: 'noShow', firstGameStart: null, games: null };
}

/** Mudar para no show apagaria algo já preenchido? */
export function noShowWouldClear(round: TournamentRound): boolean {
  return round.games !== null || round.firstGameStart !== null;
}

/** Mudar para bye apagaria algo já preenchido? (a interface avisa antes, com desfazer). */
export function byeWouldClear(round: TournamentRound): boolean {
  return (
    round.opponentName !== '' ||
    round.opponentChampion !== null ||
    round.opponentDeckName !== '' ||
    round.firstGameStart !== null ||
    round.games !== null
  );
}

/** Trocar a fase ajusta `decidedBy` e mantém `iStarted` (spec 09 §4). */
export function setRoundStage(round: TournamentRound, stage: RoundStage): TournamentRound {
  return {
    ...round,
    stage,
    firstGameStart: round.firstGameStart
      ? { ...round.firstGameStart, decidedBy: decidedByFor(stage) }
      : null,
  };
}

/** Quem começou o jogo 1 (`null` = não lembro). `decidedBy` vem da fase. */
export function setFirstGameStart(
  round: TournamentRound,
  iStarted: boolean | null,
): TournamentRound {
  return {
    ...round,
    firstGameStart: iStarted === null ? null : { decidedBy: decidedByFor(round.stage), iStarted },
  };
}

export function setOpponentChampion(
  round: TournamentRound,
  champion: OpponentChampion | null,
): TournamentRound {
  return { ...round, opponentChampion: champion };
}

export function addRound(tournament: Tournament, round: TournamentRound): Tournament {
  if (tournament.rounds.length >= TOURNAMENT_LIMITS.rounds) {
    throw new TournamentOperationError('too-many-rounds', 'Too many rounds');
  }
  return { ...tournament, rounds: [...tournament.rounds, normalizeRound(round)] };
}

export function updateRound(tournament: Tournament, round: TournamentRound): Tournament {
  const index = tournament.rounds.findIndex((r) => r.id === round.id);
  if (index < 0) throw new TournamentOperationError('unknown-round', 'Unknown round');
  const rounds = [...tournament.rounds];
  rounds[index] = normalizeRound(round);
  return { ...tournament, rounds };
}

/** Move a rodada para `toIndex`. Rótulos padrão se renumeram sozinhos (pela posição). */
export function moveRound(tournament: Tournament, id: RoundId, toIndex: number): Tournament {
  const from = tournament.rounds.findIndex((r) => r.id === id);
  if (from < 0) throw new TournamentOperationError('unknown-round', 'Unknown round');
  const rounds = [...tournament.rounds];
  const [round] = rounds.splice(from, 1);
  const target = Math.max(0, Math.min(toIndex, rounds.length));
  rounds.splice(target, 0, round!);
  return { ...tournament, rounds };
}

export function removeRound(tournament: Tournament, id: RoundId): Tournament {
  if (!tournament.rounds.some((r) => r.id === id)) {
    throw new TournamentOperationError('unknown-round', 'Unknown round');
  }
  return { ...tournament, rounds: tournament.rounds.filter((r) => r.id !== id) };
}

/** Placar oficial de um bye (TRG): 2-0-0 no Bo3, 1-0-0 no Bo1. */
export const byeGames = (matchType: MatchType): GameScore =>
  matchType === 'bo3' ? { wins: 2, losses: 0, draws: 0 } : { wins: 1, losses: 0, draws: 0 };
