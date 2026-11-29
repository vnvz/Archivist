import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  CARD_ID_PATTERN,
  DECK_SCHEMA_VERSION,
  RECORD_KEYS,
  RECORD_LIMITS,
  TIERLIST_SCHEMA_VERSION,
  TOURNAMENT_SCHEMA_VERSION,
  WANTLIST_SCHEMA_VERSION,
  ZONE_IDS,
} from '@ga-deckbuilder/core';

/**
 * Spec 10 §9.2: os tetos dos registros ficam em `RECORD_LIMITS` (core) e a migração da
 * validação no servidor repete os mesmos valores num JSON (`user_records_limits()`). Este
 * teste lê a migração e falha se divergirem; confere também que a consulta de diagnóstico
 * usa exatamente as mesmas funções de validação (cópia temporária em `pg_temp`).
 */
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const migration = read('supabase/migrations/20261129000000_server_side_validation.sql');
const diagnostic = read('supabase/checks/20261129_server_side_validation_diagnostic.sql');

describe('tetos dos registros: app × banco', () => {
  it('o JSON de user_records_limits() é igual ao do app', () => {
    const literal = /\$limits\$([\s\S]*?)\$limits\$::jsonb/.exec(migration)?.[1];
    expect(literal).toBeDefined();
    expect(JSON.parse(literal!)).toEqual({
      ...RECORD_LIMITS,
      cardIdPattern: CARD_ID_PATTERN.source,
      zones: [...ZONE_IDS],
      keys: RECORD_KEYS,
      schemaVersions: {
        deck: DECK_SCHEMA_VERSION,
        wantlist: WANTLIST_SCHEMA_VERSION,
        tierlist: TIERLIST_SCHEMA_VERSION,
        tournament: TOURNAMENT_SCHEMA_VERSION,
      },
    });
  });

  it('cotas de links e de imagens de prévia iguais às do app (200 por conta)', () => {
    expect(migration).toContain('from public.shared_links where user_id = new.user_id) >= 200');
    expect(migration).toContain('max_files constant integer := 200;');
  });

  it('os hints novos são os que a sincronização reconhece', () => {
    for (const hint of ['invalid_record', 'storage_quota', 'record_limit'])
      expect(migration).toContain(`hint = '${hint}'`);
  });

  it('o diagnóstico usa as mesmas funções de validação da migração', () => {
    const block = (sql: string) => {
      const start = sql.indexOf('-- [validação: início]');
      const end = sql.indexOf('-- [validação: fim]');
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      return sql.slice(start, end);
    };
    const expected = block(migration).replace(
      /public\.(ur_\w+|user_records_limits|user_records_problem)\b/g,
      'pg_temp.$1',
    );
    expect(block(diagnostic)).toBe(expected);
    // Somente leitura: nada além das funções temporárias e de uma consulta.
    expect(diagnostic).not.toMatch(/\b(insert|update|delete|alter|drop|truncate)\s/i);
    expect(diagnostic).not.toContain('create function public.');
  });
});
