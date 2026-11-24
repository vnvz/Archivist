import { EMPTY_QUERY, type CardQuery } from '../catalog/search';
import { DeckRepositoryError } from './deck-repository';
import type { StoredDeckProblem } from './deck-schema';
import {
  TIERLIST_SCHEMA_VERSION,
  TIERS_MAX,
  UNRANKED,
  normalizeTierColor,
  type Tier,
  type TierItem,
  type Tierlist,
  type TierlistFilter,
  type TierlistId,
  type TierlistSubject,
} from './tierlist';

/**
 * Leitura segura e contrato de persistência de tierlists, no mesmo modelo dos
 * decks e wantlists: registros ilegíveis são preservados e mostrados como tal
 * (nunca apagados nem sobrescritos); cada gravação exige a revisão atual.
 */

export type ParseStoredTierlistResult =
  | { readonly ok: true; readonly tierlist: Tierlist; readonly migrated: boolean }
  | { readonly ok: false; readonly problem: StoredDeckProblem; readonly message: string };

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

class ParseError extends Error {}
function fail(message: string): never {
  throw new ParseError(message);
}

function str(raw: Raw, key: string, path: string): string {
  const value = raw[key];
  if (typeof value !== 'string') fail(`${path}.${key}: expected text`);
  return value;
}

function parseItem(raw: unknown, path: string): TierItem {
  if (!isObject(raw)) fail(`${path}: expected an object`);
  const cardId = str(raw, 'cardId', path);
  if (cardId === '') fail(`${path}.cardId: empty`);
  const editionId = raw['editionId'] ?? null;
  if (editionId !== null && typeof editionId !== 'string')
    fail(`${path}.editionId: expected text or null`);
  return { cardId, nameSnapshot: str(raw, 'nameSnapshot', path), editionId };
}

function parseTier(raw: unknown, path: string): Tier {
  if (!isObject(raw)) fail(`${path}: expected an object`);
  const id = str(raw, 'id', path);
  if (id === '' || id === UNRANKED) fail(`${path}.id: invalid`);
  let color: string;
  try {
    color = normalizeTierColor(str(raw, 'color', path));
  } catch {
    fail(`${path}.color: invalid`);
  }
  return { id, label: str(raw, 'label', path), color };
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const numbers = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)) : [];

/** Filtro salvo: campos desconhecidos ou inválidos voltam ao padrão (é só informativo). */
function parseFilter(raw: unknown): TierlistFilter | null {
  if (!isObject(raw)) return null;
  const q = isObject(raw['query']) ? raw['query'] : {};
  const query: CardQuery = {
    ...EMPTY_QUERY,
    text: typeof q['text'] === 'string' ? q['text'] : '',
    searchEffect: q['searchEffect'] === true,
    types: strings(q['types']),
    elements: strings(q['elements']),
    classes: strings(q['classes']),
    costKind: q['costKind'] === 'memory' || q['costKind'] === 'reserve' ? q['costKind'] : 'any',
    costs: strings(q['costs']) as CardQuery['costs'],
    rarities: numbers(q['rarities']),
    setPrefix: typeof q['setPrefix'] === 'string' ? q['setPrefix'] : null,
    hideBannedIn: typeof q['hideBannedIn'] === 'string' ? q['hideBannedIn'] : null,
  };
  return { query, levels: numbers(raw['levels']) };
}

function parseSubject(raw: unknown): TierlistSubject {
  if (!isObject(raw)) fail('tierlist.subject: expected an object');
  const kind = raw['kind'];
  if (kind !== 'champions' && kind !== 'cards') fail('tierlist.subject.kind: invalid');
  return { kind, filter: parseFilter(raw['filter']) };
}

/**
 * Garante a invariante (cada carta uma vez): uma repetição fica só na
 * primeira posição (tiers de cima para baixo, depois "Sem tier"). Nada se
 * perde: a carta continua na tierlist.
 */
function dedupe(
  tiers: readonly Tier[],
  placements: Record<string, TierItem[]>,
  unranked: TierItem[],
): boolean {
  const seen = new Set<string>();
  let changed = false;
  const keep = (items: TierItem[]) =>
    items.filter((item) => {
      if (seen.has(item.cardId)) {
        changed = true;
        return false;
      }
      seen.add(item.cardId);
      return true;
    });
  for (const tier of tiers) placements[tier.id] = keep(placements[tier.id] ?? []);
  unranked.splice(0, unranked.length, ...keep(unranked));
  return changed;
}

