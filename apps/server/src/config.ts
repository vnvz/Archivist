/**
 * Configuração do servidor a partir de variáveis de ambiente (o Bun carrega
 * `.env` automaticamente). Ver `apps/server/.env.example`.
 */
export interface ServerConfig {
  readonly port: number;
  readonly refreshIntervalMs: number;
  readonly snapshotPath: string;
  readonly syncConcurrency: number;
}

type Env = Readonly<Record<string, string | undefined>>;

function readPositiveNumber(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Variável de ambiente ${key} inválida: "${raw}" (esperado número > 0)`);
  }
  return value;
}

export function loadConfig(env: Env): ServerConfig {
  return {
    port: readPositiveNumber(env, 'PORT', 3000),
    refreshIntervalMs: readPositiveNumber(env, 'CATALOG_REFRESH_HOURS', 24) * 60 * 60 * 1000,
    snapshotPath: env['CATALOG_SNAPSHOT_PATH'] ?? './data/catalog-snapshot.json',
    syncConcurrency: Math.floor(readPositiveNumber(env, 'CATALOG_SYNC_CONCURRENCY', 4)),
  };
}
