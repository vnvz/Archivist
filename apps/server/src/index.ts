import { GatcgApi } from '@ga-deckbuilder/gatcg-api';
import { createApp } from './app';
import { CatalogService } from './catalog/service';
import { FileSnapshotStore } from './catalog/store';
import { syncCatalog } from './catalog/sync';
import { loadConfig } from './config';
import { createRootHandler, createWebHandler } from './web';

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

const web = config.webDistPath ? createWebHandler({ distDir: config.webDistPath }) : null;
const server = Bun.serve({
  port: config.port,
  fetch: createRootHandler(createApp(catalog), web, config.corsOrigin),
});
console.info(`Servidor ouvindo em http://localhost:${server.port}`);
if (web) console.info(`Frontend servido de ${config.webDistPath}`);
if (config.corsOrigin) console.info(`CORS liberado para ${config.corsOrigin}`);

// Não bloqueia a inicialização: até o catálogo ficar pronto, as rotas respondem 503.
void catalog.init().then(() => catalog.start());
