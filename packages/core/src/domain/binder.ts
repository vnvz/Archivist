import type { CardId, EditionId } from './card';

/**
 * Binders: a coleção pessoal do jogador (spec `docs/specs/12-BINDER.md`). Cada
 * binder tem nome e guarda as cartas que a pessoa possui: carta, edição
 * (obrigatória), acabamento, condição, quantidade e observação. Organização
 * pessoal, sem regras de jogo nem validação de legalidade (mesma linha da
 * wantlist). O valor de referência (`prices/binder-price.ts`) é calculado na
 * exibição.
 *
 * Acabamento (decisão do usuário, 2026-12-03): `normal`, `foil` ou
 * `curio-foil`. Todo padrão Curio (Aurora, Interference…) é `curio-foil`.
 * "Armaments" não é acabamento: é set (RDOA/FTCA), já é edição no catálogo.
 * A API oficial não informa acabamento: o usuário escolhe, e o app não
 * confere se a edição existe nele.
 *
 * Condição: escala do TCGplayer (NM, LP, MP, HP, DMG), padrão NM. O idioma fica
 * na observação livre.
 */

/**
 * Versão do esquema persistido. Incrementar ao mudar a forma e adicionar uma
 * migração em `parseStoredBinder`.
 *
 * Histórico:
 * - 1: modelo inicial (2026-12-03).
 */
export const BINDER_SCHEMA_VERSION = 1;

export type BinderId = string;

/** Acabamentos, na ordem de exibição. Lista fechada: o banco recusa outros valores. */
export const BINDER_FINISHES = ['normal', 'foil', 'curio-foil'] as const;
export type BinderFinish = (typeof BINDER_FINISHES)[number];

/** Condições (escala do TCGplayer), da melhor para a pior. */
export const BINDER_CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'] as const;
export type BinderCondition = (typeof BINDER_CONDITIONS)[number];

export const DEFAULT_BINDER_FINISH: BinderFinish = 'normal';
export const DEFAULT_BINDER_CONDITION: BinderCondition = 'NM';

/** Tamanho máximo do nome (limite técnico de interface). */
export const BINDER_NAME_MAX_LENGTH = 100;
/** Tamanho máximo das notas do binder. */
export const BINDER_NOTES_MAX_LENGTH = 10_000;
/** Tamanho máximo da observação de uma carta (igual à wantlist). */
export const BINDER_NOTE_MAX_LENGTH = 60;
/** Quantidade máxima por entrada (limite técnico). */
export const BINDER_QUANTITY_MAX = 999;
/**
 * Entradas (combinações carta/edição/acabamento/condição) por binder. Medido em
 * 2026-12-03 com o catálogo real: 5.000 entradas realistas = 715 KB, mas o pior
 * caso que a interface permite (observação cheia em todas, quantidade 999, notas
 * cheias) = 1.054 KB, acima do limite de 1 MB por registro. Com 4.000, o pior
 * caso fica em 851 KB.
 */
export const BINDER_ENTRIES_MAX = 4_000;

export const isBinderFinish = (value: unknown): value is BinderFinish =>
  typeof value === 'string' && (BINDER_FINISHES as readonly string[]).includes(value);

export const isBinderCondition = (value: unknown): value is BinderCondition =>
  typeof value === 'string' && (BINDER_CONDITIONS as readonly string[]).includes(value);

/** O acabamento tem brilho (foil ou Curio). */
export const isFoilFinish = (finish: BinderFinish): boolean => finish !== 'normal';

/**
 * Carta da coleção. Invariantes: no máximo uma entrada por (`cardId`,
 * `editionId`, `finish`, `condition`); `quantity` inteiro entre 1 e
 * `BINDER_QUANTITY_MAX`.
 */
export interface BinderEntry {
  readonly cardId: CardId;
  readonly editionId: EditionId;
  readonly finish: BinderFinish;
  readonly condition: BinderCondition;
  readonly quantity: number;
  /** Nome da carta ao ser adicionada (exibição sem o catálogo carregado). */
  readonly nameSnapshot: string;
  /** Observação livre (idioma, detalhes); vazia quando não há. */
  readonly note: string;
}

