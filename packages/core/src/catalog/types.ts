import type { CatalogCard, FormatId } from '../domain/card';

/**
 * Tipos do catálogo compartilhados entre o servidor (`apps/server`) e o
 * frontend (`apps/web`). O servidor monta um snapshot a partir da API oficial
 * e o frontend o consome e guarda em cache. Ver docs/API-INTEGRATION.md.
 */

/** Item de uma lista oficial de valores (`GET /option/search`). */
export interface CatalogOption {
  readonly text: string;
  readonly value: string;
  readonly display?: string;
}

/** Listas oficiais indexadas pelo nome do grupo (`element`, `type`, `rarity`, `set`…). */
export type CatalogOptionGroups = Readonly<Record<string, readonly CatalogOption[]>>;

/**
 * Ruleset oficial de construção de um formato
 * (`GET /omnidex/decklist-validator?format=`), mantido na forma recebida.
 * A interpretação semântica fica no motor de validação (Fase 4).
 */
export interface DeckRuleset {
  readonly decks: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly metadata: {
    readonly format: FormatId;
    readonly decks: Readonly<Record<string, { readonly name: string }>>;
  };
}

/** Carta recebida da API que não pôde ser interpretada (nunca descartada em silêncio). */
export interface CatalogRejectedCard {
  readonly slug: string | null;
  readonly reason: string;
}

export const CATALOG_SNAPSHOT_SCHEMA_VERSION = 1;

export interface CatalogSnapshot {
  readonly schemaVersion: typeof CATALOG_SNAPSHOT_SCHEMA_VERSION;
  /** Hash do conteúdo (cartas, opções, rulesets). Só muda quando os dados mudam. */
  readonly version: string;
  /** Data/hora (ISO 8601) da última sincronização bem-sucedida com a API oficial. */
  readonly generatedAt: string;
  readonly source: {
    readonly baseUrl: string;
    /** `commit_hash` informado por `GET /` da API no momento da sincronização. */
    readonly apiCommit: string | null;
  };
  readonly cards: readonly CatalogCard[];
  readonly options: CatalogOptionGroups;
  readonly rulesets: Readonly<Record<FormatId, DeckRuleset>>;
  readonly rejectedCards: readonly CatalogRejectedCard[];
}

/** Resumo leve do snapshot, usado para decidir se o cache local está atualizado. */
export interface CatalogMeta {
  readonly schemaVersion: typeof CATALOG_SNAPSHOT_SCHEMA_VERSION;
  readonly version: string;
  readonly generatedAt: string;
  readonly cardCount: number;
  readonly formats: readonly FormatId[];
  readonly rejectedCount: number;
}

/**
 * Verificação estrutural mínima de um snapshot (ex.: lido de disco, cache ou
 * rede). Snapshots com outra versão de esquema são rejeitados.
 */
export function isCatalogSnapshot(value: unknown): value is CatalogSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v['schemaVersion'] === CATALOG_SNAPSHOT_SCHEMA_VERSION &&
    typeof v['version'] === 'string' &&
    typeof v['generatedAt'] === 'string' &&
    Array.isArray(v['cards']) &&
    isObject(v['rulesets']) &&
    isObject(v['options']) &&
    isObject(v['source']) &&
    Array.isArray(v['rejectedCards'])
  );
}

/** Verificação estrutural mínima de `CatalogMeta`. */
export function isCatalogMeta(value: unknown): value is CatalogMeta {
  if (!isObject(value)) return false;
  return (
    value['schemaVersion'] === CATALOG_SNAPSHOT_SCHEMA_VERSION &&
    typeof value['version'] === 'string' &&
    typeof value['generatedAt'] === 'string' &&
    typeof value['cardCount'] === 'number' &&
    Array.isArray(value['formats']) &&
    typeof value['rejectedCount'] === 'number'
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function toCatalogMeta(snapshot: CatalogSnapshot): CatalogMeta {
  return {
    schemaVersion: snapshot.schemaVersion,
    version: snapshot.version,
    generatedAt: snapshot.generatedAt,
    cardCount: snapshot.cards.length,
    formats: Object.keys(snapshot.rulesets),
    rejectedCount: snapshot.rejectedCards.length,
  };
}
