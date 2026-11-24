/**
 * Monta os preços do TCGplayer (via TCGCSV) e o câmbio e grava os arquivos
 * estáticos no build do frontend, depois do catálogo (Vercel):
 *
 *   bun apps/server/src/build-static-prices.ts apps/web/dist
 *
 * Nunca falha o build (sai sempre com código 0): preço é informação acessória.
 * Ver docs/PRICES.md e docs/DEPLOYMENT.md.
 */
import { FrankfurterClient, TcgcsvClient } from '@ga-deckbuilder/prices-api';
import { loadConfig } from './config';
import { buildStaticPrices, fallbackFetcher } from './prices/static-build';
import { PRICES_USER_AGENT } from './prices/sync';

const outDir = process.argv[2];
const log = {
  info: (message: string) => console.info(`[prices] ${message}`),
  warn: (message: string) => console.warn(`[prices] AVISO: ${message}`),
};

if (!outDir) {
  log.warn('uso: bun apps/server/src/build-static-prices.ts <pasta do build do frontend>');
} else {
  try {
    const config = loadConfig(Bun.env);
    if (!config.prices.enabled) {
      log.info('PRICES_ENABLED=false: preços não gerados.');
    } else {
      const started = Date.now();
      const outcome = await buildStaticPrices({
        outDir,
        tcgcsv: new TcgcsvClient({ userAgent: PRICES_USER_AGENT }),
        fx: new FrankfurterClient({ userAgent: PRICES_USER_AGENT }),
        fetchFallback: config.prices.fallbackUrl
          ? fallbackFetcher(config.prices.fallbackUrl)
          : null,
        now: () => new Date(),
        log,
      });
      log.info(`resultado: ${outcome} em ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    }
  } catch (error) {
    log.warn(`erro inesperado: ${error instanceof Error ? error.message : String(error)}`);
  }
}
process.exit(0);
