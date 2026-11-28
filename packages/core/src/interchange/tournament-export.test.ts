import { describe, expect, it } from 'bun:test';
import { addRound, createTournament, newRound, updateTournament } from '../domain/tournament-ops';
import type { Tournament } from '../domain/tournament';
import {
  csvField,
  tournamentText,
  tournamentsCsv,
  type TournamentExportLabels,
} from './tournament-export';

const labels: TournamentExportLabels = {
  headers: {
    tournament: 'Tournament',
    date: 'Date',
    format: 'Format',
    deck: 'Deck',
    round: 'Round',
    stage: 'Stage',
    result: 'Result',
    matchType: 'Type',
    games: 'Games',
    firstGame: 'Started game 1',
    decidedBy: 'Decided by',
    opponentChampion: 'Opponent Champion',
    opponentDeck: 'Opponent deck',
    opponentName: 'Opponent',
    comment: 'Comment',
    list: 'List',
    listCode: 'List code',
  },
  round: (n) => `Round ${n}`,
  stage: { swiss: 'Swiss', playoff: 'Playoff' },
  result: { win: 'win', loss: 'loss', draw: 'draw', bye: 'bye', noShow: 'no show' },
  matchType: { bo1: 'Bo1', bo3: 'Bo3' },
  started: { me: 'me', opponent: 'opponent' },
  decidedBy: { random: 'die roll', standing: 'standing' },
  list: { decklist: 'decklist', photo: 'photo' },
  format: (id) => id.toLowerCase(),
  record: (w, l, d, b, n) => `${w}-${l}-${d}${b ? `, ${b} bye` : ''}${n ? `, ${n} no show` : ''}`,
  placement: (p) => `${p} place`,
};

const NOW = '2026-11-27T12:00:00.000Z';
function sample(): Tournament {
  let t = createTournament({
    id: 't',
    name: 'Copa "Slime", 2026',
    date: '2026-11-20',
    format: 'STANDARD',
    now: NOW,
  });
  t = updateTournament(t, { placement: '3rd' });
  t = {
    ...t,
    deck: { deckId: null, name: 'Slimes', champion: 'Silvie' },
    list: { kind: 'decklist', code: 'GADB1;Slimes;STANDARD', sourceDeckId: null, savedAt: NOW },
  };
  t = addRound(t, {
    ...newRound(t, 'r1'),
    opponentName: 'Ana Souza',
    opponentChampion: { cardId: 'c1', name: 'Lorraine' },
    games: { wins: 2, losses: 1, draws: 0 },
    firstGameStart: { decidedBy: 'random', iStarted: true },
    comment: 'Linha 1\nlinha 2',
  });
  t = addRound(t, { ...newRound(t, 'r2'), result: 'bye', matchType: 'bo3' });
  t = addRound(t, { ...newRound(t, 'r3'), result: 'bye', matchType: 'bo1', label: 'Top 8' });
  return t;
}

describe('CSV', () => {
  it('escapa aspas, vírgulas e quebras de linha', () => {
    expect(csvField('simples')).toBe('simples');
    expect(csvField('a, b')).toBe('"a, b"');
    expect(csvField('diz "oi"')).toBe('"diz ""oi"""');
    expect(csvField('a\nb')).toBe('"a\nb"');
  });

  it('BOM, uma linha por rodada, bye como 2-0-0 / 1-0-0, sem nomes de oponentes por padrão', () => {
    const csv = tournamentsCsv([sample()], labels);
    expect(csv.startsWith('﻿')).toBe(true);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).not.toContain('Opponent,');
    expect(csv).not.toContain('Ana Souza');
    expect(lines[1]).toContain('"Copa ""Slime"", 2026"');
    expect(lines[1]).toContain('2-1-0,me,die roll,Lorraine');
    expect(lines[1]).toContain('"Linha 1\nlinha 2"');
    expect(lines[2]).toContain('Round 2,Swiss,bye,Bo3,2-0-0');
    expect(lines[3]).toContain('Top 8,Swiss,bye,Bo1,1-0-0');
    expect(lines[1]!.endsWith(',decklist')).toBe(true);
  });

  it('nomes de oponentes e código da lista só quando pedidos', () => {
    const csv = tournamentsCsv([sample()], labels, {
      includeOpponentNames: true,
      includeListCode: true,
    });
    expect(csv).toContain('Ana Souza');
    expect(csv).toContain('GADB1;Slimes;STANDARD');
  });
});

describe('texto', () => {
  it('cabeçalho com retrospecto e colocação; uma linha por rodada; sem nomes por padrão', () => {
    const text = tournamentText(sample(), labels);
    const lines = text.split('\n');
    expect(lines[0]).toBe('Copa "Slime", 2026 — 3-0-0, 2 bye · 3rd place');
    expect(lines[1]).toBe('2026-11-20 · standard · Slimes — Silvie');
    expect(lines[2]).toBe('List: decklist');
    expect(lines[3]).toBe('Round 1: win 2-1-0 vs Lorraine · Linha 1 linha 2');
    expect(lines[4]).toBe('Round 2: bye');
    expect(text).not.toContain('Ana');
    expect(tournamentText(sample(), labels, { includeOpponentNames: true })).toContain(
      '— Ana Souza',
    );
  });
});
