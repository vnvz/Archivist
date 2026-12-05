import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  BINDER_CONDITIONS,
  BINDER_FINISHES,
  BINDER_SCHEMA_VERSION,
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
 * Spec 10 §9.2: os tetos dos registros ficam em `RECORD_LIMITS` (core) e o banco repete os
 * mesmos valores num JSON (`user_records_limits()`). A definição em vigor é a da migração
 * mais nova que a recria (`20261203000000_user_records_binder.sql`, spec 12). Este teste lê
 * as migrações e falha se divergirem; confere também que a consulta de diagnóstico usa
 * exatamente as mesmas funções de validação da migração de 2026-11-29 (cópia temporária em
 * `pg_temp`).
 */
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const migration = read('supabase/migrations/20261129000000_server_side_validation.sql');
const binderMigration = read('supabase/migrations/20261203000000_user_records_binder.sql');
const songMigration = read('supabase/migrations/20261205000000_deck_song_zone.sql');
const diagnostic = read('supabase/checks/20261129_server_side_validation_diagnostic.sql');
const limitsJson = (sql: string) => {
  const literal = /\$limits\$([\s\S]*?)\$limits\$::jsonb/.exec(sql)?.[1];
  expect(literal).toBeDefined();
  return JSON.parse(literal!);
};

describe('tetos dos registros: app × banco', () => {
  it('o JSON de user_records_limits() em vigor é igual ao do app', () => {
    expect(limitsJson(songMigration)).toEqual({
      ...RECORD_LIMITS,
      cardIdPattern: CARD_ID_PATTERN.source,
      zones: [...ZONE_IDS],
      keys: RECORD_KEYS,
      schemaVersions: {
        deck: DECK_SCHEMA_VERSION,
        wantlist: WANTLIST_SCHEMA_VERSION,
        tierlist: TIERLIST_SCHEMA_VERSION,
        tournament: TOURNAMENT_SCHEMA_VERSION,
        binder: BINDER_SCHEMA_VERSION,
      },
    });
  });

  it('a migração do Song Deck só acrescenta a zona song e o esquema 6 do deck', () => {
    const before = limitsJson(binderMigration);
    expect(limitsJson(songMigration)).toEqual({
      ...before,
      zones: ['main', 'material', 'sideboard', 'pantheon', 'song', 'tokens', 'maybeboard'],
      schemaVersions: { ...before.schemaVersions, deck: 6 },
    });
    expect(songMigration).not.toMatch(/\b(drop|delete|truncate|alter)\s/i);
  });

  it('a migração do binder só acrescenta o binder ao JSON de 2026-11-29', () => {
    const { binder: _limits, keys, schemaVersions, ...rest } = limitsJson(binderMigration);
    const { binder: _keys, ...oldKeys } = keys;
    const { binder: _version, ...oldVersions } = schemaVersions;
    expect({ ...rest, keys: oldKeys, schemaVersions: oldVersions }).toEqual(limitsJson(migration));
  });

  it('o banco aceita exatamente os acabamentos e condições do app', () => {
    const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');
    expect(binderMigration).toContain(`ur_one_of(e -> 'finish', array[${list(BINDER_FINISHES)}])`);
    expect(binderMigration).toContain(
      `ur_one_of(e -> 'condition', array[${list(BINDER_CONDITIONS)}])`,
    );
    expect(binderMigration).toContain("when 'binder' then public.ur_binder_problem(d)");
    expect(binderMigration).toContain(
      "check (kind in ('deck', 'wantlist', 'tierlist', 'tournament', 'binder'))",
    );
  });

  it('o despacho por tipo da migração do binder repete o de 2026-11-29, mais o binder', () => {
    const body = (sql: string) =>
      /function public\.user_records_problem\(p_kind text, p_id text, p_data jsonb\)([\s\S]*?)\n\$\$;/.exec(
        sql,
      )?.[1];
    const binderLine = "    when 'binder' then public.ur_binder_problem(d)\n";
    expect(body(binderMigration)).toContain(binderLine);
    expect(body(binderMigration)?.replace(binderLine, '')).toBe(body(migration));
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
