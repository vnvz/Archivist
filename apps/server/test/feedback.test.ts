import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { FEEDBACK_BODY_MAX_BYTES, type FeedbackReport } from '@ga-deckbuilder/core';
import { createApp, type CatalogProvider } from '../src/app';
import { loadFeedbackDeps } from '../src/feedback/config';
import {
  createResendNotifier,
  createSupabaseFeedbackStore,
  feedbackEmailText,
} from '../src/feedback/destinations';
import {
  clientIp,
  handleFeedback,
  hashOrigin,
  type FeedbackDeps,
  type FeedbackNotifier,
  type FeedbackStore,
  type SubmitOutcome,
} from '../src/feedback/handler';

const SALT = 'sal-de-teste-0123456789';
const VALID = { kind: 'bug', message: 'The export button does nothing on Safari.' };

/** Destino em memória: guarda o que recebeu e aplica um limite simples por origem. */
function memoryStore(limit = 5) {
  const saved: { report: FeedbackReport; origin: string }[] = [];
  const counts = new Map<string, number>();
  const store: FeedbackStore = {
    async submit(report, origin): Promise<SubmitOutcome> {
      const count = (counts.get(origin) ?? 0) + 1;
      counts.set(origin, count);
      if (count > limit) return 'rate-limited';
      saved.push({ report, origin });
      return 'ok';
    },
  };
  return { store, saved };
}

function memoryNotifier(fail = false) {
  const sent: FeedbackReport[] = [];
  const notifier: FeedbackNotifier = {
    async notify(report) {
      if (fail) throw new Error('smtp fora');
      sent.push(report);
    },
  };
  return { notifier, sent };
}

const silent = { error: () => undefined, warn: () => undefined };

