import {
  toPriceMeta,
  type CatalogSnapshot,
  type FxRates,
  type PriceMatchReport,
  type PriceMeta,
  type PriceSnapshot,
} from '@ga-deckbuilder/core';
import type { EncodedSnapshot, Logger } from '../catalog/service';
import type { SnapshotStore } from '../catalog/store';
import { buildPriceSnapshot, describe, summarizeReport, type PriceSource } from './sync';

export interface PriceServiceOptions {
  /** `false` (`PRICES_ENABLED=false`): nada é baixado e as rotas respondem 503. */
  readonly enabled: boolean;
  /** Catálogo atual; sem ele não há o que casar. */
  readonly getCatalog: () => CatalogSnapshot | null;
  readonly fetchSource: () => Promise<PriceSource>;
  /** `last-updated.txt` do TCGCSV: só baixa tudo de novo se ele mudou. */
  readonly fetchLastUpdated: () => Promise<string>;
  readonly fetchFx: () => Promise<FxRates | null>;
  readonly store: SnapshotStore<PriceSnapshot>;
  readonly saveReport?: (report: PriceMatchReport) => Promise<void>;
  /** Intervalo entre verificações e idade a partir da qual o snapshot é velho. */
  readonly refreshIntervalMs: number;
  readonly now: () => Date;
  readonly logger: Logger;
}

export interface PriceStatus {
  readonly enabled: boolean;
  readonly ready: boolean;
  readonly syncing: boolean;
  readonly version: string | null;
  readonly generatedAt: string | null;
  readonly tcgcsvUpdatedAt: string | null;
  readonly editionCount: number;
  readonly lastError: { readonly message: string; readonly at: string } | null;
}

/**
 * Mantém o snapshot de preços em memória, no molde do `CatalogService`
 * (docs/PRICES.md §6):
 *
 * - na inicialização carrega do disco; se não houver, sincroniza;
 * - velho (> `refreshIntervalMs`): consulta o `last-updated.txt` e só baixa
 *   tudo de novo se o TCGCSV mudou (evita ~100 requisições a cada `bun run dev`);
 * - catálogo com outra versão: refaz o casamento com os produtos já baixados
 *   (ou baixa, se o servidor acabou de iniciar);
 * - falha mantém o snapshot anterior. Verificações simultâneas viram uma só.
 */
export class PriceService {
  private current: { snapshot: PriceSnapshot; encoded: EncodedSnapshot } | null = null;
  private source: PriceSource | null = null;
  private fx: FxRates | null = null;
  private inFlight: Promise<void> | null = null;
  private lastError: PriceStatus['lastError'] = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly options: PriceServiceOptions) {}

  async init(): Promise<void> {
    if (!this.options.enabled) return;
    try {
      const stored = await this.options.store.load();
      if (stored) {
        this.setCurrent(stored);
        this.fx = stored.fx;
        this.options.logger.info(
          `Preços carregados: ${toPriceMeta(stored).editionCount} edições (versão ${stored.version}, ${stored.generatedAt}).`,
        );
      }
    } catch (error) {
      this.options.logger.warn(`Snapshot de preços ilegível, será refeito: ${describe(error)}`);
    }
    await this.check();
  }

  start(): void {
    this.stop();
    if (!this.options.enabled) return;
    this.timer = setInterval(() => void this.check(), this.options.refreshIntervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Avisado quando o catálogo muda (ou fica pronto). */
  catalogChanged(): Promise<void> {
    return this.check();
  }

  /** Decide o que fazer (nada, refazer o casamento ou baixar de novo). */
  check(): Promise<void> {
    if (!this.options.enabled) return Promise.resolve();
    this.inFlight ??= this.runCheck().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  getMeta(): PriceMeta | null {
    return this.current ? toPriceMeta(this.current.snapshot) : null;
  }

  getEncoded(): EncodedSnapshot | null {
    return this.current?.encoded ?? null;
  }

  status(): PriceStatus {
    const snapshot = this.current?.snapshot ?? null;
    return {
      enabled: this.options.enabled,
      ready: snapshot !== null,
      syncing: this.inFlight !== null,
      version: snapshot?.version ?? null,
      generatedAt: snapshot?.generatedAt ?? null,
      tcgcsvUpdatedAt: snapshot?.source.tcgcsvUpdatedAt ?? null,
      editionCount: snapshot ? Object.keys(snapshot.editions).length : 0,
      lastError: this.lastError,
    };
  }

  private async runCheck(): Promise<void> {
    const { logger, now } = this.options;
    const catalog = this.options.getCatalog();
    if (!catalog) return; // espera o catálogo (catalogChanged avisa)
    try {
      const snapshot = this.current?.snapshot ?? null;
      if (!snapshot) {
        await this.sync(catalog);
      } else if (this.isStale(snapshot)) {
        const updatedAt = await this.options.fetchLastUpdated();
        if (updatedAt !== snapshot.source.tcgcsvUpdatedAt) {
          await this.sync(catalog);
        } else {
          logger.info(`TCGCSV sem mudanças desde ${updatedAt}: preços mantidos.`);
          if (snapshot.source.catalogVersion !== catalog.version) await this.rematch(catalog);
        }
      } else if (snapshot.source.catalogVersion !== catalog.version) {
        await this.rematch(catalog);
      }
      this.lastError = null;
    } catch (error) {
      this.lastError = { message: describe(error), at: now().toISOString() };
      logger.error(`Falha ao atualizar os preços: ${describe(error)}`);
    }
  }

  private async sync(catalog: CatalogSnapshot): Promise<void> {
    const started = this.options.now().getTime();
    const source = await this.options.fetchSource();
    let fx: FxRates | null = null;
    try {
      fx = await this.options.fetchFx();
    } catch (error) {
      this.options.logger.warn(`Câmbio indisponível, preços só em USD: ${describe(error)}`);
    }
    this.source = source;
    this.fx = fx;
    const seconds = ((this.options.now().getTime() - started) / 1000).toFixed(1);
    this.options.logger.info(`Preços baixados do TCGCSV em ${seconds} s.`);
    await this.publish(catalog, source, fx);
  }

  /** Catálogo mudou: casa de novo com os produtos em memória; sem eles, baixa. */
  private async rematch(catalog: CatalogSnapshot): Promise<void> {
    if (!this.source) return this.sync(catalog);
    this.options.logger.info(`Catálogo mudou (${catalog.version}): refazendo o casamento.`);
    await this.publish(catalog, this.source, this.fx);
  }

  private async publish(
    catalog: CatalogSnapshot,
    source: PriceSource,
    fx: FxRates | null,
  ): Promise<void> {
    const { logger, now, store, saveReport } = this.options;
    const { snapshot, report } = buildPriceSnapshot({ catalog, source, fx, now });
    this.setCurrent(snapshot);
    for (const line of summarizeReport(report, source)) logger.info(line);
    try {
      await store.save(snapshot);
      await saveReport?.(report);
    } catch (error) {
      logger.error(`Falha ao persistir os preços: ${describe(error)}`);
    }
  }

  private setCurrent(snapshot: PriceSnapshot): void {
    const json = JSON.stringify(snapshot);
    const gzip = new Uint8Array(Bun.gzipSync(json));
    this.current = { snapshot, encoded: { etag: `"${snapshot.version}"`, json, gzip } };
  }

  private isStale(snapshot: PriceSnapshot): boolean {
    const age = this.options.now().getTime() - Date.parse(snapshot.generatedAt);
    return !(age >= 0 && age < this.options.refreshIntervalMs);
  }
}
