/**
 * Configuração do servidor a partir de variáveis de ambiente (o Bun carrega
 * `.env` automaticamente). Ver `apps/server/.env.example`.
 */
import { dirname, join } from 'node:path';

export interface ServerConfig {
  readonly port: number;
  readonly refreshIntervalMs: number;
  readonly snapshotPath: string;
  readonly syncConcurrency: number;
  /** Pasta do build do frontend a servir junto com a API; `null` = só API. */
  readonly webDistPath: string | null;
  /** Origem do frontend publicada em outro domínio (CORS); `null` = mesma origem. */
  readonly corsOrigin: string | null;
  /** Preços do TCGplayer (docs/PRICES.md). */
  readonly prices: PricesConfig;
}

export interface PricesConfig {
  /** `false`: nada é baixado do TCGCSV e `/api/prices` responde 503. */
  readonly enabled: boolean;
  readonly refreshIntervalMs: number;
  readonly snapshotPath: string;
  /** Relatório do casamento edição → produto, para revisão. */
  readonly reportPath: string;
  /** Só no build estático: snapshot anterior usado se o TCGCSV falhar; `null` = sem reserva. */
  readonly fallbackUrl: string | null;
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

function readBoolean(env: Env, key: string, fallback: boolean): boolean {
  const raw = env[key]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`Variável de ambiente ${key} inválida: "${raw}" (esperado true ou false)`);
}

const DEFAULT_PRICES_FALLBACK_URL = 'https://archivist-ga.vercel.app/api/prices';

function readPrices(env: Env): PricesConfig {
  const snapshotPath = env['PRICES_SNAPSHOT_PATH'] ?? './data/prices-snapshot.json';
  const fallback = env['PRICES_FALLBACK_URL'];
  return {
    enabled: readBoolean(env, 'PRICES_ENABLED', true),
    refreshIntervalMs: readPositiveNumber(env, 'PRICES_REFRESH_HOURS', 24) * 60 * 60 * 1000,
    snapshotPath,
    reportPath: join(dirname(snapshotPath), 'prices-report.json'),
    // Definida e vazia = sem reserva.
    fallbackUrl: fallback === undefined ? DEFAULT_PRICES_FALLBACK_URL : fallback.trim() || null,
  };
}

export function loadConfig(env: Env): ServerConfig {
  return {
    port: readPositiveNumber(env, 'PORT', 3000),
    refreshIntervalMs: readPositiveNumber(env, 'CATALOG_REFRESH_HOURS', 24) * 60 * 60 * 1000,
    snapshotPath: env['CATALOG_SNAPSHOT_PATH'] ?? './data/catalog-snapshot.json',
    syncConcurrency: Math.floor(readPositiveNumber(env, 'CATALOG_SYNC_CONCURRENCY', 4)),
    webDistPath: env['WEB_DIST_PATH']?.trim() || null,
    corsOrigin: readOrigin(env, 'CORS_ORIGIN'),
    prices: readPrices(env),
  };
}