function deps(overrides: Partial<FeedbackDeps> = {}): FeedbackDeps {
  return {
    store: memoryStore().store,
    notifier: null,
    originSalt: SALT,
    logger: silent,
    ...overrides,
  };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.7', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('handleFeedback', () => {
  // Como na função da Vercel: o IP vem dos cabeçalhos que a plataforma define.
  let savedVercel: string | undefined;
  beforeAll(() => {
    savedVercel = process.env['VERCEL'];
    process.env['VERCEL'] = '1';
  });
  afterAll(() => {
    if (savedVercel === undefined) delete process.env['VERCEL'];
    else process.env['VERCEL'] = savedVercel;
  });
  it('grava um relato válido e responde 201', async () => {
    const { store, saved } = memoryStore();
    const res = await handleFeedback(post({ ...VALID, email: 'a@b.com' }), deps({ store }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(saved).toHaveLength(1);
    expect(saved[0]?.report).toEqual({
      kind: 'bug',
      message: VALID.message,
      email: 'a@b.com',
      context: null,
      deckCode: null,
    });
    // A origem é o HMAC do IP, nunca o IP.
    expect(saved[0]?.origin).toBe(await hashOrigin('203.0.113.7', SALT));
    expect(saved[0]?.origin).toMatch(/^[0-9a-f]{64}$/);
  });

  it('erro de validação: 400 com os campos, sem gravar', async () => {
    const { store, saved } = memoryStore();
    const res = await handleFeedback(
      post({ kind: 'bug', message: 'curto', email: 'x' }),
      deps({ store }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid',
      fields: [
        { field: 'message', code: 'too-short' },
        { field: 'email', code: 'invalid' },
      ],
    });
    expect(saved).toHaveLength(0);
  });

  it('JSON malformado, tipo de conteúdo errado e método errado', async () => {
    expect((await handleFeedback(post('{nope'), deps())).status).toBe(400);
    expect(
      (await handleFeedback(post(VALID, { 'content-type': 'text/plain' }), deps())).status,
    ).toBe(415);
    const get = new Request('http://localhost/api/feedback');
    const res = await handleFeedback(get, deps());
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
  });

  it('corpo grande demais: 413, sem ler o resto', async () => {
    const big = { ...VALID, message: 'a'.repeat(FEEDBACK_BODY_MAX_BYTES) };
    expect((await handleFeedback(post(big), deps())).status).toBe(413);
  });

  it('campo-armadilha preenchido: finge sucesso e não grava', async () => {
    const { store, saved } = memoryStore();
    const res = await handleFeedback(post({ ...VALID, website: 'spam' }), deps({ store }));
    expect(res.status).toBe(201);
    expect(saved).toHaveLength(0);
  });

  it('limite de envios: 429 com Retry-After; outra origem continua passando', async () => {
    const { store, saved } = memoryStore(2);
    const d = deps({ store });
    expect((await handleFeedback(post(VALID), d)).status).toBe(201);
    expect((await handleFeedback(post(VALID), d)).status).toBe(201);
    const limited = await handleFeedback(post(VALID), d);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: 'rate-limited' });
    expect(limited.headers.get('retry-after')).toBe('3600');
    const other = await handleFeedback(post(VALID, { 'x-real-ip': '198.51.100.1' }), d);
    expect(other.status).toBe(201);
    expect(saved).toHaveLength(3);
  });

  it('falha no destino: 503, sem vazar detalhes', async () => {
    const errors: string[] = [];
    const store: FeedbackStore = {
      submit: () => Promise.reject(new Error('connection refused (segredo interno)')),
    };
    const res = await handleFeedback(
      post(VALID),
      deps({ store, logger: { error: (m: string) => errors.push(m), warn: () => undefined } }),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'unavailable' });
    expect(errors[0]).toContain('connection refused');
  });

  it('destino não configurado: 503', async () => {
    expect((await handleFeedback(post(VALID), deps({ store: null }))).status).toBe(503);
  });

  it('todos os tipos: grava e avisa por e-mail', async () => {
    const { store, saved } = memoryStore(10);
    const { notifier, sent } = memoryNotifier();
    const d = deps({ store, notifier });
    for (const kind of ['bug', 'suggestion', 'other', 'security']) {
      expect((await handleFeedback(post({ ...VALID, kind }), d)).status).toBe(201);
    }
    expect(saved.map((r) => r.report.kind)).toEqual(['bug', 'suggestion', 'other', 'security']);
    expect(sent.map((r) => r.kind)).toEqual(['bug', 'suggestion', 'other', 'security']);
  });

  it('sem e-mail configurado: só grava', async () => {
    const { store, saved } = memoryStore();
    expect((await handleFeedback(post(VALID), deps({ store, notifier: null }))).status).toBe(201);
    expect(saved).toHaveLength(1);
  });

  it('nada é enviado por e-mail quando a gravação falha ou o limite barra', async () => {
    const { notifier, sent } = memoryNotifier();
    const failing: FeedbackStore = { submit: () => Promise.reject(new Error('x')) };
    await handleFeedback(post(VALID), deps({ store: failing, notifier }));
    await handleFeedback(post(VALID), deps({ store: memoryStore(0).store, notifier }));
    expect(sent).toHaveLength(0);
  });

  it('segurança com e-mail fora do ar: o relato já gravado responde 201', async () => {
    const { store, saved } = memoryStore();
    const warnings: string[] = [];
    const res = await handleFeedback(
      post({ ...VALID, kind: 'security' }),
      deps({
        store,
        notifier: memoryNotifier(true).notifier,
        logger: { error: () => undefined, warn: (m: string) => warnings.push(m) },
      }),
    );
    expect(res.status).toBe(201);
    expect(saved).toHaveLength(1);
    expect(warnings).toHaveLength(1);
  });
});

