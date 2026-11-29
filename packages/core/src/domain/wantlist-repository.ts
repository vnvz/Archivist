import { DeckRepositoryError } from './deck-repository';
import type { StoredDeckProblem } from './deck-schema';
import { CARD_ID_PATTERN, RECORD_LIMITS } from './limits';
import {
  WANT_QUANTITY_MAX,
  WANTLIST_SCHEMA_VERSION,
  wantKeyString,
  type WantEntry,
  type Wantlist,
  type WantlistId,
} from './wantlist';

/**
 * Leitura segura e contrato de persistência de wantlists, no mesmo modelo dos
 * decks (`deck-schema.ts`, `deck-repository.ts`): registros ilegíveis são
 * preservados e mostrados como tal; cada gravação exige a revisão atual.
 * Os erros de gravação usam `DeckRepositoryError` (mesmos `kind`s), que
 * representa qualquer falha do armazenamento de dados do usuário.
 */

export type ParseStoredWantlistResult =
  | { readonly ok: true; readonly wantlist: Wantlist; readonly migrated: boolean }
  | { readonly ok: false; readonly problem: StoredDeckProblem; readonly message: string };

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

class ParseError extends Error {}
function fail(message: string): never {
  throw new ParseError(message);
}

const LIMITS = RECORD_LIMITS.wantlist;

/** Texto obrigatório com teto de tamanho (spec 10: dados lidos não são confiáveis). */
function str(raw: Raw, key: string, path: string, max: number): string {
  const value = raw[key];
  if (typeof value !== 'string') fail(`${path}.${key}: expected text`);
  if (value.length > max) fail(`${path}.${key}: more than ${max} characters`);
  return value;
}

function parseEntry(raw: unknown, path: string): WantEntry {
  if (!isObject(raw)) fail(`${path}: expected an object`);
  const cardId = str(raw, 'cardId', path, 10);
  if (!CARD_ID_PATTERN.test(cardId)) fail(`${path}.cardId: invalid`);
  const quantity = raw['quantity'];
  if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1) {
    fail(`${path}.quantity: expected an integer ≥ 1`);
  }
  const editionId = raw['editionId'] ?? null;
  if (editionId !== null && (typeof editionId !== 'string' || !CARD_ID_PATTERN.test(editionId))) {
    fail(`${path}.editionId: expected an edition id or null`);
  }
  const note = raw['note'] ?? '';
  if (typeof note !== 'string') fail(`${path}.note: expected text`);
  if (note.length > LIMITS.note) fail(`${path}.note: more than ${LIMITS.note} characters`);
  return {
    cardId,
    editionId,
    quantity: Math.min(quantity, WANT_QUANTITY_MAX),
    nameSnapshot: str(raw, 'nameSnapshot', path, RECORD_LIMITS.nameSnapshot),
    note,
  };
}

/** Junta entradas repetidas (mesma carta e versão) somando quantidades, sem perder cópias. */
function mergeDuplicates(entries: readonly WantEntry[]): readonly WantEntry[] {
  const byKey = new Map<string, WantEntry>();
  for (const entry of entries) {
    const key = wantKeyString(entry);
    const existing = byKey.get(key);
    byKey.set(
      key,
      existing
        ? {
            ...existing,
            quantity: Math.min(WANT_QUANTITY_MAX, existing.quantity + entry.quantity),
            note: existing.note || entry.note,
          }
        : entry,
    );
  }
  return byKey.size === entries.length ? entries : [...byKey.values()];
}

