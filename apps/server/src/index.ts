import { GatcgApi } from '@ga-deckbuilder/gatcg-api';
import { createApp } from './app';
import { CatalogService } from './catalog/service';
import { FileSnapshotStore } from './catalog/store';
import { syncCatalog } from './catalog/sync';
import { loadConfig } from './config';

const config = loadConfig(Bun.env);
const api = new GatcgApi();
const logger = {
  info: (message: string) => console.info(`[catalog] ${message}`),
  warn: (message: string) => console.warn(`[catalog] AVISO: ${message}`),
  error: (message: string) => console.error(`[catalog] ERRO: ${message}`),
};

const catalog = new CatalogService({
  sync: () => syncCatalog({ api, concurrency: config.syncConcurrency, now: () => new Date() }),
  store: new FileSnapshotStore(config.snapshotPath),
  refreshIntervalMs: config.refreshIntervalMs,
  now: () => new Date(),
  logger,
});

const app = createApp(catalog).listen(config.port);
console.info(`Servidor ouvindo em http://localhost:${app.server?.port ?? config.port}`);

// Não bloqueia a inicialização: até o catálogo ficar pronto, as rotas respondem 503.
void catalog.init().then(() => catalog.start());
