import type { CardId, CatalogCard, EditionId } from './card';
import type { Deck } from './deck';
import type { CardRef } from './deck-ops';
import type { ZoneId } from './zones';

/**
 * Wantlists: listas pessoais de cartas que o jogador procura (para trocas e
 * compras). Organização pessoal, sem regras de jogo: não há validação. O preço
 * de referência (`prices/want-price.ts`) é calculado na exibição e não entra
 * na exportação. Ficam no mesmo armazenamento local dos decks, em registros
 * próprios.
 *
 * Uma entrada referencia a carta pelo identificador oficial e, opcionalmente,
 * uma edição oficial (versão impressa). `editionId: null` = qualquer versão.
 * A observação livre (`note`) cobre o que a API não informa (ex.: foil,
 * idioma, estado).
 */

/**
 * Versão do esquema persistido de wantlists. Incrementar ao mudar a forma e
 * adicionar uma migração em `parseStoredWantlist`.
 *
 * Histórico:
 * - 1: modelo inicial (2026-11-16). As seções Material/Main (F04, 2026-11-19)
 *   são calculadas na exibição (`rules/want-sections.ts`) e não mudaram o
 *   esquema: nada a migrar.
 */
export const WANTLIST_SCHEMA_VERSION = 1;

export type WantlistId = string;

/** Tamanho máximo do nome (limite técnico de interface). */
export const WANTLIST_NAME_MAX_LENGTH = 100;
/** Tamanho máximo da observação de uma carta. */
export const WANT_NOTE_MAX_LENGTH = 60;
/** Tamanho máximo das notas da wantlist. */
export const WANTLIST_NOTES_MAX_LENGTH = 10_000;
/** Quantidade máxima por entrada (limite técnico; evita valores absurdos). */
export const WANT_QUANTITY_MAX = 999;

/**
 * Carta procurada. Invariantes: no máximo uma entrada por par
 * (`cardId`, `editionId`); `quantity` inteiro entre 1 e `WANT_QUANTITY_MAX`.
 */
export interface WantEntry {
  readonly cardId: CardId;
  /** Edição oficial específica; `null` = qualquer versão. */
  readonly editionId: EditionId | null;
  readonly quantity: number;
  /** Nome da carta ao ser adicionada (exibição sem o catálogo carregado). */
  readonly nameSnapshot: string;
  /** Observação livre (ex.: "Foil"); vazia quando não há. */
  readonly note: string;
}

export interface Wantlist {
  readonly schemaVersion: typeof WANTLIST_SCHEMA_VERSION;
  readonly id: WantlistId;
  readonly name: string;
  readonly entries: readonly WantEntry[];
  readonly notes: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Gravações bem-sucedidas (controle de concorrência, como nos decks). */
  readonly revision: number;
}

/** Identifica uma entrada: a carta e a versão pedida. */
export interface WantKey {
  readonly cardId: CardId;
  readonly editionId: EditionId | null;
}

export type WantlistOperationErrorCode = 'invalid-name' | 'invalid-quantity' | 'invalid-note';
export type WantlistOperationErrorReason = 'empty' | 'too-long';

/** Erro de operação; a interface escolhe a mensagem traduzida por `code`/`reason`. */
export class WantlistOperationError extends Error {
  override readonly name = 'WantlistOperationError';
  constructor(
    readonly code: WantlistOperationErrorCode,
    message: string,
    readonly reason: WantlistOperationErrorReason | null = null,
  ) {
    super(message);
  }
}

export const sameWant = (a: WantKey, b: WantKey): boolean =>
  a.cardId === b.cardId && a.editionId === b.editionId;

/** Chave textual estável de uma entrada (ex.: `key` de listas na interface). */
export const wantKeyString = (key: WantKey): string => `${key.cardId}:${key.editionId ?? '*'}`;

export interface NewWantlistInput {
  readonly id: WantlistId;
  readonly name: string;
  readonly now: string;
}

export function createWantlist({ id, name, now }: NewWantlistInput): Wantlist {
  return {
    schemaVersion: WANTLIST_SCHEMA_VERSION,
    id,
    name: normalizeWantlistName(name),
    entries: [],
    notes: '',
    createdAt: now,
    updatedAt: now,
    revision: 0,
  };
}

/** Normaliza o nome. Lança `invalid-name` se vazio ou longo demais. */
export function normalizeWantlistName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed === '') {
    throw new WantlistOperationError('invalid-name', 'The wantlist name is required.', 'empty');
  }
  if (trimmed.length > WANTLIST_NAME_MAX_LENGTH) {
    throw new WantlistOperationError(
      'invalid-name',
      `The wantlist name can have at most ${WANTLIST_NAME_MAX_LENGTH} characters.`,
      'too-long',
    );
  }
  return trimmed;
}

