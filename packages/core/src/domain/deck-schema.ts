import {
  DECK_SCHEMA_VERSION,
  createEmptyZones,
  type Deck,
  type DeckEntry,
  type DeckVersion,
} from './deck';
import { CARD_ID_PATTERN, RECORD_LIMITS } from './limits';
import { ZONE_IDS, isZoneId, type ZoneId } from './zones';

const LIMITS = RECORD_LIMITS.deck;

/**
 * Leitura segura de decks persistidos (IndexedDB, backup JSON).
 *
 * Valida a estrutura e aplica migrações de `schemaVersion` antigas até a atual.
 * Nunca descarta cartas em silêncio: dados que não podem ser interpretados sem
 * perda resultam em erro, para que a camada de persistência preserve o registro
 * original e o mostre ao usuário como ilegível.
 */

export type StoredDeckProblem =
  | 'invalid' // estrutura irreconhecível ou campos inválidos
  | 'future-version'; // gravado por uma versão mais nova do app

export type ParseStoredDeckResult =
  | { readonly ok: true; readonly deck: Deck; readonly migrated: boolean }
  | { readonly ok: false; readonly problem: StoredDeckProblem; readonly message: string };

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

class ParseError extends Error {}

function fail(message: string): never {
  throw new ParseError(message);
}

/** Texto obrigatório com teto de tamanho (spec 10: dados lidos não são confiáveis). */
function str(raw: Raw, key: string, path: string, max: number): string {
  const value = raw[key];
  if (typeof value !== 'string') fail(`${path}.${key}: expected text`);
  if (value.length > max) fail(`${path}.${key}: more than ${max} characters`);
  return value;
}

/** Lista com teto de itens, conferido antes de percorrer (registro adulterado não trava). */
function list(value: unknown, max: number, path: string): readonly unknown[] {
  if (!Array.isArray(value)) fail(`${path}: expected a list`);
  if (value.length > max) fail(`${path}: more than ${max} items`);
  return value;
}

function parseEntry(raw: unknown, path: string): DeckEntry {
  if (!isObject(raw)) fail(`${path}: expected an object`);
  const cardId = str(raw, 'cardId', path, 10);
  if (!CARD_ID_PATTERN.test(cardId)) fail(`${path}.cardId: invalid`);
  const quantity = raw['quantity'];
  if (
    typeof quantity !== 'number' ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > LIMITS.quantity
  ) {
    fail(`${path}.quantity: expected an integer from 1 to ${LIMITS.quantity}`);
  }
  const editionId = raw['editionId'] ?? null;
  if (editionId !== null && (typeof editionId !== 'string' || !CARD_ID_PATTERN.test(editionId))) {
    fail(`${path}.editionId: expected an edition id or null`);
  }
  return {
    cardId,
    quantity,
    nameSnapshot: str(raw, 'nameSnapshot', path, RECORD_LIMITS.nameSnapshot),
    editionId,
  };
}

/** Junta entradas repetidas da mesma carta (somando quantidades), sem perder cópias. */
function mergeDuplicates(entries: readonly DeckEntry[]): readonly DeckEntry[] {
  const byId = new Map<string, DeckEntry>();
  for (const entry of entries) {
    const existing = byId.get(entry.cardId);
    byId.set(
      entry.cardId,
      existing ? { ...existing, quantity: existing.quantity + entry.quantity } : entry,
    );
  }
  return byId.size === entries.length ? entries : [...byId.values()];
}

function parseZones(
  raw: unknown,
  path = 'deck.zones',
): { zones: Deck['zones']; normalized: boolean } {
  if (!isObject(raw)) fail(`${path}: expected an object`);
  const zones: Record<ZoneId, readonly DeckEntry[]> = { ...createEmptyZones() };
  let normalized = false;
  for (const [key, value] of Object.entries(raw)) {
    if (!isZoneId(key)) fail(`${path}.${key}: unknown zone`);
    const entries = list(value, LIMITS.zoneEntries, `${path}.${key}`).map((entry, i) =>
      parseEntry(entry, `${path}.${key}[${i}]`),
    );
    const merged = mergeDuplicates(entries);
    if (merged.some((entry) => entry.quantity > LIMITS.quantity))
      fail(`${path}.${key}: more than ${LIMITS.quantity} copies of a card`);
    if (merged !== entries) normalized = true;
    zones[key] = merged;
  }
  if (ZONE_IDS.some((zone) => !(zone in raw))) normalized = true;
  return { zones, normalized };
}

function parseTags(raw: unknown): readonly string[] {
  const tags = list(raw, LIMITS.tags, 'deck.tags');
  if (tags.some((t) => typeof t !== 'string')) fail('deck.tags: expected a list of text');
  if (tags.some((t) => (t as string).length > LIMITS.tagLength))
    fail(`deck.tags: a tag has more than ${LIMITS.tagLength} characters`);
  return tags as string[];
}

