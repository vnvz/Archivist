import { DeckRepositoryError, type Deck, type DeckRepository } from '@ga-deckbuilder/core';
import { describeDeckError } from '../i18n/deck-errors';

/**
 * Salvamento automático de um deck aberto no editor.
 *
 * - Cada alteração agenda uma gravação após `delayMs` (agrupa edições rápidas).
 * - Gravações são serializadas: nunca há duas em andamento, e a mais recente
 *   sempre contém o estado completo do deck.
 * - Falhas de armazenamento são repetidas com espera crescente; as alterações
 *   ficam pendentes em memória (e a UI avisa antes de fechar a página).
 * - Conflito de revisão (deck alterado/excluído em outra aba) interrompe as
 *   gravações até o usuário decidir: recarregar ou sobrescrever.
 * - Registro de versão mais nova (`not-writable`) deixa o deck somente leitura.
 *
 * O saver é o dono da revisão gravada; o `Deck` mantido pela UI não precisa
 * acompanhá-la.
 */

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'conflict' | 'read-only';

export interface SaveStatus {
  readonly state: SaveState;
  /** Mensagem do último erro (estados `error`, `conflict`, `read-only`). */
  readonly message: string | null;
  /** Revisão gravada mais recente (`null` = deck ainda não gravado). */
  readonly revision: number | null;
}

type Cancel = () => void;
export type Scheduler = (callback: () => void, ms: number) => Cancel;

const defaultScheduler: Scheduler = (callback, ms) => {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
};

export interface DeckSaverOptions {
  readonly delayMs?: number;
  readonly retryDelaysMs?: readonly number[];
  readonly schedule?: Scheduler;
  /** Chamado após cada gravação bem-sucedida (ex.: avisar outras abas). */
  readonly onSaved?: (deck: Deck) => void;
}

export class DeckSaver {
  private status: SaveStatus;
  private pending: Deck | null = null;
  private inFlight: Promise<void> | null = null;
  private cancelTimer: Cancel | null = null;
  private failures = 0;
  private disposed = false;
  private readonly listeners = new Set<() => void>();
  private readonly delayMs: number;
  private readonly retryDelaysMs: readonly number[];
  private readonly schedule: Scheduler;

  constructor(
    private readonly repository: DeckRepository,
    savedRevision: number | null,
    private readonly options: DeckSaverOptions = {},
  ) {
    this.delayMs = options.delayMs ?? 400;
    this.retryDelaysMs = options.retryDelaysMs ?? [1_000, 3_000, 10_000, 30_000];
    this.schedule = options.schedule ?? defaultScheduler;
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

  /** Registra o novo estado do deck e agenda a gravação. */
  update(deck: Deck): void {
    if (this.disposed) return;
    this.pending = deck;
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
    const deck = this.pending;
    if (!deck || this.isBlocked() || this.disposed) return;
    this.pending = null;
    this.setStatus({ state: 'saving', message: null });
    this.inFlight = this.write(deck).finally(() => {
      this.inFlight = null;
    });
    await this.inFlight;
  }

  /**
   * Resolve um conflito mantendo a versão desta aba: adota a revisão atual do
   * armazenamento e grava o deck pendente por cima.
   */
  async overwrite(deck: Deck): Promise<void> {
    if (this.status.state !== 'conflict') return;
    const record = await this.repository.get(deck.id).catch(() => null);
    const revision = record?.kind === 'deck' ? record.deck.revision : null;
    this.pending = deck;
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

  private async write(deck: Deck): Promise<void> {
    const expected = this.status.revision;
    try {
      const saved = await this.repository.save({ ...deck, revision: expected ?? 0 }, expected);
      this.failures = 0;
      this.setStatus({
        state: this.pending ? 'pending' : 'saved',
        message: null,
        revision: saved.revision,
      });
      this.options.onSaved?.(saved);
    } catch (error) {
      // Mantém as alterações: se nada mais novo chegou, o deck volta a ficar pendente.
      this.pending ??= deck;
      if (error instanceof DeckRepositoryError && error.kind === 'conflict') {
        this.setStatus({ state: 'conflict', message: describeDeckError(error) });
        return;
      }
      if (error instanceof DeckRepositoryError && error.kind === 'not-writable') {
        this.setStatus({ state: 'read-only', message: describeDeckError(error) });
        return;
      }
      const message = describeDeckError(error);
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
