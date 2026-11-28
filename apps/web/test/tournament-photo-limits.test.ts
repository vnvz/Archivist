import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { TOURNAMENT_PHOTO_BUCKET, TOURNAMENT_PHOTO_LIMITS } from '@ga-deckbuilder/core';

/**
 * Os limites da foto ficam em `TOURNAMENT_PHOTO_LIMITS` (core); a migração do bucket
 * repete os valores em SQL. Este teste lê a migração e falha se divergirem.
 */
const sql = readFileSync(
  new URL('../../../supabase/migrations/20261127000100_tournament_photos.sql', import.meta.url),
  'utf8',
);

describe('limites da foto da lista: app × migração', () => {
  it('bucket privado com o mesmo tamanho máximo e formatos', () => {
    const insert = /values \('([\w-]+)', '[\w-]+', (true|false), (\d+),\s*array\[([^\]]*)\]\)/.exec(
      sql,
    );
    expect(insert).not.toBeNull();
    const [, bucket, isPublic, bytes, mimes] = insert!;
    expect(bucket).toBe(TOURNAMENT_PHOTO_BUCKET);
    expect(isPublic).toBe('false');
    expect(Number(bytes)).toBe(TOURNAMENT_PHOTO_LIMITS.bucketBytes);
    expect(mimes!.split(',').map((m) => m.trim().replace(/'/g, ''))).toEqual([
      ...TOURNAMENT_PHOTO_LIMITS.mimes,
    ]);
  });

  it('mesma cota de fotos por conta; o alvo do app cabe no limite do bucket', () => {
    expect(Number(/max_photos constant integer := (\d+);/.exec(sql)?.[1])).toBe(
      TOURNAMENT_PHOTO_LIMITS.perAccount,
    );
    expect(TOURNAMENT_PHOTO_LIMITS.targetBytes).toBeLessThan(TOURNAMENT_PHOTO_LIMITS.bucketBytes);
    expect(sql).not.toContain("bucket_id = 'share-previews'");
  });
});
