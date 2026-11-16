import { DeckRepositoryError, type Deck, type DeckRepository } from '@ga-deckbuilder/core';
import { describeDeckError } from '../i18n/deck-errors';

/**
 * Salvamento automático de um registro aberto num editor (deck ou wantlist).
 *
 * - Cada alteração agenda uma gravação após `delayMs` (agrupa edições rápidas).
 * - Gravações são serializadas: nunca há duas em andamento, e a mais recente
 *   sempre contém o estado completo do registro.
 * - Falhas de armazenamento são repetidas com espera crescente; as alterações
 *   ficam pendentes em memória (e a UI avisa antes de fechar a página).
 * - Conflito de revisão (alterado/excluído em outra aba) interrompe as
 *   gravações até o usuário decidir: recarregar ou sobrescrever.
 * - Registro de versão mais nova (`not-writable`) fica somente leitura.
 *
 * O saver é o dono da revisão gravada; o registro mantido pela UI não precisa
 * acompanhá-la. `DeckSaver` é o saver configurado para decks.
 */

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'conflict' | 'read-only';

export interface SaveStatus {
  readonly state: SaveState;
  /** Mensagem do último erro (estados `error`, `conflict`, `read-only`). */
  readonly message: string | null;
  /** Revisão gravada mais recente (`null` = ainda não gravado). */
  readonly revision: number | null;
}

type Cancel = () => void;
export type Scheduler = (callback: () => void, ms: number) => Cancel;

const defaultScheduler: Scheduler = (callback, ms) => {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
};

/** Registro com identificador e revisão controlada pelo repositório. */
export interface Revisioned {
  readonly id: string;
  readonly revision: number;
}

/** O que o saver precisa do repositório. */
export interface SaverRepository<T> {
  save(value: T, expectedRevision: number | null): Promise<T>;
  /** Revisão gravada atualmente (`null` = não existe ou ilegível). */
  currentRevision(id: string): Promise<number | null>;
}

export interface RecordSaverOptions<T> {
  readonly delayMs?: number;
  readonly retryDelaysMs?: readonly number[];
  readonly schedule?: Scheduler;
  /** Chamado após cada gravação bem-sucedida (ex.: avisar outras abas). */
  readonly onSaved?: (value: T) => void;
  /** Mensagem no idioma atual para um erro de gravação (padrão: a dos decks). */
  readonly describeError?: (error: unknown) => string;
}

export type DeckSaverOptions = RecordSaverOptions<Deck>;

export class RecordSaver<T extends Revisioned> {
  private status: SaveStatus;
  private pending: T | null = null;
  private inFlight: Promise<void> | null = null;
  private cancelTimer: Cancel | null = null;
  private failures = 0;
  private disposed = false;
  private readonly listeners = new Set<() => void>();
  private readonly delayMs: number;
  private readonly retryDelaysMs: readonly number[];
  private readonly schedule: Scheduler;
  private readonly describe: (error: unknown) => string;

  constructor(
    private readonly repository: SaverRepository<T>,
    savedRevision: number | null,
    private readonly options: RecordSaverOptions<T> = {},
  ) {
    this.delayMs = options.delayMs ?? 400;
    this.retryDelaysMs = options.retryDelaysMs ?? [1_000, 3_000, 10_000, 30_000];
    this.schedule = options.schedule ?? defaultScheduler;
    this.describe = options.describeError ?? describeDeckError;
    this.status = { state: 'saved', message: null, revision: savedRevision };
  }

  getStatus(): SaveStatus {
    return this.status;
  }

  /** `true` se há alterações ainda não confirmadas no armazenamento. */
  hasUnsavedChanges(): boolean {
    return this.pending !== null || this.inFlight !== null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Registra o novo estado e agenda a gravação. */
  update(value: T): void {
    if (this.disposed) return;
    this.pending = value;
    if (this.isBlocked()) return;
    this.failures = 0;
    this.setStatus({ state: 'pending', message: null });
    this.scheduleFlush(this.delayMs);
  }

  /** Grava imediatamente o que estiver pendente (ex.: ao ocultar a página). */
  async flush(): Promise<void> {
    this.cancelTimer?.();
    this.cancelTimer = null;
    while (this.inFlight) await this.inFlight;
    const value = this.pending;
    if (!value || this.isBlocked() || this.disposed) return;
    this.pending = null;
    this.setStatus({ state: 'saving', message: null });
    this.inFlight = this.write(value).finally(() => {
      this.inFlight = null;
    });
    await this.inFlight;
  }

  /**
   * Resolve um conflito mantendo a versão desta aba: adota a revisão atual do
   * armazenamento e grava o registro pendente por cima.
   */
  async overwrite(value: T): Promise<void> {
    if (this.status.state !== 'conflict') return;
    const revision = await this.repository.currentRevision(value.id).catch(() => null);
    this.pending = value;
    this.failures = 0;
    this.setStatus({ state: 'pending', message: null, revision });
    await this.flush();
  }

  /** Para timers e ignora novas alterações. Chame `flush()` antes, se preciso. */
  dispose(): void {
    this.disposed = true;
    this.cancelTimer?.();
    this.cancelTimer = null;
    this.listeners.clear();
  }

  private async write(value: T): Promise<void> {
    const expected = this.status.revision;
    try {
      const saved = await this.repository.save({ ...value, revision: expected ?? 0 }, expected);
      this.failures = 0;
      this.setStatus({
        state: this.pending ? 'pending' : 'saved',
        message: null,
        revision: saved.revision,
      });
      this.options.onSaved?.(saved);
    } catch (error) {
      // Mantém as alterações: se nada mais novo chegou, o registro volta a ficar pendente.
      this.pending ??= value;
      if (error instanceof DeckRepositoryError && error.kind === 'conflict') {
        this.setStatus({ state: 'conflict', message: this.describe(error) });
        return;
      }
      if (error instanceof DeckRepositoryError && error.kind === 'not-writable') {
        this.setStatus({ state: 'read-only', message: this.describe(error) });
        return;
      }
      const message = this.describe(error);
      const wait = this.retryDelaysMs[Math.min(this.failures, this.retryDelaysMs.length - 1)];
      this.failures += 1;
      this.setStatus({ state: 'error', message });
      if (wait !== undefined && !this.disposed) this.scheduleFlush(wait);
    }
  }

  private isBlocked(): boolean {
    return this.status.state === 'conflict' || this.status.state === 'read-only';
  }

  private scheduleFlush(ms: number): void {
    this.cancelTimer?.();
    this.cancelTimer = this.schedule(() => {
      this.cancelTimer = null;
      void this.flush();
    }, ms);
  }

  private setStatus(patch: Partial<SaveStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) listener();
  }
}

/** Saver de decks (mensagens de erro de deck). */
export class DeckSaver extends RecordSaver<Deck> {
  constructor(
    repository: DeckRepository,
    savedRevision: number | null,
    options: DeckSaverOptions = {},
  ) {
    super(
      {
        save: (deck, expected) => repository.save(deck, expected),
        currentRevision: async (id) => {
          const record = await repository.get(id);
          return record?.kind === 'deck' ? record.deck.revision : null;
        },
      },
      savedRevision,
      options,
    );
  }
}
