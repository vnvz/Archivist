import { GatcgApi } from '@ga-deckbuilder/gatcg-api';
import { createApp } from './app';
import { CatalogService } from './catalog/service';
import { FileSnapshotStore } from './catalog/store';
import { syncCatalog } from './catalog/sync';
import { loadConfig } from './config';
import { loadFeedbackDeps } from './feedback/config';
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

const feedback = loadFeedbackDeps(Bun.env, console);
// IP de cada conexão, para o limite de envios do formulário de contato.
const ips = new WeakMap<Request, string>();

const web = config.webDistPath ? createWebHandler({ distDir: config.webDistPath }) : null;
const root = createRootHandler(
  createApp(catalog, { feedback, ipOf: (request) => ips.get(request) ?? null }),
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
if (config.corsOrigin) console.info(`CORS liberado para ${config.corsOrigin}`);

// Não bloqueia a inicialização: até o catálogo ficar pronto, as rotas respondem 503.
void catalog.init().then(() => catalog.start());
