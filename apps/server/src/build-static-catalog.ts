/**
 * Sincroniza o catálogo com a API oficial e grava os arquivos estáticos no
 * build do frontend. Usado na publicação sem servidor (Vercel):
 *
 *   bun apps/server/src/build-static-catalog.ts apps/web/dist
 *
 * Se a sincronização falhar, sai com código 1 e o build falha: a hospedagem
 * mantém no ar a publicação anterior, com o catálogo anterior.
 */
import { GatcgApi } from '@ga-deckbuilder/gatcg-api';
import { STATIC_CATALOG_FILES, writeStaticCatalog } from './catalog/static-files';
import { syncCatalog } from './catalog/sync';
import { loadConfig } from './config';

const outDir = process.argv[2];
if (!outDir) {
  console.error('Uso: bun apps/server/src/build-static-catalog.ts <pasta do build do frontend>');
  process.exit(1);
}

const config = loadConfig(Bun.env);
const started = Date.now();
try {
  const snapshot = await syncCatalog({
    api: new GatcgApi(),
    concurrency: config.syncConcurrency,
    now: () => new Date(),
  });
  await writeStaticCatalog(snapshot, outDir);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.info(
    `[catalog] ${snapshot.cards.length} cartas (versão ${snapshot.version}) em ${seconds} s → ` +
      `${outDir}/${STATIC_CATALOG_FILES.snapshot}`,
  );
  if (snapshot.rejectedCards.length > 0) {
    console.warn(`[catalog] AVISO: ${snapshot.rejectedCards.length} cartas não interpretadas.`);
  }
} catch (error) {
  console.error(
    `[catalog] ERRO: falha na sincronização: ${error instanceof Error ? error.message : error}`,
  );
  process.exit(1);
}