/** Normaliza a observação (espaços). Lança `invalid-note` se longa demais. */
export function normalizeWantNote(note: string): string {
  const trimmed = note.trim().replace(/\s+/g, ' ');
  if (trimmed.length > WANT_NOTE_MAX_LENGTH) {
    throw new WantlistOperationError(
      'invalid-note',
      `The note can have at most ${WANT_NOTE_MAX_LENGTH} characters.`,
      'too-long',
    );
  }
  return trimmed;
}

function assertQuantity(quantity: number, allowZero: boolean): void {
  const min = allowZero ? 0 : 1;
  if (!Number.isSafeInteger(quantity) || quantity < min || quantity > WANT_QUANTITY_MAX) {
    throw new WantlistOperationError(
      'invalid-quantity',
      `Invalid quantity: ${quantity} (expected an integer from ${min} to ${WANT_QUANTITY_MAX}).`,
    );
  }
}

const withEntries = (wantlist: Wantlist, entries: readonly WantEntry[]): Wantlist => ({
  ...wantlist,
  entries,
});

/** Quantidade somada sem passar do limite técnico. */
const capped = (quantity: number) => Math.min(WANT_QUANTITY_MAX, quantity);

/**
 * Adiciona cópias de uma carta (na versão dada; padrão: qualquer versão).
 * Se a mesma carta e versão já estiverem na lista, soma a quantidade; a
 * observação nova só é usada se a entrada ainda não tiver uma.
 */
export function addWant(wantlist: Wantlist, card: CardRef, quantity = 1, note = ''): Wantlist {
  assertQuantity(quantity, false);
  const normalizedNote = normalizeWantNote(note);
  const key: WantKey = { cardId: card.cardId, editionId: card.editionId ?? null };
  const index = wantlist.entries.findIndex((e) => sameWant(e, key));
  if (index === -1) {
    const entry: WantEntry = {
      ...key,
      quantity,
      nameSnapshot: card.name,
      note: normalizedNote,
    };
    return withEntries(wantlist, [...wantlist.entries, entry]);
  }
  return withEntries(
    wantlist,
    wantlist.entries.map((e, i) =>
      i === index
        ? { ...e, quantity: capped(e.quantity + quantity), note: e.note || normalizedNote }
        : e,
    ),
  );
}

/** Define a quantidade de uma entrada. `0` remove. */
export function setWantQuantity(wantlist: Wantlist, key: WantKey, quantity: number): Wantlist {
  assertQuantity(quantity, true);
  const index = wantlist.entries.findIndex((e) => sameWant(e, key));
  if (index === -1) return wantlist;
  if (quantity === 0)
    return withEntries(
      wantlist,
      wantlist.entries.filter((_, i) => i !== index),
    );
  if (wantlist.entries[index]?.quantity === quantity) return wantlist;
  return withEntries(
    wantlist,
    wantlist.entries.map((e, i) => (i === index ? { ...e, quantity } : e)),
  );
}

/** Soma `delta` (pode ser negativo); chegando a 0, remove. */
export function changeWantQuantity(wantlist: Wantlist, key: WantKey, delta: number): Wantlist {
  const entry = wantlist.entries.find((e) => sameWant(e, key));
  if (!entry) return wantlist;
  return setWantQuantity(wantlist, key, capped(Math.max(0, entry.quantity + delta)));
}

export function removeWant(wantlist: Wantlist, key: WantKey): Wantlist {
  return setWantQuantity(wantlist, key, 0);
}

/**
 * Troca a versão pedida de uma entrada. Se já houver uma entrada da mesma
 * carta na versão de destino, as duas viram uma só (quantidades somadas;
 * fica a observação do destino, ou a da origem se o destino não tiver).
 */
export function setWantEdition(
  wantlist: Wantlist,
  key: WantKey,
  editionId: EditionId | null,
): Wantlist {
  if (key.editionId === editionId) return wantlist;
  const source = wantlist.entries.find((e) => sameWant(e, key));
  if (!source) return wantlist;
  const targetKey: WantKey = { cardId: key.cardId, editionId };
  const target = wantlist.entries.find((e) => sameWant(e, targetKey));
  if (!target) {
    return withEntries(
      wantlist,
      wantlist.entries.map((e) => (e === source ? { ...e, editionId } : e)),
    );
  }
  return withEntries(
    wantlist,
    wantlist.entries
      .filter((e) => e !== source)
      .map((e) =>
        e === target
          ? { ...e, quantity: capped(e.quantity + source.quantity), note: e.note || source.note }
          : e,
      ),
  );
}

export function setWantNote(wantlist: Wantlist, key: WantKey, note: string): Wantlist {
  const normalized = normalizeWantNote(note);
  const index = wantlist.entries.findIndex((e) => sameWant(e, key));
  if (index === -1 || wantlist.entries[index]?.note === normalized) return wantlist;
  return withEntries(
    wantlist,
    wantlist.entries.map((e, i) => (i === index ? { ...e, note: normalized } : e)),
  );
}