function parseVersions(raw: unknown): { versions: readonly DeckVersion[]; normalized: boolean } {
  let normalized = false;
  const versions = list(raw, LIMITS.versions, 'deck.versions').map((value, i): DeckVersion => {
    const path = `deck.versions[${i}]`;
    if (!isObject(value)) fail(`${path}: expected an object`);
    const parsed = parseZones(value['zones'], `${path}.zones`);
    if (parsed.normalized) normalized = true;
    return {
      id: str(value, 'id', path, RECORD_LIMITS.idLength),
      label: str(value, 'label', path, LIMITS.versionLabel),
      createdAt: str(value, 'createdAt', path, RECORD_LIMITS.timestamp),
      format: str(value, 'format', path, RECORD_LIMITS.format),
      zones: parsed.zones,
    };
  });
  return { versions, normalized };
}

/** Migrações: cada função leva um registro da versão N para N + 1. */
const MIGRATIONS: Readonly<Record<number, (raw: Raw) => Raw>> = {
  // 1 → 2: adiciona `revision`.
  1: (raw) => ({ ...raw, schemaVersion: 2, revision: 0 }),
  // 2 → 3: adiciona a zona `tokens` (vazia).
  2: (raw) => ({
    ...raw,
    schemaVersion: 3,
    zones: isObject(raw['zones']) ? { ...raw['zones'], tokens: [] } : raw['zones'],
  }),
  // 3 → 4: adiciona `favorite` (desmarcado).
  3: (raw) => ({ ...raw, schemaVersion: 4, favorite: false }),
  // 4 → 5: sem pasta, sem tags e sem versões salvas.
  4: (raw) => ({ ...raw, schemaVersion: 5, folder: null, tags: [], versions: [] }),
  // 5 → 6: adiciona a zona `song` (vazia). As versões salvas ganham a zona ao serem lidas.
  5: (raw) => ({
    ...raw,
    schemaVersion: 6,
    zones: isObject(raw['zones']) ? { ...raw['zones'], song: [] } : raw['zones'],
  }),
};

export function parseStoredDeck(value: unknown): ParseStoredDeckResult {
  try {
    if (!isObject(value)) fail('deck: expected an object');
    const version = value['schemaVersion'];
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      fail('deck.schemaVersion: missing or invalid');
    }
    if (version > DECK_SCHEMA_VERSION) {
      return {
        ok: false,
        problem: 'future-version',
        message:
          `Deck saved by a newer version of the app (schema ${version}; ` +
          `this version understands up to ${DECK_SCHEMA_VERSION}).`,
      };
    }

    let raw: Raw = value;
    for (let v = version; v < DECK_SCHEMA_VERSION; v++) {
      const migrate = MIGRATIONS[v];
      if (!migrate) fail(`deck.schemaVersion: no migration from ${v}`);
      raw = migrate(raw);
    }

    const revision = raw['revision'];
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
      fail('deck.revision: expected an integer ≥ 0');
    }
    const favorite = raw['favorite'];
    if (typeof favorite !== 'boolean') fail('deck.favorite: expected true or false');
    const folder = raw['folder'];
    if (folder !== null && typeof folder !== 'string') fail('deck.folder: expected text or null');
    if (typeof folder === 'string' && folder.length > LIMITS.folder)
      fail(`deck.folder: more than ${LIMITS.folder} characters`);
    const notes = typeof raw['notes'] === 'string' ? raw['notes'] : '';
    if (notes.length > LIMITS.notes) fail(`deck.notes: more than ${LIMITS.notes} characters`);
    const tags = parseTags(raw['tags']);
    const parsedVersions = parseVersions(raw['versions']);
    const { zones, normalized } = parseZones(raw['zones']);
    const deck: Deck = {
      schemaVersion: DECK_SCHEMA_VERSION,
      id: str(raw, 'id', 'deck', RECORD_LIMITS.idLength),
      name: str(raw, 'name', 'deck', LIMITS.name),
      format: str(raw, 'format', 'deck', RECORD_LIMITS.format),
      zones,
      notes,
      favorite,
      folder,
      tags,
      versions: parsedVersions.versions,
      createdAt: str(raw, 'createdAt', 'deck', RECORD_LIMITS.timestamp),
      updatedAt: str(raw, 'updatedAt', 'deck', RECORD_LIMITS.timestamp),
      revision,
    };
    if (deck.id === '') fail('deck.id: empty');
    return {
      ok: true,
      deck,
      migrated: version !== DECK_SCHEMA_VERSION || normalized || parsedVersions.normalized,
    };
  } catch (error) {
    if (error instanceof ParseError)
      return { ok: false, problem: 'invalid', message: error.message };
    throw error;
  }
}
