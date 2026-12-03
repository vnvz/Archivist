import { DeckRepositoryError } from './deck-repository';
import type { StoredDeckProblem } from './deck-schema';
import { CARD_ID_PATTERN, RECORD_LIMITS } from './limits';
import {
  BINDER_QUANTITY_MAX,
  BINDER_SCHEMA_VERSION,
  binderKeyString,
  isBinderCondition,
  isBinderFinish,
  type Binder,
  type BinderEntry,
  type BinderId,
} from './binder';

/**
 * Leitura segura e contrato de persistência de binders, cópia do modelo das
 * wantlists (`wantlist-repository.ts`): registros ilegíveis (acabamento ou
 * condição desconhecidos, tetos de `RECORD_LIMITS.binder` ultrapassados, versão
 * mais nova) são preservados e mostrados como tal; cada gravação exige a
 * revisão atual. Erros de gravação usam `DeckRepositoryError`.
 */

export type ParseStoredBinderResult =
  | { readonly ok: true; readonly binder: Binder; readonly migrated: boolean }
  | { readonly ok: false; readonly problem: StoredDeckProblem; readonly message: string };

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

class ParseError extends Error {}
function fail(message: string): never {
  throw new ParseError(message);
}

const LIMITS = RECORD_LIMITS.binder;

/** Texto obrigatório com teto de tamanho (spec 10: dados lidos não são confiáveis). */
function str(raw: Raw, key: string, path: string, max: number): string {
  const value = raw[key];
  if (typeof value !== 'string') fail(`${path}.${key}: expected text`);
  if (value.length > max) fail(`${path}.${key}: more than ${max} characters`);
  return value;
}

function parseEntry(raw: unknown, path: string): BinderEntry {
  if (!isObject(raw)) fail(`${path}: expected an object`);
  const cardId = str(raw, 'cardId', path, 10);
  if (!CARD_ID_PATTERN.test(cardId)) fail(`${path}.cardId: invalid`);
  const editionId = str(raw, 'editionId', path, 10);
  if (!CARD_ID_PATTERN.test(editionId)) fail(`${path}.editionId: invalid`);
  const quantity = raw['quantity'];
  if (
    typeof quantity !== 'number' ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > LIMITS.quantity
  ) {
    fail(`${path}.quantity: expected an integer from 1 to ${LIMITS.quantity}`);
  }
  const finish = raw['finish'];
  if (!isBinderFinish(finish)) fail(`${path}.finish: unknown finish`);
  const condition = raw['condition'];
  if (!isBinderCondition(condition)) fail(`${path}.condition: unknown condition`);
  const note = raw['note'] ?? '';
  if (typeof note !== 'string') fail(`${path}.note: expected text`);
  if (note.length > LIMITS.note) fail(`${path}.note: more than ${LIMITS.note} characters`);
  return {
    cardId,
    editionId,
    finish,
    condition,
    quantity,
    nameSnapshot: str(raw, 'nameSnapshot', path, RECORD_LIMITS.nameSnapshot),
    note,
  };
}

/** Junta entradas repetidas (mesma chave) somando quantidades, sem perder cópias. */
function mergeDuplicates(entries: readonly BinderEntry[]): readonly BinderEntry[] {
  const byKey = new Map<string, BinderEntry>();
  for (const entry of entries) {
    const key = binderKeyString(entry);
    const existing = byKey.get(key);
    byKey.set(
      key,
      existing
        ? {
            ...existing,
            quantity: Math.min(BINDER_QUANTITY_MAX, existing.quantity + entry.quantity),
            note: existing.note || entry.note,
          }
        : entry,
    );
  }
  return byKey.size === entries.length ? entries : [...byKey.values()];
}