describe('clientIp', () => {
  const req = (headers: Record<string, string>) => new Request('http://x/', { headers });
  it('prefere o IP da conexão; atrás da Vercel, x-real-ip e depois o primeiro do x-forwarded-for', () => {
    expect(clientIp(req({ 'x-real-ip': '1.1.1.1' }), '9.9.9.9', true)).toBe('9.9.9.9');
    expect(
      clientIp(req({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }), null, true),
    ).toBe('1.1.1.1');
    expect(clientIp(req({ 'x-forwarded-for': ' 2.2.2.2 , 3.3.3.3' }), null, true)).toBe('2.2.2.2');
    expect(clientIp(req({}), null, true)).toBe('unknown');
  });

  it('fora da Vercel, cabeçalhos de proxy forjados são ignorados (spec 10, F11)', () => {
    const forged = req({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' });
    expect(clientIp(forged, null, false)).toBe('unknown');
    expect(clientIp(forged, '9.9.9.9', false)).toBe('9.9.9.9');
    // Padrão: só confia quando a variável VERCEL da plataforma está definida.
    const saved = process.env['VERCEL'];
    delete process.env['VERCEL'];
    try {
      expect(clientIp(forged)).toBe('unknown');
      process.env['VERCEL'] = '1';
      expect(clientIp(forged)).toBe('1.1.1.1');
    } finally {
      if (saved === undefined) delete process.env['VERCEL'];
      else process.env['VERCEL'] = saved;
    }
  });
});

describe('POST /api/feedback no Elysia', () => {
  const catalog = {} as CatalogProvider;

  it('usa o handler, com o IP da conexão', async () => {
    const { store, saved } = memoryStore();
    const app = createApp(catalog, {
      feedback: deps({ store }),
      ipOf: () => '192.0.2.10',
    });
    const res = await app.handle(post(VALID));
    expect(res.status).toBe(201);
    expect(saved[0]?.origin).toBe(await hashOrigin('192.0.2.10', SALT));
  });

  it('sem configuração: 503', async () => {
    const res = await createApp(catalog).handle(post(VALID));
    expect(res.status).toBe(503);
  });
});

describe('createSupabaseFeedbackStore', () => {
  const report: FeedbackReport = {
    kind: 'bug',
    message: VALID.message,
    email: null,
    context: { locale: 'en' },
    deckCode: null,
  };

  function fakeFetch(response: Response) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return response;
    };
    return { fetch, calls };
  }

  it('chama submit_feedback com a chave secreta só no apikey (chaves novas)', async () => {
    const { fetch, calls } = fakeFetch(Response.json('ok'));
    const store = createSupabaseFeedbackStore({
      url: 'https://abc.supabase.co/rest/v1/',
      secretKey: 'sb_secret_xyz',
      fetch,
    });
    expect(await store.submit(report, 'f'.repeat(64))).toBe('ok');
    expect(calls[0]?.url).toBe('https://abc.supabase.co/rest/v1/rpc/submit_feedback');
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers['apikey']).toBe('sb_secret_xyz');
    expect(headers['authorization']).toBeUndefined();
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      p_kind: 'bug',
      p_message: VALID.message,
      p_email: null,
      p_context: { locale: 'en' },
      p_deck_code: null,
      p_origin: 'f'.repeat(64),
    });
  });

  it('chave service_role antiga (JWT) também vai no Authorization', async () => {
    const { fetch, calls } = fakeFetch(Response.json('ok'));
    const store = createSupabaseFeedbackStore({
      url: 'https://abc.supabase.co',
      secretKey: 'eyJ.jwt',
      fetch,
    });
    await store.submit(report, 'a'.repeat(64));
    expect((calls[0]?.init.headers as Record<string, string>)['authorization']).toBe(
      'Bearer eyJ.jwt',
    );
  });

  it('rate_limited e erros HTTP', async () => {
    const limited = createSupabaseFeedbackStore({
      url: 'https://abc.supabase.co',
      secretKey: 'sb_secret_x',
      fetch: fakeFetch(Response.json('rate_limited')).fetch,
    });
    expect(await limited.submit(report, 'a'.repeat(64))).toBe('rate-limited');

    const broken = createSupabaseFeedbackStore({
      url: 'https://abc.supabase.co',
      secretKey: 'sb_secret_x',
      fetch: fakeFetch(new Response('boom', { status: 500 })).fetch,
    });
    expect(broken.submit(report, 'a'.repeat(64))).rejects.toThrow('500');

    const weird = createSupabaseFeedbackStore({
      url: 'https://abc.supabase.co',
      secretKey: 'sb_secret_x',
      fetch: fakeFetch(Response.json({ surprise: true })).fetch,
    });
    expect(weird.submit(report, 'a'.repeat(64))).rejects.toThrow('inesperada');
  });
});

