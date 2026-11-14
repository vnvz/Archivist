import type { Deck, DeckId } from './deck';
import { parseStoredDeck, type StoredDeckProblem } from './deck-schema';

/**
 * Contrato de persistência de decks. A implementação concreta (IndexedDB no
 * navegador) fica fora do núcleo; uma sincronização remota futura implementaria
 * a mesma interface.
 */

/** Registro lido do armazenamento: deck válido ou dado ilegível preservado. */
export type StoredDeckRecord =
  | { readonly kind: 'deck'; readonly deck: Deck }
  | {
      readonly kind: 'unreadable';
      readonly id: DeckId;
      readonly problem: StoredDeckProblem;
      readonly message: string;
    };

export type DeckRepositoryErrorKind =
  | 'conflict' // a revisão gravada difere da esperada (deck alterado em outra aba)
  | 'not-writable' // registro ilegível ou de versão mais nova: não sobrescrever
  | 'not-found'
  | 'storage'; // falha do armazenamento (cota, IndexedDB indisponível…)

/** Detalhe para a interface: conflito por exclusão ou por alteração em outra aba. */
export type DeckRepositoryErrorReason = 'deleted' | 'changed' | 'quota';

/** Erro de persistência. `message` é técnico (inglês); a interface traduz por `kind`/`reason`. */
export class DeckRepositoryError extends Error {
  override readonly name = 'DeckRepositoryError';
  readonly reason: DeckRepositoryErrorReason | null;
  constructor(
    readonly kind: DeckRepositoryErrorKind,
    message: string,
    options?: { cause?: unknown; reason?: DeckRepositoryErrorReason },
  ) {
    super(message, options);
    this.reason = options?.reason ?? null;
  }
}

export interface DeckRepository {
  /** Todos os registros, decks válidos e ilegíveis. */
  list(): Promise<readonly StoredDeckRecord[]>;
  get(id: DeckId): Promise<StoredDeckRecord | null>;
  /**
   * Grava o deck se a revisão armazenada for `expectedRevision` (`null` = o deck
   * ainda não existe). Devolve o deck gravado, com `revision` incrementada.
   * Lança `DeckRepositoryError` (`conflict`, `not-writable` ou `storage`).
   */
  save(deck: Deck, expectedRevision: number | null): Promise<Deck>;
  delete(id: DeckId): Promise<void>;
}

/** Converte um valor bruto armazenado em registro (usado pelas implementações). */
export function toStoredDeckRecord(id: DeckId, value: unknown): StoredDeckRecord {
  const result = parseStoredDeck(value);
  if (result.ok) return { kind: 'deck', deck: result.deck };
  return { kind: 'unreadable', id, problem: result.problem, message: result.message };
}

/**
 * Regra de gravação comum às implementações: verifica a revisão e devolve o
 * deck a gravar, ou lança o erro apropriado.
 */
export function prepareSave(current: unknown, deck: Deck, expectedRevision: number | null): Deck {
  if (current === undefined) {
    if (expectedRevision !== null) {
      throw new DeckRepositoryError('conflict', 'The deck was deleted in another tab or window.', {
        reason: 'deleted',
      });
    }
    return { ...deck, revision: 1 };
  }
  const record = toStoredDeckRecord(deck.id, current);
  if (record.kind === 'unreadable') {
    throw new DeckRepositoryError('not-writable', record.message);
  }
  if (record.deck.revision !== expectedRevision) {
    throw new DeckRepositoryError(
      'conflict',
      'The deck was changed in another tab or window after it was opened here.',
      { reason: 'changed' },
    );
  }
  return { ...deck, revision: record.deck.revision + 1 };
}

/** Implementação em memória (testes e ambientes sem armazenamento). */
export class MemoryDeckRepository implements DeckRepository {
  private readonly records = new Map<DeckId, unknown>();

  constructor(initial: Iterable<readonly [DeckId, unknown]> = []) {
    for (const [id, value] of initial) this.records.set(id, structuredClone(value));
  }

  async list(): Promise<readonly StoredDeckRecord[]> {
    return [...this.records].map(([id, value]) => toStoredDeckRecord(id, value));
  }

  async get(id: DeckId): Promise<StoredDeckRecord | null> {
    return this.records.has(id) ? toStoredDeckRecord(id, this.records.get(id)) : null;
  }

  async save(deck: Deck, expectedRevision: number | null): Promise<Deck> {
    const saved = prepareSave(this.records.get(deck.id), deck, expectedRevision);
    this.records.set(deck.id, structuredClone(saved));
    return saved;
  }

  async delete(id: DeckId): Promise<void> {
    this.records.delete(id);
  }
}
