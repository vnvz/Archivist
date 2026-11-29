import { DeckRepositoryError } from './deck-repository';
import type { StoredDeckProblem } from './deck-schema';
import { CARD_ID_PATTERN, RECORD_LIMITS } from './limits';
import {
  DATE_PATTERN,
  TOURNAMENT_LIMITS,
  TOURNAMENT_SCHEMA_VERSION,
  type FirstGameStart,
  type GameScore,
  type RoundResult,
  type MatchType,
  type OpponentChampion,
  type RoundStage,
  type Tournament,
  type TournamentDeck,
  type TournamentId,
  type TournamentList,
  type TournamentRound,
} from './tournament';

/**
 * Leitura segura e contrato de persistência dos torneios, no mesmo modelo de decks,
 * wantlists e tierlists: registros ilegíveis são preservados e mostrados como tal (nunca
 * apagados nem sobrescritos); cada gravação exige a revisão atual.
 */

export type ParseStoredTournamentResult =
  | { readonly ok: true; readonly tournament: Tournament; readonly migrated: boolean }
  | { readonly ok: false; readonly problem: StoredDeckProblem; readonly message: string };

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

class ParseError extends Error {}
function fail(message: string): never {
  throw new ParseError(message);
}

const LIMITS = RECORD_LIMITS.tournament;

/** Texto obrigatório com teto de tamanho (spec 10: dados lidos não são confiáveis). */
function str(raw: Raw, key: string, path: string, max: number): string {
  const value = raw[key];
  if (typeof value !== 'string') fail(`${path}.${key}: expected text`);
  if (value.length > max) fail(`${path}.${key}: more than ${max} characters`);
  return value;
}

/** Texto opcional: ausente vira `''` (campos opcionais podem faltar em registros antigos). */
function optional(raw: Raw, key: string, path: string, max: number): string {
  const value = typeof raw[key] === 'string' ? raw[key] : '';
  if (value.length > max) fail(`${path}.${key}: more than ${max} characters`);
  return value;
}

/** Id opcional de outro registro (deck de origem): texto curto ou `null`. */
function refId(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > LIMITS.refId) fail(`${path}: invalid`);
  return value;
}

function oneOf<T extends string>(raw: Raw, key: string, allowed: readonly T[], path: string): T {
  const value = raw[key];
  if (typeof value !== 'string' || !allowed.includes(value as T)) fail(`${path}.${key}: invalid`);
  return value as T;
}

function count(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 3)
    fail(`${path}: expected 0 to 3`);
  return value;
}

function parseGames(raw: unknown, path: string): GameScore | null {
  if (raw === null || raw === undefined) return null;
  if (!isObject(raw)) fail(`${path}: expected an object or null`);
  return {
    wins: count(raw['wins'], `${path}.wins`),
    losses: count(raw['losses'], `${path}.losses`),
    draws: count(raw['draws'], `${path}.draws`),
  };
}

function parseStart(raw: unknown, path: string): FirstGameStart | null {
  if (raw === null || raw === undefined) return null;
  if (!isObject(raw)) fail(`${path}: expected an object or null`);
  const decidedBy = oneOf(raw, 'decidedBy', ['random', 'standing'] as const, path);
  if (typeof raw['iStarted'] !== 'boolean') fail(`${path}.iStarted: expected true/false`);
  return { decidedBy, iStarted: raw['iStarted'] };
}

function parseChampion(raw: unknown, path: string): OpponentChampion | null {
  if (raw === null || raw === undefined) return null;
  if (!isObject(raw)) fail(`${path}: expected an object or null`);
  const cardId = raw['cardId'] ?? null;
  if (cardId !== null && (typeof cardId !== 'string' || !CARD_ID_PATTERN.test(cardId)))
    fail(`${path}.cardId: expected a card id or null`);
  const name = str(raw, 'name', path, LIMITS.championName);
  if (name.trim() === '') fail(`${path}.name: empty`);
  return { cardId, name };
}

