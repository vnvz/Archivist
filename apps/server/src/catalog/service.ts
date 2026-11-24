import { toCatalogMeta, type CatalogMeta, type CatalogSnapshot } from '@ga-deckbuilder/core';
import type { SnapshotStore } from './store';

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface CatalogServiceOptions {
  /** Executa uma sincronização completa com a API oficial. */
  readonly sync: () => Promise<CatalogSnapshot>;
  readonly store: SnapshotStore;
  /** Intervalo entre sincronizações e idade a partir da qual o snapshot é considerado velho. */
  readonly refreshIntervalMs: number;
  readonly now: () => Date;
  readonly logger: Logger;
  /** Chamado após cada sincronização bem-sucedida (ex.: refazer o casamento de preços). */
  readonly onSynced?: (snapshot: CatalogSnapshot) => void;
}

/** Corpo pré-serializado do snapshot, servido sem retrabalho a cada requisição. */
export interface EncodedSnapshot {
  readonly etag: string;
  readonly json: string;
  readonly gzip: Uint8Array<ArrayBuffer>;
}

export interface CatalogStatus {
  readonly ready: boolean;
  readonly syncing: boolean;
  readonly version: string | null;
  readonly generatedAt: string | null;
  readonly cardCount: number;
  readonly lastError: { readonly message: string; readonly at: string } | null;
}

/**
 * Mantém o snapshot atual do catálogo em memória.
 *
 * - Na inicialização, carrega o snapshot persistido; se não existir ou estiver
 *   velho, sincroniza com a API oficial.
 * - Em caso de falha na sincronização, mantém o snapshot anterior (os clientes
 *   continuam atendidos) e registra o erro em `status().lastError`.
 * - Sincronizações simultâneas são unificadas em uma só.
 */
export class CatalogService {
  private current: { snapshot: CatalogSnapshot; encoded: EncodedSnapshot } | null = null;
  private inFlight: Promise<void> | null = null;
  private lastError: CatalogStatus['lastError'] = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly options: CatalogServiceOptions) {}

  /** Carrega do armazenamento e dispara sincronização se necessário. */
  async init(): Promise<void> {
    const { store, logger } = this.options;
    try {
      const stored = await store.load();
      if (stored) {
        this.setCurrent(stored);
        logger.info(
          `Snapshot carregado: ${stored.cards.length} cartas (versão ${stored.version}, ${stored.generatedAt}).`,
        );
      }
    } catch (error) {
      logger.warn(`Snapshot persistido ilegível, será refeito: ${describe(error)}`);
    }

    if (!this.current) {
      await this.refresh();
    } else if (this.isStale(this.current.snapshot)) {
      void this.refresh(); // segue atendendo com o snapshot antigo enquanto sincroniza
    }
  }

  /** Agenda sincronizações periódicas. */
  start(): void {
    this.stop();
    this.timer = setInterval(() => void this.refresh(), this.options.refreshIntervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  refresh(): Promise<void> {
    this.inFlight ??= this.runRefresh().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  getSnapshot(): CatalogSnapshot | null {
    return this.current?.snapshot ?? null;
  }

  getMeta(): CatalogMeta | null {
    return this.current ? toCatalogMeta(this.current.snapshot) : null;
  }

  getEncoded(): EncodedSnapshot | null {
    return this.current?.encoded ?? null;
  }

  status(): CatalogStatus {
    const snapshot = this.current?.snapshot ?? null;
    return {
      ready: snapshot !== null,
      syncing: this.inFlight !== null,
      version: snapshot?.version ?? null,
      generatedAt: snapshot?.generatedAt ?? null,
      cardCount: snapshot?.cards.length ?? 0,
      lastError: this.lastError,
    };
  }

  private async runRefresh(): Promise<void> {
    const { sync, store, logger, now } = this.options;
    const started = now().getTime();
    try {
      const snapshot = await sync();
      const previous = this.current?.snapshot.version;
      this.setCurrent(snapshot);
      this.lastError = null;
      const seconds = ((now().getTime() - started) / 1000).toFixed(1);
      logger.info(
        `Sincronização concluída em ${seconds} s: ${snapshot.cards.length} cartas, versão ` +
          `${snapshot.version}${previous === snapshot.version ? ' (sem mudanças)' : ''}.`,
      );
      if (snapshot.rejectedCards.length > 0) {
        logger.warn(`${snapshot.rejectedCards.length} cartas não puderam ser interpretadas.`);
      }
      this.options.onSynced?.(snapshot);
      try {
        await store.save(snapshot);
      } catch (error) {
        logger.error(`Falha ao persistir o snapshot: ${describe(error)}`);
      }
    } catch (error) {
      this.lastError = { message: describe(error), at: now().toISOString() };
      logger.error(`Falha na sincronização do catálogo: ${describe(error)}`);
    }
  }

  private setCurrent(snapshot: CatalogSnapshot): void {
    const json = JSON.stringify(snapshot);
    const gzip = new Uint8Array(Bun.gzipSync(json));
    this.current = { snapshot, encoded: { etag: `"${snapshot.version}"`, json, gzip } };
  }

  private isStale(snapshot: CatalogSnapshot): boolean {
    const age = this.options.now().getTime() - Date.parse(snapshot.generatedAt);
    return !(age >= 0 && age < this.options.refreshIntervalMs);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
