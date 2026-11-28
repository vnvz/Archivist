import { byeGames } from '../domain/tournament-ops';
import type { RoundResult, Tournament, TournamentRound } from '../domain/tournament';
import { matchRecord } from '../stats/tournament-stats';

/**
 * Exportação do log de torneios (spec 09 §8): CSV (uma linha por rodada, UTF-8 com BOM para
 * abrir no Excel) e texto para colar em grupos. **Nomes dos oponentes ficam de fora por
 * padrão** (dado de outra pessoa; spec 09 §7). A foto da lista nunca sai; o código da
 * decklist só sai se pedido. Os rótulos vêm traduzidos do app.
 */

export interface TournamentExportLabels {
  /** Cabeçalhos do CSV, na ordem das colunas. */
  readonly headers: {
    readonly tournament: string;
    readonly date: string;
    readonly format: string;
    readonly deck: string;
    readonly round: string;
    readonly stage: string;
    readonly result: string;
    readonly matchType: string;
    readonly games: string;
    readonly firstGame: string;
    readonly decidedBy: string;
    readonly opponentChampion: string;
    readonly opponentDeck: string;
    readonly opponentName: string;
    readonly comment: string;
    readonly list: string;
    readonly listCode: string;
  };
  /** Rótulo padrão de rodada ("Rodada 3"). */
  readonly round: (n: number) => string;
  readonly stage: Readonly<Record<TournamentRound['stage'], string>>;
  /** Resultado (o bye sai como "bye", spec 09 §8). */
  readonly result: Readonly<Record<RoundResult, string>>;
  readonly matchType: Readonly<Record<TournamentRound['matchType'], string>>;
  /** Quem começou o jogo 1. */
  readonly started: { readonly me: string; readonly opponent: string };
  readonly decidedBy: { readonly random: string; readonly standing: string };
  readonly list: { readonly decklist: string; readonly photo: string };
  readonly format: (id: string) => string;
  /** "4-1-0" / "4-1-0, com 1 bye". */
  readonly record: (
    wins: number,
    losses: number,
    draws: number,
    byes: number,
    noShows: number,
  ) => string;
  /** Sufixo de colocação no texto ("3º lugar"). */
  readonly placement: (value: string) => string;
}

export interface TournamentExportOptions {
  readonly includeOpponentNames?: boolean;
  readonly includeListCode?: boolean;
}

const BOM = '﻿';

/** Escapa um campo de CSV (aspas, vírgulas, quebras de linha). */
export function csvField(value: string): string {
  return /[",\r\n;]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const score = (round: TournamentRound): string => {
  const games = round.result === 'bye' ? byeGames(round.matchType) : round.games;
  return games ? `${games.wins}-${games.losses}-${games.draws}` : '';
};

const roundLabel = (round: TournamentRound, index: number, labels: TournamentExportLabels) =>
  round.label || labels.round(index + 1);

export function tournamentsCsv(
  tournaments: readonly Tournament[],
  labels: TournamentExportLabels,
  options: TournamentExportOptions = {},
): string {
  const h = labels.headers;
  const columns = [
    h.tournament,
    h.date,
    h.format,
    h.deck,
    h.round,
    h.stage,
    h.result,
    h.matchType,
    h.games,
    h.firstGame,
    h.decidedBy,
    h.opponentChampion,
    h.opponentDeck,
    ...(options.includeOpponentNames ? [h.opponentName] : []),
    h.comment,
    h.list,
    ...(options.includeListCode ? [h.listCode] : []),
  ];
  const lines = [columns.map(csvField).join(',')];
  for (const tournament of tournaments) {
    const list = tournament.list ? labels.list[tournament.list.kind] : '';
    const code = tournament.list?.kind === 'decklist' ? tournament.list.code : '';
    const deck = [tournament.deck?.name, tournament.deck?.champion].filter(Boolean).join(' — ');
    tournament.rounds.forEach((round, index) => {
      const start = round.firstGameStart;
      const row = [
        tournament.name,
        tournament.date,
        labels.format(tournament.format),
        deck,
        roundLabel(round, index, labels),
        labels.stage[round.stage],
        labels.result[round.result],
        labels.matchType[round.matchType],
        score(round),
        start ? (start.iStarted ? labels.started.me : labels.started.opponent) : '',
        start ? labels.decidedBy[start.decidedBy] : '',
        round.opponentChampion?.name ?? '',
        round.opponentDeckName,
        ...(options.includeOpponentNames ? [round.opponentName] : []),
        round.comment,
        list,
        ...(options.includeListCode ? [code] : []),
      ];
      lines.push(row.map(csvField).join(','));
    });
  }
  return BOM + lines.join('\r\n') + '\r\n';
}

/** Texto para colar em grupos: "Nome — 4-1-0 · 3º lugar" e uma linha por rodada. */
export function tournamentText(
  tournament: Tournament,
  labels: TournamentExportLabels,
  options: TournamentExportOptions = {},
): string {
  const record = matchRecord(tournament.rounds);
  const head = [
    `${tournament.name} — ${labels.record(record.wins, record.losses, record.draws, record.byes, record.noShows)}`,
    tournament.placement ? labels.placement(tournament.placement) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const deck = [tournament.deck?.name, tournament.deck?.champion].filter(Boolean).join(' — ');
  const meta = [tournament.date, labels.format(tournament.format), deck]
    .filter(Boolean)
    .join(' · ');
  const lines = [head, meta];
  if (tournament.list) lines.push(`${labels.headers.list}: ${labels.list[tournament.list.kind]}`);
  tournament.rounds.forEach((round, index) => {
    const parts = [
      `${roundLabel(round, index, labels)}:`,
      labels.result[round.result],
      round.result !== 'bye' && round.result !== 'noShow' ? score(round) : '',
      round.opponentChampion ? `vs ${round.opponentChampion.name}` : '',
      round.opponentDeckName ? `(${round.opponentDeckName})` : '',
      options.includeOpponentNames && round.opponentName ? `— ${round.opponentName}` : '',
      round.comment ? `· ${round.comment.replace(/\s+/g, ' ')}` : '',
    ];
    lines.push(parts.filter(Boolean).join(' '));
  });
  return lines.join('\n');
}
