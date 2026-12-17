import {
  buildCardIndex,
  createCardLookup,
  isCatalogSnapshot,
  parseStoredBinder,
  parseStoredDeck,
  parseStoredTournament,
  parseStoredWantlist,
  type Binder,
  type CardIndex,
  type CardLookup,
  type CatalogSnapshot,
  type Deck,
  type Tournament,
  type Wantlist,
} from '../../../../packages/core/src/index';

/**
 * Dados do conector MCP (`docs/MCP.md` §4): o catálogo público (o mesmo snapshot que o site
 * usa, lido de `/api/catalog`) e os registros sincronizados da conta (tabela `user_records`,
 * lida com o token da própria pessoa: a RLS limita às linhas dela).
 */

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface CatalogData {
  readonly snapshot: CatalogSnapshot;
  readonly lookup: CardLookup;
  readonly index: CardIndex;
  /** Rótulos oficiais (`/option/search`) por grupo e valor: `type` → `ALLY` → `Ally`. */
  readonly labels: (group: string, value: string) => string;
  readonly formatLabel: (format: string) => string;
}

export function catalogData(snapshot: CatalogSnapshot): CatalogData {
  const groups = new Map<string, Map<string, string>>();
  for (const [group, options] of Object.entries(snapshot.options)) {
    groups.set(group, new Map(options.map((option) => [option.value, option.text])));
  }
  const labels = (group: string, value: string) => groups.get(group)?.get(value) ?? value;
  return {
    snapshot,
    lookup: createCardLookup(snapshot.cards),
    index: buildCardIndex(snapshot.cards),
    labels,
    formatLabel: (format) => labels('gameFormat', format),
  };
}

/**
 * Catálogo em memória, baixado de `url` e renovado depois de `ttlMs`. Falha na renovação
 * mantém o anterior (o snapshot muda no máximo uma vez por dia).
 */
export function createCatalogSource(options: {
  readonly fetch?: Fetch;
  readonly ttlMs?: number;
  readonly now?: () => number;
}): (url: string) => Promise<CatalogData> {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const ttl = options.ttlMs ?? 60 * 60 * 1000;
  const now = options.now ?? Date.now;
  let current: { data: CatalogData; at: number } | null = null;
  let pending: Promise<CatalogData> | null = null;

  const load = async (url: string): Promise<CatalogData> => {
    const response = await doFetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`catalog: HTTP ${response.status}`);
    const snapshot = (await response.json()) as unknown;
    if (!isCatalogSnapshot(snapshot)) throw new Error('catalog: invalid snapshot');
    const data = catalogData(snapshot);
    current = { data, at: now() };
    return data;
  };

  return (url) => {
    if (current && now() - current.at < ttl) return Promise.resolve(current.data);
    pending ??= load(url)
      .catch((error: unknown) => {
        if (current) return current.data;
        throw error;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
}

export interface UserRecords {
  readonly decks: readonly Deck[];
  readonly wantlists: readonly Wantlist[];
  readonly tournaments: readonly Tournament[];
  readonly binders: readonly Binder[];
  /** Registros que esta versão não consegue ler (ex.: salvos por uma versão mais nova). */
  readonly unreadable: number;
}

export type RecordKind = 'deck' | 'wantlist' | 'tournament' | 'binder';

export type RecordsReader = (token: string, kinds: readonly RecordKind[]) => Promise<UserRecords>;

const PAGE = 1000;

/** Leitor pela API REST do Supabase, com a chave publicável e o token da pessoa. */
export function createSupabaseRecordsReader(options: {
  readonly url: string;
  readonly publishableKey: string;
  readonly fetch?: Fetch;
  readonly timeoutMs?: number;
}): RecordsReader {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const base = options.url.replace(/\/+$/, '');

  return async (token, kinds) => {
    const rows: { kind: string; data: unknown }[] = [];
    if (kinds.length > 0) {
      for (let offset = 0; ; offset += PAGE) {
        const query = new URLSearchParams({
          select: 'kind,data',
          deleted: 'is.false',
          kind: `in.(${kinds.join(',')})`,
          order: 'kind,id',
          limit: String(PAGE),
          offset: String(offset),
        });
        const response = await doFetch(`${base}/rest/v1/user_records?${query}`, {
          headers: { apikey: options.publishableKey, authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
        });
        if (!response.ok) throw new Error(`user_records: HTTP ${response.status}`);
        const page = (await response.json()) as { kind: string; data: unknown }[];
        rows.push(...page);
        if (page.length < PAGE) break;
      }
    }
    return parseRecords(rows);
  };
}

export function parseRecords(rows: readonly { kind: string; data: unknown }[]): UserRecords {
  const decks: Deck[] = [];
  const wantlists: Wantlist[] = [];
  const tournaments: Tournament[] = [];
  const binders: Binder[] = [];
  let unreadable = 0;
  for (const row of rows) {
    if (row.kind === 'deck') {
      const result = parseStoredDeck(row.data);
      if (result.ok) decks.push(result.deck);
      else unreadable++;
    } else if (row.kind === 'wantlist') {
      const result = parseStoredWantlist(row.data);
      if (result.ok) wantlists.push(result.wantlist);
      else unreadable++;
    } else if (row.kind === 'tournament') {
      const result = parseStoredTournament(row.data);
      if (result.ok) tournaments.push(result.tournament);
      else unreadable++;
    } else if (row.kind === 'binder') {
      const result = parseStoredBinder(row.data);
      if (result.ok) binders.push(result.binder);
      else unreadable++;
    }
  }
  return { decks, wantlists, tournaments, binders, unreadable };
}