export interface Binder {
  readonly schemaVersion: typeof BINDER_SCHEMA_VERSION;
  readonly id: BinderId;
  readonly name: string;
  readonly entries: readonly BinderEntry[];
  readonly notes: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Gravações bem-sucedidas (controle de concorrência, como nos decks). */
  readonly revision: number;
}

/** Identifica uma entrada. */
export interface BinderKey {
  readonly cardId: CardId;
  readonly editionId: EditionId;
  readonly finish: BinderFinish;
  readonly condition: BinderCondition;
}

export type BinderOperationErrorCode =
  'invalid-name' | 'invalid-quantity' | 'invalid-note' | 'binder-full';
export type BinderOperationErrorReason = 'empty' | 'too-long';

/** Erro de operação; a interface escolhe a mensagem traduzida por `code`/`reason`. */
export class BinderOperationError extends Error {
  override readonly name = 'BinderOperationError';
  constructor(
    readonly code: BinderOperationErrorCode,
    message: string,
    readonly reason: BinderOperationErrorReason | null = null,
  ) {
    super(message);
  }
}

export const sameBinderEntry = (a: BinderKey, b: BinderKey): boolean =>
  a.cardId === b.cardId &&
  a.editionId === b.editionId &&
  a.finish === b.finish &&
  a.condition === b.condition;

/** Chave textual estável de uma entrada (ex.: `key` de listas na interface). */
export const binderKeyString = (key: BinderKey): string =>
  `${key.cardId}:${key.editionId}:${key.finish}:${key.condition}`;

export const binderKeyOf = (entry: BinderEntry): BinderKey => ({
  cardId: entry.cardId,
  editionId: entry.editionId,
  finish: entry.finish,
  condition: entry.condition,
});

export interface NewBinderInput {
  readonly id: BinderId;
  readonly name: string;
  readonly now: string;
}

export function createBinder({ id, name, now }: NewBinderInput): Binder {
  return {
    schemaVersion: BINDER_SCHEMA_VERSION,
    id,
    name: normalizeBinderName(name),
    entries: [],
    notes: '',
    createdAt: now,
    updatedAt: now,
    revision: 0,
  };
}

/** Normaliza o nome. Lança `invalid-name` se vazio ou longo demais. */
export function normalizeBinderName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed === '') {
    throw new BinderOperationError('invalid-name', 'The binder name is required.', 'empty');
  }
  if (trimmed.length > BINDER_NAME_MAX_LENGTH) {
    throw new BinderOperationError(
      'invalid-name',
      `The binder name can have at most ${BINDER_NAME_MAX_LENGTH} characters.`,
      'too-long',
    );
  }
  return trimmed;
}

/** Normaliza a observação (espaços). Lança `invalid-note` se longa demais. */
export function normalizeBinderNote(note: string): string {
  const trimmed = note.trim().replace(/\s+/g, ' ');
  if (trimmed.length > BINDER_NOTE_MAX_LENGTH) {
    throw new BinderOperationError(
      'invalid-note',
      `The note can have at most ${BINDER_NOTE_MAX_LENGTH} characters.`,
      'too-long',
    );
  }
  return trimmed;
}

function assertQuantity(quantity: number, allowZero: boolean): void {
  const min = allowZero ? 0 : 1;
  if (!Number.isSafeInteger(quantity) || quantity < min || quantity > BINDER_QUANTITY_MAX) {
    throw new BinderOperationError(
      'invalid-quantity',
      `Invalid quantity: ${quantity} (expected an integer from ${min} to ${BINDER_QUANTITY_MAX}).`,
    );
  }
}

function binderFull(): BinderOperationError {
  return new BinderOperationError(
    'binder-full',
    `A binder can have at most ${BINDER_ENTRIES_MAX} different entries.`,
  );
}

const withEntries = (binder: Binder, entries: readonly BinderEntry[]): Binder => ({
  ...binder,
  entries,
});

/** Quantidade somada sem passar do limite técnico. */
const capped = (quantity: number) => Math.min(BINDER_QUANTITY_MAX, quantity);

