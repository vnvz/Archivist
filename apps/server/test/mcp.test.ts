/* eslint-disable @typescript-eslint/no-explicit-any -- os casos leem respostas JSON-RPC livres */
import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../packages/gatcg-api/test/fixtures/decklist-rulesets.json';
import importCatalog from '../../../packages/core/test/fixtures/import-catalog.json';
import options from '../../../packages/core/test/fixtures/options.sample.json';
import cardsFixture from '../../../packages/core/test/fixtures/validation-cards.json';
import {
  addRound,
  addWant,
  buildImportedDeck,
  createTournament,
  createWantlist,
  newRound,
  omnidexSections,
  parseOmnidexText,
  type CatalogCard,
  type CatalogSnapshot,
  type Deck,
  type DeckRuleset,
} from '../../../packages/core/src/index';
import { createSupabaseTokenVerifier, jwtClaims, type TokenVerifier } from '../src/mcp/auth';
import {
  catalogData,
  createCatalogSource,
  createSupabaseRecordsReader,
  parseRecords,
  type RecordsReader,
  type UserRecords,
} from '../src/mcp/data';
import { handleMcp, type McpDeps } from '../src/mcp/handler';
import { negotiateVersion } from '../src/mcp/protocol';
import { loadMcpDeps } from '../src/mcp/vercel';

const NOW = '2026-12-17T12:00:00.000Z';
const ORIGIN = 'https://archivist.example';
const AUTH = 'https://proj.supabase.co/auth/v1';
const rulesets = rulesetsFixture as unknown as Record<string, DeckRuleset>;
const cards = [
  ...new Map(
    [...cardsFixture, ...importCatalog].map((c) => [c.id, c as unknown as CatalogCard]),
  ).values(),
];
const snapshot = {
  schemaVersion: 1,
  version: 'test',
  generatedAt: '2026-12-16T06:17:00.000Z',
  source: { baseUrl: 'https://api.gatcg.com', apiCommit: null },
  cards,
  options,
  rulesets,
  rejectedCards: [],
} as unknown as CatalogSnapshot;
const data = catalogData(snapshot);

const silvieText = (
  await Bun.file(
    new URL(
      '../../../packages/core/test/fixtures/omnidex/silvie-slime.standard.txt',
      import.meta.url,
    ),
  ).text()
).replace('Reduce to Ashes', 'Reduce to Ash');

function deckFrom(text: string, name: string, id: string, updatedAt = NOW): Deck {
  const preview = parseOmnidexText(text, data.lookup, omnidexSections(rulesets));
  const { deck } = buildImportedDeck({
    preview,
    choices: new Map(),
    id,
    name,
    format: 'STANDARD',
    now: updatedAt,
  });
  return deck;
}

const silvie = deckFrom(silvieText, 'Silvie Slimes', 'deck-1', '2026-12-10T00:00:00.000Z');
const other = {
  ...deckFrom('# Main Deck\n2 Blissful Calling\n', 'Rascunho', 'deck-2'),
  favorite: false,
};

function records(overrides: Partial<UserRecords> = {}): UserRecords {
  const card = data.lookup.findByName('Blissful Calling')[0]!;
  let tournament = createTournament({
    id: 't1',
    name: 'Copa Slime',
    date: '2026-11-20',
    format: 'STANDARD',
    now: NOW,
  });
  tournament = addRound(tournament, {
    ...newRound(tournament, 'r1'),
    opponentName: 'Ana Souza',
    opponentChampion: { cardId: null, name: 'Lorraine' },
    result: 'win',
    matchType: 'bo3',
  });
  return {
    decks: [silvie, other],
    wantlists: [
      addWant(createWantlist({ id: 'w1', name: 'Faltam', now: NOW }), {
        cardId: card.id,
        name: card.name,
      }),
    ],
    tournaments: [tournament],
    binders: [],
    unreadable: 0,
    ...overrides,
  };
}

const okVerifier: TokenVerifier = async (token) =>
  token === 'good' ? { userId: 'user-1', clientId: 'client-1' } : null;

