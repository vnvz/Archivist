import { isPriceSnapshot, type PriceSnapshot } from '@ga-deckbuilder/core';
import { GatcgApi } from '@ga-deckbuilder/gatcg-api';
import { FrankfurterClient, TcgcsvClient } from '@ga-deckbuilder/prices-api';
import { createApp } from './app';
import { CatalogService } from './catalog/service';
import { FileSnapshotStore, JsonFileStore } from './catalog/store';
import { PriceService } from './prices/service';
import { fetchPriceSource, PRICES_USER_AGENT } from './prices/sync';
import { syncCatalog } from './catalog/sync';
import { loadConfig } from './config';
import { loadFeedbackDeps } from './feedback/config';
import { loadUsageDeps } from './usage/config';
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
  onSynced: () => void prices.catalogChanged(),
});

const tcgcsv = new TcgcsvClient({ userAgent: PRICES_USER_AGENT });
const frankfurter = new FrankfurterClient({ userAgent: PRICES_USER_AGENT });
const prices: PriceService = new PriceService({
  enabled: config.prices.enabled,
  getCatalog: () => catalog.getSnapshot(),
  fetchSource: () => fetchPriceSource(tcgcsv),
  fetchLastUpdated: () => tcgcsv.getLastUpdated(),
  fetchFx: () => frankfurter.getUsdRates(),
  store: new JsonFileStore<PriceSnapshot>(config.prices.snapshotPath, isPriceSnapshot),
  saveReport: (report) =>
    Bun.write(config.prices.reportPath, JSON.stringify(report, null, 2)).then(() => undefined),
  refreshIntervalMs: config.prices.refreshIntervalMs,
  now: () => new Date(),
  logger: {
    info: (message: string) => console.info(`[prices] ${message}`),
    warn: (message: string) => console.warn(`[prices] AVISO: ${message}`),
    error: (message: string) => console.error(`[prices] ERRO: ${message}`),
  },
});

const feedback = loadFeedbackDeps(Bun.env, console);
const usage = loadUsageDeps(Bun.env, console);
// IP de cada conexão, para o limite de envios do formulário de contato.
const ips = new WeakMap<Request, string>();

const web = config.webDistPath ? createWebHandler({ distDir: config.webDistPath }) : null;
const root = createRootHandler(
  createApp(catalog, { feedback, usage, prices, ipOf: (request) => ips.get(request) ?? null }),
  web,
  config.corsOrigin,
);
const server = Bun.serve({
  port: config.port,
  fetch: (request, srv) => {
    const address = srv.requestIP(request)?.address;
    if (address) ips.set(request, address);
    return root(request);
  },
});
console.info(`Servidor ouvindo em http://localhost:${server.port}`);
if (web) console.info(`Frontend servido de ${config.webDistPath}`);
if (!feedback.store)
  console.info('Formulário de contato desativado (veja apps/server/.env.example)');
if (!usage.store) console.info('Contagem de uso desativada (veja apps/server/.env.example)');
if (config.corsOrigin) console.info(`CORS liberado para ${config.corsOrigin}`);

// Não bloqueia a inicialização: até o catálogo ficar pronto, as rotas respondem 503.
// Preços dependem do catálogo e nunca bloqueiam nada: até ficarem prontos, /api/prices dá 503.
void catalog
  .init()
  .then(() => catalog.start())
  .then(() => prices.init())
  .then(() => prices.start());
if (!config.prices.enabled) console.info('Preços desativados (PRICES_ENABLED=false)');