export function parseStoredBinder(value: unknown): ParseStoredBinderResult {
  try {
    if (!isObject(value)) fail('binder: expected an object');
    const version = value['schemaVersion'];
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      fail('binder.schemaVersion: missing or invalid');
    }
    if (version > BINDER_SCHEMA_VERSION) {
      return {
        ok: false,
        problem: 'future-version',
        message:
          `Binder saved by a newer version of the app (schema ${version}; ` +
          `this version understands up to ${BINDER_SCHEMA_VERSION}).`,
      };
    }
    const revision = value['revision'];
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
      fail('binder.revision: expected an integer ≥ 0');
    }
    const rawEntries = value['entries'];
    if (!Array.isArray(rawEntries)) fail('binder.entries: expected a list');
    if (rawEntries.length > LIMITS.entries)
      fail(`binder.entries: more than ${LIMITS.entries} items`);
    const notes = typeof value['notes'] === 'string' ? value['notes'] : '';
    if (notes.length > LIMITS.notes) fail(`binder.notes: more than ${LIMITS.notes} characters`);
    const parsed = rawEntries.map((e, i) => parseEntry(e, `binder.entries[${i}]`));
    const entries = mergeDuplicates(parsed);
    const binder: Binder = {
      schemaVersion: BINDER_SCHEMA_VERSION,
      id: str(value, 'id', 'binder', RECORD_LIMITS.idLength),
      name: str(value, 'name', 'binder', LIMITS.name),
      entries,
      notes,
      createdAt: str(value, 'createdAt', 'binder', RECORD_LIMITS.timestamp),
      updatedAt: str(value, 'updatedAt', 'binder', RECORD_LIMITS.timestamp),
      revision,
    };
    if (binder.id === '') fail('binder.id: empty');
    return { ok: true, binder, migrated: entries !== parsed };
  } catch (error) {
    if (error instanceof ParseError)
      return { ok: false, problem: 'invalid', message: error.message };
    throw error;
  }
}

export type StoredBinderRecord =
  | { readonly kind: 'binder'; readonly binder: Binder }
  | {
      readonly kind: 'unreadable';
      readonly id: BinderId;
      readonly problem: StoredDeckProblem;
      readonly message: string;
    };

export interface BinderRepository {
  list(): Promise<readonly StoredBinderRecord[]>;
  get(id: BinderId): Promise<StoredBinderRecord | null>;
  /** Grava se a revisão armazenada for `expectedRevision` (`null` = ainda não existe). */
  save(binder: Binder, expectedRevision: number | null): Promise<Binder>;
  delete(id: BinderId): Promise<void>;
}

export function toStoredBinderRecord(id: BinderId, value: unknown): StoredBinderRecord {
  const result = parseStoredBinder(value);
  if (result.ok) return { kind: 'binder', binder: result.binder };
  return { kind: 'unreadable', id, problem: result.problem, message: result.message };
}

/** Regra de gravação (revisão), igual à dos decks. */
export function prepareBinderSave(
  current: unknown,
  binder: Binder,
  expectedRevision: number | null,
): Binder {
  if (current === undefined) {
    if (expectedRevision !== null) {
      throw new DeckRepositoryError(
        'conflict',
        'The binder was deleted in another tab or window.',
        { reason: 'deleted' },
      );
    }
    return { ...binder, revision: 1 };
  }
  const record = toStoredBinderRecord(binder.id, current);
  if (record.kind === 'unreadable') throw new DeckRepositoryError('not-writable', record.message);
  if (record.binder.revision !== expectedRevision) {
    throw new DeckRepositoryError(
      'conflict',
      'The binder was changed in another tab or window after it was opened here.',
      { reason: 'changed' },
    );
  }
  return { ...binder, revision: record.binder.revision + 1 };
}

/** Implementação em memória (testes). */
export class MemoryBinderRepository implements BinderRepository {
  private readonly records = new Map<BinderId, unknown>();

  constructor(initial: Iterable<readonly [BinderId, unknown]> = []) {
    for (const [id, value] of initial) this.records.set(id, structuredClone(value));
  }

  async list(): Promise<readonly StoredBinderRecord[]> {
    return [...this.records].map(([id, value]) => toStoredBinderRecord(id, value));
  }

  async get(id: BinderId): Promise<StoredBinderRecord | null> {
    return this.records.has(id) ? toStoredBinderRecord(id, this.records.get(id)) : null;
  }

  async save(binder: Binder, expectedRevision: number | null): Promise<Binder> {
    const saved = prepareBinderSave(this.records.get(binder.id), binder, expectedRevision);
    this.records.set(binder.id, structuredClone(saved));
    return saved;
  }

  async delete(id: BinderId): Promise<void> {
    this.records.delete(id);
  }
}