describe('createResendNotifier', () => {
  it('envia texto puro para o destinatário configurado, com resposta para quem relatou', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const notifier = createResendNotifier({
      apiKey: 're_test',
      to: 'dono@exemplo.com',
      from: 'Archivist <onboarding@resend.dev>',
      fetch: async (url, init) => {
        calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return Response.json({ id: '1' });
      },
    });
    await notifier.notify({
      kind: 'security',
      message: 'Consigo ler <b>decks</b> de outra conta\nPassos: …',
      email: 'pessoa@exemplo.com',
      context: null,
      deckCode: null,
    });
    expect(calls[0]?.url).toBe('https://api.resend.com/emails');
    expect(calls[0]?.body['to']).toEqual(['dono@exemplo.com']);
    expect(calls[0]?.body['reply_to']).toBe('pessoa@exemplo.com');
    expect(calls[0]?.body['html']).toBeUndefined();
    expect(String(calls[0]?.body['subject'])).toBe(
      '[Archivist] Segurança: Consigo ler <b>decks</b> de outra conta',
    );
  });

  it('o assunto diz o tipo do relato', async () => {
    const subjects: string[] = [];
    const notifier = createResendNotifier({
      apiKey: 're_test',
      to: 'dono@exemplo.com',
      from: 'x@y.com',
      fetch: async (_url, init) => {
        subjects.push(String((JSON.parse(String(init.body)) as { subject: string }).subject));
        return Response.json({ id: '1' });
      },
    });
    for (const kind of ['bug', 'suggestion', 'other'] as const) {
      await notifier.notify({
        kind,
        message: 'Texto do relato',
        email: null,
        context: null,
        deckCode: null,
      });
    }
    expect(subjects).toEqual([
      '[Archivist] Erro: Texto do relato',
      '[Archivist] Sugestão: Texto do relato',
      '[Archivist] Outro: Texto do relato',
    ]);
  });

  it('erro HTTP vira exceção', async () => {
    const notifier = createResendNotifier({
      apiKey: 're_test',
      to: 'a@b.com',
      from: 'x@y.com',
      fetch: async () => new Response('forbidden', { status: 403 }),
    });
    expect(
      notifier.notify({
        kind: 'security',
        message: 'x'.repeat(20),
        email: null,
        context: null,
        deckCode: null,
      }),
    ).rejects.toThrow('403');
  });

  it('o texto do e-mail inclui contexto e deck só quando presentes', () => {
    const text = feedbackEmailText({
      kind: 'security',
      message: 'mensagem',
      email: null,
      context: { route: '#/decks/:id' },
      deckCode: 'GADB1;x',
    });
    expect(text).toContain('Contato: (não informado)');
    expect(text).toContain('route: #/decks/:id');
    expect(text).toContain('GADB1;x');
  });
});

describe('loadFeedbackDeps', () => {
  it('sem variáveis: sem destino nem e-mail', () => {
    const d = loadFeedbackDeps({});
    expect(d.store).toBeNull();
    expect(d.notifier).toBeNull();
  });

  it('com as três obrigatórias: destino; com Resend: e-mail', () => {
    const d = loadFeedbackDeps({
      SUPABASE_URL: 'https://abc.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_x',
      FEEDBACK_ORIGIN_SALT: SALT,
      RESEND_API_KEY: 're_x',
      FEEDBACK_EMAIL: 'dono@exemplo.com',
    });
    expect(d.store).not.toBeNull();
    expect(d.notifier).not.toBeNull();
  });

  it('aceita o nome antigo FEEDBACK_SECURITY_EMAIL', () => {
    const d = loadFeedbackDeps({
      RESEND_API_KEY: 're_x',
      FEEDBACK_SECURITY_EMAIL: 'dono@exemplo.com',
    });
    expect(d.notifier).not.toBeNull();
  });

  it('sal curto demais é recusado', () => {
    expect(() => loadFeedbackDeps({ FEEDBACK_ORIGIN_SALT: 'curto' })).toThrow('16');
  });
});
