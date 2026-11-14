/**
 * Configuração do servidor a partir de variáveis de ambiente (o Bun carrega
 * `.env` automaticamente). Ver `apps/server/.env.example`.
 */
export interface ServerConfig {
  readonly port: number;
  readonly refreshIntervalMs: number;
  readonly snapshotPath: string;
  readonly syncConcurrency: number;
  /** Pasta do build do frontend a servir junto com a API; `null` = só API. */
  readonly webDistPath: string | null;
  /** Origem do frontend publicada em outro domínio (CORS); `null` = mesma origem. */
  readonly corsOrigin: string | null;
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

function readOrigin(env: Env, key: string): string | null {
  const raw = env[key]?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(
      `Variável de ambiente ${key} inválida: "${raw}" (esperado ex.: https://site.com)`,
    );
  }
  if (url.origin !== raw.replace(/\/+$/, '')) {
    throw new Error(`Variável de ambiente ${key} deve ser só a origem (ex.: ${url.origin})`);
  }
  return url.origin;
}

export function loadConfig(env: Env): ServerConfig {
  return {
    port: readPositiveNumber(env, 'PORT', 3000),
    refreshIntervalMs: readPositiveNumber(env, 'CATALOG_REFRESH_HOURS', 24) * 60 * 60 * 1000,
    snapshotPath: env['CATALOG_SNAPSHOT_PATH'] ?? './data/catalog-snapshot.json',
    syncConcurrency: Math.floor(readPositiveNumber(env, 'CATALOG_SYNC_CONCURRENCY', 4)),
    webDistPath: env['WEB_DIST_PATH']?.trim() || null,
    corsOrigin: readOrigin(env, 'CORS_ORIGIN'),
  };
}
