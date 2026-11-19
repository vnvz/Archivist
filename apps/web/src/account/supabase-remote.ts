import {
  SyncRemoteError,
  type RemoteHead,
  type RemoteRecord,
  type SyncKind,
  type SyncRemote,
} from '@ga-deckbuilder/core';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * A nuvem da sincronização: tabela `user_records` do Supabase
 * (`supabase/migrations/`). As regras do banco (RLS) limitam cada conta às
 * próprias linhas e o próprio banco incrementa `version` a cada gravação.
 */
const TABLE = 'user_records';
const PAGE = 1000;
const IDS_PER_REQUEST = 100;
/** Violação de chave única do Postgres: o registro já existe. */
const UNIQUE_VIOLATION = '23505';

interface PostgrestLikeError {
  readonly message: string;
  readonly code?: string;
  readonly hint?: string | null;
}

function toError(error: PostgrestLikeError): SyncRemoteError {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const network = offline || /fetch|network/i.test(error.message);
  const auth = /jwt|token|auth/i.test(error.message) || error.code === 'PGRST301';
  // Limite de gravações por minuto do banco (supabase/migrations/…_write_rate_limit.sql).
  const rate = error.hint === 'rate_limited';
  const kind = rate ? 'rate' : network ? 'network' : auth ? 'auth' : 'server';
  return new SyncRemoteError(error.message, kind, { cause: error });
}

export class SupabaseSyncRemote implements SyncRemote {
  constructor(private readonly client: SupabaseClient) {}

  async heads(): Promise<readonly RemoteHead[]> {
    const all: RemoteHead[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from(TABLE)
        .select('kind, id, version, deleted')
        .order('kind')
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) throw toError(error);
      all.push(...(data as RemoteHead[]));
      if (data.length < PAGE) return all;
    }
  }

  async fetch(kind: SyncKind, ids: readonly string[]): Promise<readonly RemoteRecord[]> {
    const all: RemoteRecord[] = [];
    for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) {
      const { data, error } = await this.client
        .from(TABLE)
        .select('kind, id, version, deleted, data')
        .eq('kind', kind)
        .in('id', ids.slice(i, i + IDS_PER_REQUEST));
      if (error) throw toError(error);
      all.push(...(data as RemoteRecord[]));
    }
    return all;
  }

  async insert(kind: SyncKind, id: string, data: unknown): Promise<number | null> {
    const { data: row, error } = await this.client
      .from(TABLE)
      .insert({ kind, id, data })
      .select('version')
      .single();
    if (error) {
      if (error.code === UNIQUE_VIOLATION) return null;
      throw toError(error);
    }
    return (row as { version: number }).version;
  }

  async update(
    kind: SyncKind,
    id: string,
    data: unknown,
    baseVersion: number,
  ): Promise<number | null> {
    const { data: rows, error } = await this.client
      .from(TABLE)
      .update({ data, deleted: data === null })
      .eq('kind', kind)
      .eq('id', id)
      .eq('version', baseVersion)
      .select('version');
    if (error) throw toError(error);
    const [row] = rows as { version: number }[];
    return row ? row.version : null;
  }
}