/** Junta `source` em `target` (soma; fica a observação do destino, ou a da origem). */
const mergeInto = (target: BinderEntry, source: BinderEntry): BinderEntry => ({
  ...target,
  quantity: capped(target.quantity + source.quantity),
  note: target.note || source.note,
});

export interface BinderCardInput {
  readonly cardId: CardId;
  readonly editionId: EditionId;
  readonly name: string;
  readonly finish?: BinderFinish;
  readonly condition?: BinderCondition;
}

/**
 * Adiciona cópias. Se a mesma chave já existe, soma a quantidade; a observação
 * nova só é usada se a entrada ainda não tiver uma. Lança `binder-full` se a
 * entrada for nova e o binder já tiver `BINDER_ENTRIES_MAX` entradas.
 */
export function addToBinder(
  binder: Binder,
  card: BinderCardInput,
  quantity = 1,
  note = '',
): Binder {
  assertQuantity(quantity, false);
  const normalizedNote = normalizeBinderNote(note);
  const key: BinderKey = {
    cardId: card.cardId,
    editionId: card.editionId,
    finish: card.finish ?? DEFAULT_BINDER_FINISH,
    condition: card.condition ?? DEFAULT_BINDER_CONDITION,
  };
  const index = binder.entries.findIndex((e) => sameBinderEntry(e, key));
  if (index === -1) {
    if (binder.entries.length >= BINDER_ENTRIES_MAX) throw binderFull();
    const entry: BinderEntry = {
      ...key,
      quantity,
      nameSnapshot: card.name,
      note: normalizedNote,
    };
    return withEntries(binder, [...binder.entries, entry]);
  }
  return withEntries(
    binder,
    binder.entries.map((e, i) =>
      i === index
        ? { ...e, quantity: capped(e.quantity + quantity), note: e.note || normalizedNote }
        : e,
    ),
  );
}

/** Define a quantidade de uma entrada. `0` remove. */
export function setBinderQuantity(binder: Binder, key: BinderKey, quantity: number): Binder {
  assertQuantity(quantity, true);
  const index = binder.entries.findIndex((e) => sameBinderEntry(e, key));
  if (index === -1) return binder;
  if (quantity === 0)
    return withEntries(
      binder,
      binder.entries.filter((_, i) => i !== index),
    );
  if (binder.entries[index]?.quantity === quantity) return binder;
  return withEntries(
    binder,
    binder.entries.map((e, i) => (i === index ? { ...e, quantity } : e)),
  );
}

/** Soma `delta` (pode ser negativo); chegando a 0, remove. */
export function changeBinderQuantity(binder: Binder, key: BinderKey, delta: number): Binder {
  const entry = binder.entries.find((e) => sameBinderEntry(e, key));
  if (!entry) return binder;
  return setBinderQuantity(binder, key, capped(Math.max(0, entry.quantity + delta)));
}

export function removeFromBinder(binder: Binder, key: BinderKey): Binder {
  return setBinderQuantity(binder, key, 0);
}

/**
 * Troca parte da chave de uma entrada (edição, acabamento ou condição). Se já
 * houver uma entrada com a chave de destino, as duas viram uma só.
 */
function rekey(binder: Binder, key: BinderKey, change: Partial<BinderKey>): Binder {
  const targetKey: BinderKey = { ...key, ...change };
  if (sameBinderEntry(key, targetKey)) return binder;
  const source = binder.entries.find((e) => sameBinderEntry(e, key));
  if (!source) return binder;
  const target = binder.entries.find((e) => sameBinderEntry(e, targetKey));
  if (!target) {
    return withEntries(
      binder,
      binder.entries.map((e) => (e === source ? { ...e, ...targetKey } : e)),
    );
  }
  return withEntries(
    binder,
    binder.entries
      .filter((e) => e !== source)
      .map((e) => (e === target ? mergeInto(e, source) : e)),
  );
}

export const setBinderEdition = (binder: Binder, key: BinderKey, editionId: EditionId): Binder =>
  rekey(binder, key, { editionId });

export const setBinderFinish = (binder: Binder, key: BinderKey, finish: BinderFinish): Binder =>
  rekey(binder, key, { finish });

export const setBinderCondition = (
  binder: Binder,
  key: BinderKey,
  condition: BinderCondition,
): Binder => rekey(binder, key, { condition });