export function renameWantlist(wantlist: Wantlist, name: string): Wantlist {
  const normalized = normalizeWantlistName(name);
  return normalized === wantlist.name ? wantlist : { ...wantlist, name: normalized };
}

export function setWantlistNotes(wantlist: Wantlist, notes: string): Wantlist {
  return notes === wantlist.notes ? wantlist : { ...wantlist, notes };
}

export function touchWantlist(wantlist: Wantlist, now: string): Wantlist {
  return { ...wantlist, updatedAt: now };
}

export interface DuplicateWantlistInput {
  readonly id: WantlistId;
  readonly name: string;
  readonly now: string;
}

export function duplicateWantlist(
  wantlist: Wantlist,
  { id, name, now }: DuplicateWantlistInput,
): Wantlist {
  return {
    ...wantlist,
    id,
    name: normalizeWantlistName(name),
    createdAt: now,
    updatedAt: now,
    revision: 0,
  };
}

/** Total de cópias procuradas. */
export function countWants(wantlist: Wantlist): number {
  return wantlist.entries.reduce((sum, e) => sum + e.quantity, 0);
}

/** Cópias procuradas de uma carta, somando todas as versões. */
export function countWantsOf(wantlist: Wantlist, cardId: CardId): number {
  return wantlist.entries.reduce((sum, e) => sum + (e.cardId === cardId ? e.quantity : 0), 0);
}

/** Atualiza nomes salvos de cartas renomeadas no catálogo. */
export function refreshWantNameSnapshots(
  wantlist: Wantlist,
  nameOf: (cardId: CardId) => string | undefined,
): Wantlist {
  let changed = false;
  const entries = wantlist.entries.map((e) => {
    const name = nameOf(e.cardId);
    if (name === undefined || name === e.nameSnapshot) return e;
    changed = true;
    return { ...e, nameSnapshot: name };
  });
  return changed ? withEntries(wantlist, entries) : wantlist;
}

export interface AddDeckToWantlistOptions {
  readonly zones: readonly ZoneId[];
  /**
   * `true`: pede a versão escolhida no deck para as cartas que têm uma; as
   * demais entram como "qualquer versão". `false`: tudo como qualquer versão.
   */
  readonly keepEditions: boolean;
}

export interface AddDeckToWantlistResult {
  readonly wantlist: Wantlist;
  /** Entradas novas ou com quantidade aumentada. */
  readonly changed: number;
}

/**
 * Leva as cartas de um deck para a wantlist. As quantidades das zonas
 * escolhidas são somadas por carta (e versão); a entrada fica com o maior
 * valor entre o que já estava na wantlist e o que o deck usa — enviar o mesmo
 * deck duas vezes não dobra os pedidos.
 */
export function addDeckToWantlist(
  wantlist: Wantlist,
  deck: Deck,
  { zones, keepEditions }: AddDeckToWantlistOptions,
): AddDeckToWantlistResult {
  const needed = new Map<string, { key: WantKey; quantity: number; name: string }>();
  for (const zone of zones) {
    for (const entry of deck.zones[zone]) {
      const key: WantKey = {
        cardId: entry.cardId,
        editionId: keepEditions ? entry.editionId : null,
      };
      const id = wantKeyString(key);
      const current = needed.get(id);
      needed.set(id, {
        key,
        quantity: (current?.quantity ?? 0) + entry.quantity,
        name: entry.nameSnapshot,
      });
    }
  }
  let entries = [...wantlist.entries];
  let changed = 0;
  for (const { key, quantity, name } of needed.values()) {
    const wanted = capped(quantity);
    const index = entries.findIndex((e) => sameWant(e, key));
    if (index === -1) {
      entries.push({ ...key, quantity: wanted, nameSnapshot: name, note: '' });
      changed += 1;
    } else if ((entries[index]?.quantity ?? 0) < wanted) {
      entries = entries.map((e, i) => (i === index ? { ...e, quantity: wanted } : e));
      changed += 1;
    }
  }
  return { wantlist: changed > 0 ? withEntries(wantlist, entries) : wantlist, changed };
}

/** Rótulo curto de uma edição oficial (ex.: `DOA Alter #198`). */
export function editionShortLabel(card: CatalogCard, editionId: EditionId): string | null {
  const edition = card.editions.find((e) => e.id === editionId);
  return edition ? `${edition.set.prefix} #${edition.collectorNumber}` : null;
}

/**
 * Ordem de exibição: nome da carta; na mesma carta, "qualquer versão"
 * primeiro e depois as versões pelo rótulo.
 */
export function compareWants(
  a: { readonly name: string; readonly entry: WantEntry; readonly versionLabel: string | null },
  b: { readonly name: string; readonly entry: WantEntry; readonly versionLabel: string | null },
): number {
  return (
    a.name.localeCompare(b.name, 'en') ||
    Number(a.entry.editionId !== null) - Number(b.entry.editionId !== null) ||
    (a.versionLabel ?? '').localeCompare(b.versionLabel ?? '', 'en', { numeric: true })
  );
}
