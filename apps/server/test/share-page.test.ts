import { describe, expect, it } from 'bun:test';
import {
  createSupabaseLinkReader,
  handleSharePage,
  loadSharePageDeps,
  NEUTRAL_TITLE,
  safeImagePath,
  type SharePageDeps,
  type SharedLink,
} from '../src/share/handler';

const ID = 'abcDEF1234';
const LINK: SharedLink = {
  code: 'GADB1;Silvie%20%3Cx%3E;STANDARD;Mabcdefghij1',
  title: 'Silvie <script>alert(1)</script> & "co"',
  description: 'Silvie, Slime Sovereign · Standard · Main 60 · Material 12',
  imagePath: `00000000-0000-4000-8000-000000000001/${ID}.jpg`,
  updatedAt: '2026-11-24T12:00:00+00:00',
};

const deps = (getLink: SharePageDeps['getLink']): SharePageDeps => ({
  getLink,
  imageBase: 'https://proj.supabase.co/storage/v1/object/public/share-previews/',
  siteName: 'Archivist',
});
const get = (id: string, d: SharePageDeps) =>
  handleSharePage(
    new Request(`https://archivist.example/api/share-page?id=${encodeURIComponent(id)}`),
    d,
  );

describe('página /s/:id', () => {
  it('link válido: metatags de prévia, redirecionamento e cabeçalhos', async () => {
    const response = await get(
      ID,
      deps(async () => LINK),
    );
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=86400',
    );
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(html).toContain(
      '<meta property="og:title" content="Silvie &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;co&quot;">',
    );
    expect(html).toContain(
      `<meta property="og:image" content="https://proj.supabase.co/storage/v1/object/public/share-previews/00000000-0000-4000-8000-000000000001/${ID}.jpg?v=2026-11-24T12%3A00%3A00%2B00%3A00">`,
    );
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain(`<meta property="og:url" content="https://archivist.example/s/${ID}">`);
    expect(html).toContain(
      '<meta http-equiv="refresh" content="0; url=https://archivist.example/#/share/GADB1%3BSilvie%2520%253Cx%253E%3BSTANDARD%3BMabcdefghij1">',
    );
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).not.toContain('<script>');
  });

  it('sem imagem: cartão simples', async () => {
    const html = await (
      await get(
        ID,
        deps(async () => ({ ...LINK, imagePath: null })),
      )
    ).text();
    expect(html).toContain('<meta name="twitter:card" content="summary">');
    expect(html).not.toContain('og:image');
  });

  it('inexistente ou revogado: 404 simples, sem dizer se já existiu', async () => {
    const response = await get(
      ID,
      deps(async () => null),
    );
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('Link not found');
  });

  it('id malformado: 404 sem consultar o banco', async () => {
    let calls = 0;
    const d = deps(async () => {
      calls++;
      return LINK;
    });
    for (const id of ['', 'curto', 'abcDEF12345', "abc'DEF123", '../etc/pwd']) {
      expect((await get(id, d)).status).toBe(404);
    }
    expect(calls).toBe(0);
  });

  it('erro do Supabase ou sem configuração: 503 sem quebrar e sem cache', async () => {
    const errors: unknown[] = [];
    const failing = {
      ...deps(async () => Promise.reject(new Error('boom'))),
      logger: { error: (...a: unknown[]) => errors.push(a) },
    };
    const response = await get(ID, failing);
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(errors).toHaveLength(1);
    expect((await get(ID, deps(null))).status).toBe(503);
  });
});

describe('leitor do Supabase', () => {
  it('chama rpc/get_shared_link com a chave publicável e converte a linha', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const read = createSupabaseLinkReader({
      url: 'https://proj.supabase.co/',
      publishableKey: 'sb_publishable_x',
      fetch: async (url, init) => {
        calls.push({ url, init });
        return Response.json([
          { code: 'C', title: 'T', description: 'D', image_path: 'u/i.jpg', updated_at: 'X' },
        ]);
      },
    });
    expect(await read(ID)).toEqual({
      code: 'C',
      title: 'T',
      description: 'D',
      imagePath: 'u/i.jpg',
      updatedAt: 'X',
    });
    expect(calls[0]!.url).toBe('https://proj.supabase.co/rest/v1/rpc/get_shared_link');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ p_id: ID });
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers['apikey']).toBe('sb_publishable_x');
    expect(headers['authorization']).toBeUndefined();
  });

  it('sem linha: null; erro HTTP: lança', async () => {
    const empty = createSupabaseLinkReader({
      url: 'https://p.supabase.co',
      publishableKey: 'k',
      fetch: async () => Response.json([]),
    });
    expect(await empty(ID)).toBeNull();
    const broken = createSupabaseLinkReader({
      url: 'https://p.supabase.co',
      publishableKey: 'k',
      fetch: async () => new Response('x', { status: 500 }),
    });
    await expect(broken(ID)).rejects.toThrow();
  });

  it('configuração pelas variáveis de ambiente (aceita os nomes VITE_)', () => {
    expect(loadSharePageDeps({}).getLink).toBeNull();
    const d = loadSharePageDeps({
      VITE_SUPABASE_URL: 'https://p.supabase.co/',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'k',
    });
    expect(d.getLink).not.toBeNull();
    expect(d.imageBase).toBe('https://p.supabase.co/storage/v1/object/public/share-previews/');
  });
});

describe('página /s/:id não confia no banco (spec 10)', () => {
  const html = async (link: Partial<SharedLink>) => {
    const response = await get(
      ID,
      deps(async () => ({ ...LINK, ...link })),
    );
    return { status: response.status, text: await response.text() };
  };

  it('título e descrição recusados pelo filtro de nomes viram os neutros', async () => {
    const { status, text } = await html({
      title: 'Deck do motherfucker',
      description: 'f.u.c.k · Standard',
    });
    expect(status).toBe(200);
    expect(text).toContain(`<meta property="og:title" content="${NEUTRAL_TITLE}">`);
    expect(text).toContain('<meta property="og:description" content="">');
    expect(text).toContain(`<title>${NEUTRAL_TITLE} · Archivist</title>`);
    expect(text).not.toMatch(/fuck|f\.u\.c\.k/i);
  });

  it.each([
    ['com ..', `00000000-0000-4000-8000-000000000001/../outra/${ID}.jpg`],
    ['de outro link', '00000000-0000-4000-8000-000000000001/zzzzzzzzzz.jpg'],
    ['fora do padrão', `qualquer/${ID}.jpg`],
    ['com consulta', `00000000-0000-4000-8000-000000000001/${ID}.jpg?x=1`],
    ['outra extensão', `00000000-0000-4000-8000-000000000001/${ID}.png`],
  ])('image_path %s: sem og:image', async (_, imagePath) => {
    const { status, text } = await html({ imagePath });
    expect(status).toBe(200);
    expect(text).not.toContain('og:image');
    expect(text).toContain('<meta name="twitter:card" content="summary">');
  });

  it('código que não é GADB1: 404, sem redirecionar', async () => {
    const { status, text } = await html({ code: 'javascript:alert(1)' });
    expect(status).toBe(404);
    expect(text).not.toContain('http-equiv="refresh"');
  });

  it('safeImagePath aceita só o caminho do próprio link', () => {
    const ok = `00000000-0000-4000-8000-000000000001/${ID}.jpg`;
    expect(safeImagePath(ok, ID)).toBe(ok);
    expect(safeImagePath(ok, 'outroId123')).toBeNull();
    expect(safeImagePath(null, ID)).toBeNull();
  });
});