function parseRound(raw: unknown, path: string): TournamentRound {
  if (!isObject(raw)) fail(`${path}: expected an object`);
  const id = str(raw, 'id', path, LIMITS.refId);
  if (id === '') fail(`${path}.id: empty`);
  return {
    id,
    label: optional(raw, 'label', path, LIMITS.roundLabel),
    stage: oneOf<RoundStage>(raw, 'stage', ['swiss', 'playoff'], path),
    opponentName: optional(raw, 'opponentName', path, LIMITS.opponentName),
    opponentChampion: parseChampion(raw['opponentChampion'], `${path}.opponentChampion`),
    opponentDeckName: optional(raw, 'opponentDeckName', path, LIMITS.opponentDeckName),
    matchType: oneOf<MatchType>(raw, 'matchType', ['bo1', 'bo3'], path),
    games: parseGames(raw['games'], `${path}.games`),
    firstGameStart: parseStart(raw['firstGameStart'], `${path}.firstGameStart`),
    result: oneOf<RoundResult>(raw, 'result', ['win', 'loss', 'draw', 'bye', 'noShow'], path),
    comment: optional(raw, 'comment', path, LIMITS.comment),
  };
}

function parseDeck(raw: unknown): TournamentDeck | null {
  if (raw === null || raw === undefined) return null;
  if (!isObject(raw)) fail('tournament.deck: expected an object or null');
  const deckId = refId(raw['deckId'], 'tournament.deck.deckId');
  const champion = raw['champion'] ?? null;
  if (champion !== null && (typeof champion !== 'string' || champion.length > LIMITS.championName))
    fail('tournament.deck.champion: invalid');
  return { deckId, name: optional(raw, 'name', 'tournament.deck', LIMITS.deckName), champion };
}

function parseList(raw: unknown): TournamentList | null {
  if (raw === null || raw === undefined) return null;
  if (!isObject(raw)) fail('tournament.list: expected an object or null');
  const path = 'tournament.list';
  if (raw['kind'] === 'decklist') {
    return {
      kind: 'decklist',
      code: str(raw, 'code', path, LIMITS.code),
      sourceDeckId: refId(raw['sourceDeckId'], `${path}.sourceDeckId`),
      savedAt: str(raw, 'savedAt', path, RECORD_LIMITS.timestamp),
    };
  }
  if (raw['kind'] === 'photo') {
    const positive = (key: string, max: number) => {
      const value = raw[key];
      if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > max)
        fail(`${path}.${key}: expected an integer from 1 to ${max}`);
      return value;
    };
    const photoId = str(raw, 'photoId', path, 64);
    if (!/^[\w-]{1,64}$/.test(photoId)) fail(`${path}.photoId: invalid`);
    return {
      kind: 'photo',
      photoId,
      mime: oneOf(raw, 'mime', ['image/webp', 'image/jpeg'] as const, path),
      width: positive('width', LIMITS.photoSide),
      height: positive('height', LIMITS.photoSide),
      bytes: positive('bytes', LIMITS.photoBytes),
      savedAt: str(raw, 'savedAt', path, RECORD_LIMITS.timestamp),
    };
  }
  fail(`${path}.kind: invalid`);
}

export function parseStoredTournament(value: unknown): ParseStoredTournamentResult {
  try {
    if (!isObject(value)) fail('tournament: expected an object');
    const version = value['schemaVersion'];
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
      fail('tournament.schemaVersion: missing or invalid');
    if (version > TOURNAMENT_SCHEMA_VERSION) {
      return {
        ok: false,
        problem: 'future-version',
        message:
          `Tournament saved by a newer version of the app (schema ${version}; ` +
          `this version understands up to ${TOURNAMENT_SCHEMA_VERSION}).`,
      };
    }
    const revision = value['revision'];
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
      fail('tournament.revision: expected an integer ≥ 0');
    const rawRounds = value['rounds'];
    if (!Array.isArray(rawRounds) || rawRounds.length > TOURNAMENT_LIMITS.rounds)
      fail(`tournament.rounds: expected up to ${TOURNAMENT_LIMITS.rounds} rounds`);
    const rounds = rawRounds.map((r, i) => parseRound(r, `tournament.rounds[${i}]`));
    if (new Set(rounds.map((r) => r.id)).size !== rounds.length)
      fail('tournament.rounds: repeated id');
    const playerCount = value['playerCount'] ?? null;
    if (
      playerCount !== null &&
      (typeof playerCount !== 'number' ||
        !Number.isInteger(playerCount) ||
        playerCount < 0 ||
        playerCount > LIMITS.playerCount)
    )
      fail('tournament.playerCount: invalid');

    const tournament: Tournament = {
      schemaVersion: TOURNAMENT_SCHEMA_VERSION,
      id: str(value, 'id', 'tournament', RECORD_LIMITS.idLength),
      name: str(value, 'name', 'tournament', LIMITS.name),
      date: str(value, 'date', 'tournament', 10),
      location: optional(value, 'location', 'tournament', LIMITS.location),
      format: str(value, 'format', 'tournament', RECORD_LIMITS.format),
      deck: parseDeck(value['deck']),
      list: parseList(value['list']),
      placement: optional(value, 'placement', 'tournament', LIMITS.placement),
      playerCount,
      notes: optional(value, 'notes', 'tournament', LIMITS.notes),
      rounds,
      // Versão 1 não tinha o campo: todo torneio começa aberto.
      finished: version >= 2 ? value['finished'] === true : false,
      createdAt: str(value, 'createdAt', 'tournament', RECORD_LIMITS.timestamp),
      updatedAt: str(value, 'updatedAt', 'tournament', RECORD_LIMITS.timestamp),
      revision,
    };
    if (tournament.id === '') fail('tournament.id: empty');
    if (!DATE_PATTERN.test(tournament.date)) fail('tournament.date: expected YYYY-MM-DD');
    return { ok: true, tournament, migrated: version < TOURNAMENT_SCHEMA_VERSION };
  } catch (error) {
    if (error instanceof ParseError)
      return { ok: false, problem: 'invalid', message: error.message };
    throw error;
  }
}