function deps(overrides: Partial<McpDeps> = {}): McpDeps {
  const reader: RecordsReader = async (_token, kinds) => {
    const all = records();
    return {
      ...all,
      decks: kinds.includes('deck') ? all.decks : [],
      wantlists: kinds.includes('wantlist') ? all.wantlists : [],
      tournaments: kinds.includes('tournament') ? all.tournaments : [],
      binders: kinds.includes('binder') ? all.binders : [],
    };
  };
  return {
    authorizationServer: AUTH,
    verifyToken: okVerifier,
    readRecords: reader,
    catalog: async () => data,
    catalogUrl: null,
    publicOrigin: null,
    siteVersion: '2.3.0',
    now: () => new Date(NOW),
    ...overrides,
  };
}

let nextId = 1;
async function rpc(
  method: string,
  params: Record<string, unknown> = {},
  options: { deps?: McpDeps; token?: string | null; headers?: Record<string, string> } = {},
) {
  const token = options.token === undefined ? 'good' : options.token;
  const response = await handleMcp(
    new Request(`${ORIGIN}/api/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
    }),
    options.deps ?? deps(),
  );
  return { response, body: (await response.json()) as Record<string, any> };
}

async function call(name: string, args: Record<string, unknown> = {}, d?: McpDeps) {
  const { body } = await rpc('tools/call', { name, arguments: args }, d ? { deps: d } : {});
  const result = body['result'] as { content: { type: string; text: string }[]; isError?: boolean };
  return { text: result.content[0]!.text, isError: result.isError === true };
}

describe('conector MCP: HTTP e login', () => {
  it('metadados do recurso protegido apontam para o servidor de autorização', async () => {
    const response = await handleMcp(new Request(`${ORIGIN}/api/mcp?metadata=1`), deps());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      resource: `${ORIGIN}/mcp`,
      authorization_servers: [AUTH],
      bearer_methods_supported: ['header'],
    });
    const fixed = await handleMcp(
      new Request(`${ORIGIN}/api/mcp?metadata=1`),
      deps({ publicOrigin: 'https://archivist.moe' }),
    );
    expect(((await fixed.json()) as { resource: string }).resource).toBe(
      'https://archivist.moe/mcp',
    );
  });

  it('sem token: 401 com o endereço dos metadados no desafio', async () => {
    const { response } = await rpc('initialize', {}, { token: null });
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it('token recusado: 401 invalid_token; verificação fora do ar: 503', async () => {
    const { response } = await rpc('initialize', {}, { token: 'bad' });
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');
    const down = await rpc(
      'initialize',
      {},
      {
        deps: deps({
          verifyToken: async () => {
            throw new Error('offline');
          },
        }),
      },
    );
    expect(down.response.status).toBe(503);
  });

  it('sem contas configuradas: 503; sem metadados', async () => {
    const off = deps({ authorizationServer: null, verifyToken: null, readRecords: null });
    expect((await rpc('initialize', {}, { deps: off })).response.status).toBe(503);
    expect((await handleMcp(new Request(`${ORIGIN}/api/mcp?metadata=1`), off)).status).toBe(404);
  });

  it('GET e DELETE em /mcp: 405 (sem SSE nem sessão)', async () => {
    for (const method of ['GET', 'DELETE']) {
      const response = await handleMcp(new Request(`${ORIGIN}/api/mcp`, { method }), deps());
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
    }
  });

  it('origem de navegador estranha: 403; Claude e o próprio site passam', async () => {
    const evil = await rpc('ping', {}, { headers: { origin: 'https://evil.example' } });
    expect(evil.response.status).toBe(403);
    expect(
      (await rpc('ping', {}, { headers: { origin: 'https://claude.ai' } })).response.status,
    ).toBe(200);
    expect((await rpc('ping', {}, { headers: { origin: ORIGIN } })).response.status).toBe(200);
  });

  it('versão do protocolo desconhecida no cabeçalho: 400', async () => {
    const { response } = await rpc(
      'ping',
      {},
      { headers: { 'mcp-protocol-version': '1999-01-01' } },
    );
    expect(response.status).toBe(400);
    const ok = await rpc('ping', {}, { headers: { 'mcp-protocol-version': '2025-06-18' } });
    expect(ok.response.status).toBe(200);
  });

  it('JSON inválido, lote e notificação', async () => {
    const send = (body: string) =>
      handleMcp(
        new Request(`${ORIGIN}/api/mcp`, {
          method: 'POST',
          headers: { authorization: 'Bearer good', 'content-type': 'application/json' },
          body,
        }),
        deps(),
      );
    const parse = await send('{');
    expect(parse.status).toBe(400);
    expect(((await parse.json()) as any).error.code).toBe(-32700);
    expect((await send('[]')).status).toBe(400);
    const note = await send(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    );
    expect(note.status).toBe(202);
    expect(await note.text()).toBe('');
  });
});

describe('conector MCP: protocolo', () => {
  it('initialize: versão negociada, ferramentas e instruções', async () => {
    const { body } = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(body['result']).toMatchObject({
      protocolVersion: '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'archivist', version: '2.3.0' },
    });
    expect(body['result'].instructions).toContain('Omnidex text format');
    expect(negotiateVersion('2099-01-01')).toBe('2025-11-25');
  });

  it('tools/list: seis ferramentas, todas só de leitura', async () => {
    const { body } = await rpc('tools/list');
    const tools = body['result'].tools as { name: string; annotations: any; inputSchema: any }[];
    expect(tools.map((t) => t.name)).toEqual([
      'search_cards',
      'get_card',
      'list_decks',
      'get_deck',
      'validate_decklist',
      'metagame_pack',
    ]);
    for (const tool of tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('método e ferramenta desconhecidos: erros JSON-RPC', async () => {
    expect((await rpc('resources/list')).body['error'].code).toBe(-32601);
    expect((await rpc('tools/call', { name: 'delete_everything' })).body['error'].code).toBe(
      -32602,
    );
  });
});

describe('conector MCP: ferramentas', () => {
  it('search_cards: por nome, com filtros pelo rótulo oficial', async () => {
    const { text, isError } = await call('search_cards', { query: 'Blissful Calling' });
    expect(isError).toBe(false);
    expect(text).toContain('- Blissful Calling — ');
    const typed = await call('search_cards', { query: 'Silvie', types: ['champion'] });
    expect(typed.text).toContain('Silvie, Slime Sovereign — Champion');
    expect(typed.text).not.toContain('Baby Gray Slime');
  });

  it('search_cards: filtro desconhecido volta como erro legível para o modelo', async () => {
    const { text, isError } = await call('search_cards', { elements: ['Plasma'] });
    expect(isError).toBe(true);
    expect(text).toContain('Unknown element "Plasma"');
    expect(text).toContain('Fire');
  });

  it('get_card: nome exato, nome aproximado e sem resultado', async () => {
    const exact = await call('get_card', { name: 'silvie, slime sovereign' });
    expect(exact.text).toContain('## Silvie, Slime Sovereign');
    expect(exact.text).toContain('Printings:');
    const typo = await call('get_card', { name: 'Blisful Caling' });
    expect(typo.text).toContain('## Blissful Calling');
    const none = await call('get_card', { name: 'zzzzqqqq' });
    expect(none.isError).toBe(true);
  });

  it('list_decks: mais recente primeiro, com Champion, contagens e validação', async () => {
    const { text } = await call('list_decks');
    expect(text.startsWith('2 deck(s):')).toBe(true);
    expect(text.indexOf('Rascunho')).toBeLessThan(text.indexOf('Silvie Slimes'));
    expect(text).toContain(
      'Silvie Slimes (id deck-1) · Standard · Champion Silvie, Slime Sovereign',
    );
    expect(text).toContain('Material Deck 12, Main Deck 60, Sideboard 9 · legal');
  });

  it('list_decks: conta sem decks explica a sincronização', async () => {
    const empty = deps({ readRecords: async () => records({ decks: [], unreadable: 1 }) });
    const { text } = await call('list_decks', {}, empty);
    expect(text).toContain('No decks saved');
    expect(text).toContain('1 saved item(s)');
  });

  it('get_deck: por nome ou id, com a lista no formato do Omnidex', async () => {
    const { text } = await call('get_deck', { deck: 'silvie' });
    expect(text.startsWith('## Decks (1)\n\n### Silvie Slimes')).toBe(true);
    expect(text).toContain('# Material Deck\n1 ');
    expect((await call('get_deck', { deck: 'deck-2' })).text).toContain('### Rascunho');
    const missing = await call('get_deck', { deck: 'nada' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('list_decks');
  });

  it('validate_decklist: linhas reconhecidas e validação do formato', async () => {
    const ok = await call('validate_decklist', { decklist: silvieText, name: 'Teste' });
    expect(ok.text.startsWith('All lines were recognized.')).toBe(true);
    expect(ok.text).toContain('### Teste');
    expect(ok.text).toContain('Format: Standard');
    const bad = await call('validate_decklist', {
      decklist: '# Main Deck\n4 Blissful Calin\n3 Baby Gray Slime\n4x Dungeon Guide\n',
    });
    expect(bad.text).toContain('unknown card "Blissful Calin" (did you mean Blissful Calling');
    expect(bad.text).toContain('line 4:');
    expect(bad.text).toContain('Main Deck 3');
  });

  it('validate_decklist: formato desconhecido e texto sem cartas', async () => {
    const format = await call('validate_decklist', { decklist: silvieText, format: 'Modern' });
    expect(format.isError).toBe(true);
    expect(format.text).toContain('Valid formats: Standard, Draft, Pantheon');
    const empty = await call('validate_decklist', { decklist: 'hello' });
    expect(empty.isError).toBe(true);
  });

  it('metagame_pack: favoritos (ou recentes), wantlists e torneios, sem nomes de oponentes', async () => {
    const favorite = { ...silvie, favorite: true };
    const d = deps({ readRecords: async () => records({ decks: [favorite, other] }) });
    const { text } = await call('metagame_pack', {}, d);
    expect(text).toContain('# Archivist — package for Claude');
    expect(text).toContain('## Decks (1)');
    expect(text).toContain('### Silvie Slimes');
    expect(text).not.toContain('### Rascunho');
    expect(text).toContain('## Wantlists (1)');
    expect(text).toContain('Copa Slime');
    expect(text).not.toContain('Ana Souza');
    const named = await call('metagame_pack', { opponent_names: true, decks: ['deck-2'] }, d);
    expect(named.text).toContain('Ana Souza');
    expect(named.text).toContain('### Rascunho');
    const recent = await call('metagame_pack', { wantlists: false, tournaments: false });
    expect(recent.text).toContain('## Decks (2)');
    expect(recent.text).not.toContain('## Wantlists');
  });

  it('pede só os tipos de registro necessários', async () => {
    const asked: string[][] = [];
    const d = deps({
      readRecords: async (_token, kinds) => {
        asked.push([...kinds]);
        return records();
      },
    });
    await call('list_decks', {}, d);
    await call('metagame_pack', { binders: false }, d);
    await call('search_cards', { query: 'Silvie' }, d);
    expect(asked).toEqual([['deck'], ['deck', 'wantlist', 'tournament']]);
  });

  it('falha inesperada vira resultado com isError, sem detalhes internos', async () => {
    const d = deps({
      readRecords: async () => {
        throw new Error('HTTP 500 at db');
      },
    });
    const { text, isError } = await call('list_decks', {}, { ...d, logger: { error: () => {} } });
    expect(isError).toBe(true);
    expect(text).not.toContain('HTTP');
  });
});

// ---------------------------------------------------------------------------
// Supabase (com fetch falso)
// ---------------------------------------------------------------------------

const b64 = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (claims: object) => `${b64({ alg: 'ES256' })}.${b64(claims)}.sig`;
const nowSeconds = Date.parse(NOW) / 1000;

describe('verificação do token no Supabase', () => {
  const token = jwt({ sub: 'user-1', client_id: 'client-1', exp: nowSeconds + 3600 });

  it('aceita o token de um app conectado e guarda por pouco tempo', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let clock = Date.parse(NOW);
    const verify = createSupabaseTokenVerifier({
      url: 'https://proj.supabase.co/',
      publishableKey: 'sb_publishable_x',
      now: () => clock,
      fetch: async (url, init) => {
        calls.push({ url, init });
        return Response.json({ id: 'user-1' });
      },
    });
    expect(await verify(token)).toEqual({ userId: 'user-1', clientId: 'client-1' });
    expect(await verify(token)).toEqual({ userId: 'user-1', clientId: 'client-1' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://proj.supabase.co/auth/v1/user');
    expect((calls[0]!.init.headers as Record<string, string>)['authorization']).toBe(
      `Bearer ${token}`,
    );
    clock += 61_000;
    await verify(token);
    expect(calls).toHaveLength(2);
  });

  it('recusa sem consultar: sessão do site (sem client_id), expirado ou malformado', async () => {
    let fetched = 0;
    const verify = createSupabaseTokenVerifier({
      url: 'https://proj.supabase.co',
      publishableKey: 'k',
      now: () => Date.parse(NOW),
      fetch: async () => {
        fetched++;
        return Response.json({ id: 'user-1' });
      },
    });
    expect(await verify(jwt({ sub: 'user-1', exp: nowSeconds + 60 }))).toBeNull();
    expect(await verify(jwt({ sub: 'user-1', client_id: 'c', exp: nowSeconds - 1 }))).toBeNull();
    expect(await verify('not-a-jwt')).toBeNull();
    expect(fetched).toBe(0);
  });

  it('recusado pelo Supabase ou de outra conta: null; erro do servidor: lança', async () => {
    const make = (response: () => Response) =>
      createSupabaseTokenVerifier({
        url: 'https://proj.supabase.co',
        publishableKey: 'k',
        now: () => Date.parse(NOW),
        fetch: async () => response(),
      });
    expect(await make(() => new Response('', { status: 401 }))(token)).toBeNull();
    expect(await make(() => Response.json({ id: 'user-2' }))(token)).toBeNull();
    await expect(make(() => new Response('', { status: 500 }))(token)).rejects.toThrow();
  });

  it('jwtClaims lê base64url sem preenchimento', () => {
    expect(jwtClaims(jwt({ sub: 'ü?>' }))).toEqual({ sub: 'ü?>' });
    expect(jwtClaims('a.b')).toBeNull();
  });
});

describe('leitura dos registros e do catálogo', () => {
  it('lê só as linhas não excluídas dos tipos pedidos, com o token da pessoa, em páginas', async () => {
    const urls: string[] = [];
    const headers: Record<string, string>[] = [];
    const page = (n: number) =>
      Array.from({ length: n }, () => ({ kind: 'deck', data: { schemaVersion: 999 } }));
    const read = createSupabaseRecordsReader({
      url: 'https://proj.supabase.co',
      publishableKey: 'sb_publishable_x',
      fetch: async (url, init) => {
        urls.push(url);
        headers.push(init?.headers as Record<string, string>);
        return Response.json(urls.length === 1 ? page(1000) : page(2));
      },
    });
    const result = await read('tok', ['deck', 'binder']);
    expect(result.unreadable).toBe(1002);
    expect(urls).toHaveLength(2);
    const first = new URL(urls[0]!);
    expect(first.pathname).toBe('/rest/v1/user_records');
    expect(first.searchParams.get('deleted')).toBe('is.false');
    expect(first.searchParams.get('kind')).toBe('in.(deck,binder)');
    expect(new URL(urls[1]!).searchParams.get('offset')).toBe('1000');
    expect(headers[0]).toEqual({ apikey: 'sb_publishable_x', authorization: 'Bearer tok' });
    expect(await read('tok', [])).toMatchObject({ decks: [], unreadable: 0 });
  });

  it('parseRecords: lê decks válidos e conta os ilegíveis', () => {
    const parsed = parseRecords([
      { kind: 'deck', data: JSON.parse(JSON.stringify(silvie)) },
      { kind: 'wantlist', data: { nope: true } },
      { kind: 'tierlist', data: {} },
    ]);
    expect(parsed.decks.map((d) => d.name)).toEqual(['Silvie Slimes']);
    expect(parsed.unreadable).toBe(1);
  });

  it('catálogo: um download por período; falha mantém o anterior', async () => {
    let clock = 0;
    let fail = false;
    let downloads = 0;
    const source = createCatalogSource({
      ttlMs: 1000,
      now: () => clock,
      fetch: async () => {
        downloads++;
        return fail ? new Response('', { status: 503 }) : Response.json(snapshot);
      },
    });
    const first = await source(`${ORIGIN}/api/catalog`);
    await source(`${ORIGIN}/api/catalog`);
    expect(downloads).toBe(1);
    clock = 2000;
    fail = true;
    expect(await source(`${ORIGIN}/api/catalog`)).toBe(first);
    expect(downloads).toBe(2);
    const fresh = createCatalogSource({ fetch: async () => new Response('', { status: 503 }) });
    await expect(fresh(`${ORIGIN}/api/catalog`)).rejects.toThrow();
  });

  it('variáveis: as das contas (aceita o endereço REST) e as opcionais', () => {
    const configured = loadMcpDeps({
      VITE_SUPABASE_URL: 'https://proj.supabase.co/rest/v1/',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
      MCP_PUBLIC_ORIGIN: 'https://archivist.moe/',
    });
    expect(configured.authorizationServer).toBe(AUTH);
    expect(configured.publicOrigin).toBe('https://archivist.moe');
    expect(configured.verifyToken).not.toBeNull();
    const off = loadMcpDeps({});
    expect(off.authorizationServer).toBeNull();
    expect(off.readRecords).toBeNull();
  });
});