export function parseStoredWantlist(value: unknown): ParseStoredWantlistResult {
  try {
    if (!isObject(value)) fail('wantlist: expected an object');
    const version = value['schemaVersion'];
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      fail('wantlist.schemaVersion: missing or invalid');
    }
    if (version > WANTLIST_SCHEMA_VERSION) {
      return {
        ok: false,
        problem: 'future-version',
        message:
          `Wantlist saved by a newer version of the app (schema ${version}; ` +
          `this version understands up to ${WANTLIST_SCHEMA_VERSION}).`,
      };
    }
    const revision = value['revision'];
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
      fail('wantlist.revision: expected an integer ≥ 0');
    }
    const rawEntries = value['entries'];
    if (!Array.isArray(rawEntries)) fail('wantlist.entries: expected a list');
    if (rawEntries.length > LIMITS.entries)
      fail(`wantlist.entries: more than ${LIMITS.entries} items`);
    const notes = typeof value['notes'] === 'string' ? value['notes'] : '';
    if (notes.length > LIMITS.notes) fail(`wantlist.notes: more than ${LIMITS.notes} characters`);
    const parsed = rawEntries.map((e, i) => parseEntry(e, `wantlist.entries[${i}]`));
    const entries = mergeDuplicates(parsed);
    const wantlist: Wantlist = {
      schemaVersion: WANTLIST_SCHEMA_VERSION,
      id: str(value, 'id', 'wantlist', RECORD_LIMITS.idLength),
      name: str(value, 'name', 'wantlist', LIMITS.name),
      entries,
      notes,
      createdAt: str(value, 'createdAt', 'wantlist', RECORD_LIMITS.timestamp),
      updatedAt: str(value, 'updatedAt', 'wantlist', RECORD_LIMITS.timestamp),
      revision,
    };
    if (wantlist.id === '') fail('wantlist.id: empty');
    return { ok: true, wantlist, migrated: entries !== parsed };
  } catch (error) {
    if (error instanceof ParseError)
      return { ok: false, problem: 'invalid', message: error.message };
    throw error;
  }
}

export type StoredWantlistRecord =
  | { readonly kind: 'wantlist'; readonly wantlist: Wantlist }
  | {
      readonly kind: 'unreadable';
      readonly id: WantlistId;
      readonly problem: StoredDeckProblem;
      readonly message: string;
    };

export interface WantlistRepository {
  list(): Promise<readonly StoredWantlistRecord[]>;
  get(id: WantlistId): Promise<StoredWantlistRecord | null>;
  /** Grava se a revisão armazenada for `expectedRevision` (`null` = ainda não existe). */
  save(wantlist: Wantlist, expectedRevision: number | null): Promise<Wantlist>;
  delete(id: WantlistId): Promise<void>;
}

export function toStoredWantlistRecord(id: WantlistId, value: unknown): StoredWantlistRecord {
  const result = parseStoredWantlist(value);
  if (result.ok) return { kind: 'wantlist', wantlist: result.wantlist };
  return { kind: 'unreadable', id, problem: result.problem, message: result.message };
}

/** Regra de gravação (revisão), igual à dos decks. */
export function prepareWantlistSave(
  current: unknown,
  wantlist: Wantlist,
  expectedRevision: number | null,
): Wantlist {
  if (current === undefined) {
    if (expectedRevision !== null) {
      throw new DeckRepositoryError(
        'conflict',
        'The wantlist was deleted in another tab or window.',
        { reason: 'deleted' },
      );
    }
    return { ...wantlist, revision: 1 };
  }
  const record = toStoredWantlistRecord(wantlist.id, current);
  if (record.kind === 'unreadable') throw new DeckRepositoryError('not-writable', record.message);
  if (record.wantlist.revision !== expectedRevision) {
    throw new DeckRepositoryError(
      'conflict',
      'The wantlist was changed in another tab or window after it was opened here.',
      { reason: 'changed' },
    );
  }
  return { ...wantlist, revision: record.wantlist.revision + 1 };
}

/** Implementação em memória (testes). */
export class MemoryWantlistRepository implements WantlistRepository {
  private readonly records = new Map<WantlistId, unknown>();

  constructor(initial: Iterable<readonly [WantlistId, unknown]> = []) {
    for (const [id, value] of initial) this.records.set(id, structuredClone(value));
  }

  async list(): Promise<readonly StoredWantlistRecord[]> {
    return [...this.records].map(([id, value]) => toStoredWantlistRecord(id, value));
  }

  async get(id: WantlistId): Promise<StoredWantlistRecord | null> {
    return this.records.has(id) ? toStoredWantlistRecord(id, this.records.get(id)) : null;
  }

  async save(wantlist: Wantlist, expectedRevision: number | null): Promise<Wantlist> {
    const saved = prepareWantlistSave(this.records.get(wantlist.id), wantlist, expectedRevision);
    this.records.set(wantlist.id, structuredClone(saved));
    return saved;
  }

  async delete(id: WantlistId): Promise<void> {
    this.records.delete(id);
  }
}