export function parseStoredTierlist(value: unknown): ParseStoredTierlistResult {
  try {
    if (!isObject(value)) fail('tierlist: expected an object');
    const version = value['schemaVersion'];
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
      fail('tierlist.schemaVersion: missing or invalid');
    if (version > TIERLIST_SCHEMA_VERSION) {
      return {
        ok: false,
        problem: 'future-version',
        message:
          `Tierlist saved by a newer version of the app (schema ${version}; ` +
          `this version understands up to ${TIERLIST_SCHEMA_VERSION}).`,
      };
    }
    const revision = value['revision'];
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
      fail('tierlist.revision: expected an integer ≥ 0');

    const rawTiers = value['tiers'];
    if (!Array.isArray(rawTiers) || rawTiers.length < 1 || rawTiers.length > TIERS_MAX)
      fail(`tierlist.tiers: expected 1 to ${TIERS_MAX} tiers`);
    const tiers = rawTiers.map((t, i) => parseTier(t, `tierlist.tiers[${i}]`));
    if (new Set(tiers.map((t) => t.id)).size !== tiers.length) fail('tierlist.tiers: repeated id');

    const rawPlacements = value['placements'];
    if (!isObject(rawPlacements)) fail('tierlist.placements: expected an object');
    const placements: Record<string, TierItem[]> = {};
    for (const tier of tiers) {
      const items = rawPlacements[tier.id] ?? [];
      if (!Array.isArray(items)) fail(`tierlist.placements.${tier.id}: expected a list`);
      placements[tier.id] = items.map((item, i) =>
        parseItem(item, `tierlist.placements.${tier.id}[${i}]`),
      );
    }
    const rawUnranked = value['unranked'];
    if (!Array.isArray(rawUnranked)) fail('tierlist.unranked: expected a list');
    const unranked = rawUnranked.map((item, i) => parseItem(item, `tierlist.unranked[${i}]`));
    // Itens de um tier que não está na lista de tiers: não somem, vão para "Sem tier".
    let migrated = false;
    for (const [id, items] of Object.entries(rawPlacements)) {
      if (tiers.some((t) => t.id === id) || !Array.isArray(items)) continue;
      unranked.push(...items.map((item, i) => parseItem(item, `tierlist.placements.${id}[${i}]`)));
      migrated = true;
    }
    migrated = dedupe(tiers, placements, unranked) || migrated;

    const tierlist: Tierlist = {
      schemaVersion: TIERLIST_SCHEMA_VERSION,
      id: str(value, 'id', 'tierlist'),
      name: str(value, 'name', 'tierlist'),
      description: typeof value['description'] === 'string' ? value['description'] : '',
      subject: parseSubject(value['subject']),
      tiers,
      placements,
      unranked,
      createdAt: str(value, 'createdAt', 'tierlist'),
      updatedAt: str(value, 'updatedAt', 'tierlist'),
      revision,
    };
    if (tierlist.id === '') fail('tierlist.id: empty');
    return { ok: true, tierlist, migrated };
  } catch (error) {
    if (error instanceof ParseError)
      return { ok: false, problem: 'invalid', message: error.message };
    throw error;
  }
}

export type StoredTierlistRecord =
  | { readonly kind: 'tierlist'; readonly tierlist: Tierlist }
  | {
      readonly kind: 'unreadable';
      readonly id: TierlistId;
      readonly problem: StoredDeckProblem;
      readonly message: string;
    };

export interface TierlistRepository {
  list(): Promise<readonly StoredTierlistRecord[]>;
  get(id: TierlistId): Promise<StoredTierlistRecord | null>;
  /** Grava se a revisão armazenada for `expectedRevision` (`null` = ainda não existe). */
  save(tierlist: Tierlist, expectedRevision: number | null): Promise<Tierlist>;
  delete(id: TierlistId): Promise<void>;
}

export function toStoredTierlistRecord(id: TierlistId, value: unknown): StoredTierlistRecord {
  const result = parseStoredTierlist(value);
  if (result.ok) return { kind: 'tierlist', tierlist: result.tierlist };
  return { kind: 'unreadable', id, problem: result.problem, message: result.message };
}

/** Regra de gravação (revisão), igual à dos decks e wantlists. */
export function prepareTierlistSave(
  current: unknown,
  tierlist: Tierlist,
  expectedRevision: number | null,
): Tierlist {
  if (current === undefined) {
    if (expectedRevision !== null) {
      throw new DeckRepositoryError(
        'conflict',
        'The tierlist was deleted in another tab or window.',
        { reason: 'deleted' },
      );
    }
    return { ...tierlist, revision: 1 };
  }
  const record = toStoredTierlistRecord(tierlist.id, current);
  if (record.kind === 'unreadable') throw new DeckRepositoryError('not-writable', record.message);
  if (record.tierlist.revision !== expectedRevision) {
    throw new DeckRepositoryError(
      'conflict',
      'The tierlist was changed in another tab or window after it was opened here.',
      { reason: 'changed' },
    );
  }
  return { ...tierlist, revision: record.tierlist.revision + 1 };
}

/** Implementação em memória (testes). */
export class MemoryTierlistRepository implements TierlistRepository {
  private readonly records = new Map<TierlistId, unknown>();

  constructor(initial: Iterable<readonly [TierlistId, unknown]> = []) {
    for (const [id, value] of initial) this.records.set(id, structuredClone(value));
  }

  async list(): Promise<readonly StoredTierlistRecord[]> {
    return [...this.records].map(([id, value]) => toStoredTierlistRecord(id, value));
  }

  async get(id: TierlistId): Promise<StoredTierlistRecord | null> {
    return this.records.has(id) ? toStoredTierlistRecord(id, this.records.get(id)) : null;
  }

  async save(tierlist: Tierlist, expectedRevision: number | null): Promise<Tierlist> {
    const saved = prepareTierlistSave(this.records.get(tierlist.id), tierlist, expectedRevision);
    this.records.set(tierlist.id, structuredClone(saved));
    return saved;
  }

  async delete(id: TierlistId): Promise<void> {
    this.records.delete(id);
  }
}