export function setBinderNote(binder: Binder, key: BinderKey, note: string): Binder {
  const normalized = normalizeBinderNote(note);
  const index = binder.entries.findIndex((e) => sameBinderEntry(e, key));
  if (index === -1 || binder.entries[index]?.note === normalized) return binder;
  return withEntries(
    binder,
    binder.entries.map((e, i) => (i === index ? { ...e, note: normalized } : e)),
  );
}

export function renameBinder(binder: Binder, name: string): Binder {
  const normalized = normalizeBinderName(name);
  return normalized === binder.name ? binder : { ...binder, name: normalized };
}

export function setBinderNotes(binder: Binder, notes: string): Binder {
  return notes === binder.notes ? binder : { ...binder, notes };
}

export function touchBinder(binder: Binder, now: string): Binder {
  return { ...binder, updatedAt: now };
}

export interface DuplicateBinderInput {
  readonly id: BinderId;
  readonly name: string;
  readonly now: string;
}

export function duplicateBinder(binder: Binder, { id, name, now }: DuplicateBinderInput): Binder {
  return {
    ...binder,
    id,
    name: normalizeBinderName(name),
    createdAt: now,
    updatedAt: now,
    revision: 0,
  };
}

/** Total de cópias. */
export function countBinderCards(binder: Binder): number {
  return binder.entries.reduce((sum, e) => sum + e.quantity, 0);
}

/** Cartas diferentes (por `cardId`, somando edições, acabamentos e condições). */
export function countBinderUnique(binder: Binder): number {
  return new Set(binder.entries.map((e) => e.cardId)).size;
}

/** Cópias de uma carta, somando edições, acabamentos e condições. */
export function countBinderOf(binder: Binder, cardId: CardId): number {
  return binder.entries.reduce((sum, e) => sum + (e.cardId === cardId ? e.quantity : 0), 0);
}

/** Atualiza nomes salvos de cartas renomeadas no catálogo. */
export function refreshBinderNameSnapshots(
  binder: Binder,
  nameOf: (cardId: CardId) => string | undefined,
): Binder {
  let changed = false;
  const entries = binder.entries.map((e) => {
    const name = nameOf(e.cardId);
    if (name === undefined || name === e.nameSnapshot) return e;
    changed = true;
    return { ...e, nameSnapshot: name };
  });
  return changed ? withEntries(binder, entries) : binder;
}

/**
 * Junta entradas numa lista (soma quantidades das chaves repetidas). Lança
 * `binder-full` se o resultado passar de `BINDER_ENTRIES_MAX`. Usado para mover
 * entre binders e na importação.
 */
export function mergeBinderEntries(binder: Binder, incoming: readonly BinderEntry[]): Binder {
  if (incoming.length === 0) return binder;
  const byKey = new Map(binder.entries.map((e) => [binderKeyString(e), e]));
  for (const entry of incoming) {
    const id = binderKeyString(entry);
    const existing = byKey.get(id);
    byKey.set(
      id,
      existing ? mergeInto(existing, entry) : { ...entry, quantity: capped(entry.quantity) },
    );
  }
  if (byKey.size > BINDER_ENTRIES_MAX) throw binderFull();
  return withEntries(binder, [...byKey.values()]);
}

export interface MoveBinderEntriesResult {
  readonly from: Binder;
  readonly to: Binder;
}

/**
 * Move entradas de um binder para outro (somando no destino). Tudo ou nada:
 * se o destino ficaria cheio, lança `binder-full` e nada muda.
 */
export function moveBinderEntries(
  from: Binder,
  to: Binder,
  keys: readonly BinderKey[],
): MoveBinderEntriesResult {
  if (from.id === to.id) return { from, to };
  const wanted = new Set(keys.map(binderKeyString));
  const moving = from.entries.filter((e) => wanted.has(binderKeyString(e)));
  if (moving.length === 0) return { from, to };
  const nextTo = mergeBinderEntries(to, moving);
  const nextFrom = withEntries(
    from,
    from.entries.filter((e) => !wanted.has(binderKeyString(e))),
  );
  return { from: nextFrom, to: nextTo };
}