export type StoredTournamentRecord =
  | { readonly kind: 'tournament'; readonly tournament: Tournament }
  | {
      readonly kind: 'unreadable';
      readonly id: TournamentId;
      readonly problem: StoredDeckProblem;
      readonly message: string;
    };

export interface TournamentRepository {
  list(): Promise<readonly StoredTournamentRecord[]>;
  get(id: TournamentId): Promise<StoredTournamentRecord | null>;
  /** Grava se a revisão armazenada for `expectedRevision` (`null` = ainda não existe). */
  save(tournament: Tournament, expectedRevision: number | null): Promise<Tournament>;
  delete(id: TournamentId): Promise<void>;
}

export function toStoredTournamentRecord(id: TournamentId, value: unknown): StoredTournamentRecord {
  const result = parseStoredTournament(value);
  if (result.ok) return { kind: 'tournament', tournament: result.tournament };
  return { kind: 'unreadable', id, problem: result.problem, message: result.message };
}

/** Regra de gravação (revisão), igual à dos decks, wantlists e tierlists. */
export function prepareTournamentSave(
  current: unknown,
  tournament: Tournament,
  expectedRevision: number | null,
): Tournament {
  if (current === undefined) {
    if (expectedRevision !== null) {
      throw new DeckRepositoryError(
        'conflict',
        'The tournament was deleted in another tab or window.',
        { reason: 'deleted' },
      );
    }
    return { ...tournament, revision: 1 };
  }
  const record = toStoredTournamentRecord(tournament.id, current);
  if (record.kind === 'unreadable') throw new DeckRepositoryError('not-writable', record.message);
  if (record.tournament.revision !== expectedRevision) {
    throw new DeckRepositoryError(
      'conflict',
      'The tournament was changed in another tab or window after it was opened here.',
      { reason: 'changed' },
    );
  }
  return { ...tournament, revision: record.tournament.revision + 1 };
}

/** Implementação em memória (testes). */
export class MemoryTournamentRepository implements TournamentRepository {
  private readonly records = new Map<TournamentId, unknown>();

  constructor(initial: Iterable<readonly [TournamentId, unknown]> = []) {
    for (const [id, value] of initial) this.records.set(id, structuredClone(value));
  }

  async list(): Promise<readonly StoredTournamentRecord[]> {
    return [...this.records].map(([id, value]) => toStoredTournamentRecord(id, value));
  }

  async get(id: TournamentId): Promise<StoredTournamentRecord | null> {
    return this.records.has(id) ? toStoredTournamentRecord(id, this.records.get(id)) : null;
  }

  async save(tournament: Tournament, expectedRevision: number | null): Promise<Tournament> {
    const saved = prepareTournamentSave(
      this.records.get(tournament.id),
      tournament,
      expectedRevision,
    );
    this.records.set(tournament.id, structuredClone(saved));
    return saved;
  }

  async delete(id: TournamentId): Promise<void> {
    this.records.delete(id);
  }
}
