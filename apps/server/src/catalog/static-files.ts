import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isCatalogSnapshot, toCatalogMeta, type CatalogSnapshot } from '@ga-deckbuilder/core';

/**
 * Catálogo como arquivos estáticos, para publicar o app sem servidor contínuo
 * (ex.: Vercel; ver docs/DEPLOYMENT.md). O `vercel.json` reescreve as rotas da
 * API para estes arquivos, então o frontend continua chamando `/api/catalog` e
 * `/api/catalog/meta` como na versão com servidor.
 */
export const STATIC_CATALOG_FILES = {
  snapshot: 'catalog/snapshot.json',
  meta: 'catalog/meta.json',
} as const;

/** Grava `snapshot.json` e `meta.json` dentro de `outDir` (normalmente `apps/web/dist`). */
export async function writeStaticCatalog(
  snapshot: CatalogSnapshot,
  outDir: string,
): Promise<{ snapshotPath: string; metaPath: string }> {
  if (!isCatalogSnapshot(snapshot)) {
    throw new Error('Snapshot do catálogo inválido; nada foi gravado.');
  }
  const snapshotPath = join(outDir, STATIC_CATALOG_FILES.snapshot);
  const metaPath = join(outDir, STATIC_CATALOG_FILES.meta);
  await mkdir(join(outDir, 'catalog'), { recursive: true });
  await Bun.write(snapshotPath, JSON.stringify(snapshot));
  await Bun.write(metaPath, JSON.stringify(toCatalogMeta(snapshot)));
  return { snapshotPath, metaPath };
}
