import { describe, expect, it } from 'bun:test';
import { sendFeedback, type FeedbackPayload } from '../src/features/feedback/feedback-client';
import { collectFeedbackContext, routePattern } from '../src/features/feedback/feedback-context';
import {
  EMPTY_DRAFT,
  closeFeedback,
  openFeedback,
  peekFeedbackState,
  resetFeedbackDraft,
  updateFeedbackDraft,
} from '../src/features/feedback/feedback-store';
import { parseRoute } from '../src/routing';

const PAYLOAD: FeedbackPayload = {
  kind: 'bug',
  message: 'The export button does nothing.',
  email: null,
  context: null,
  deckCode: null,
  website: '',
};

function respond(response: Response | Error) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const doFetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (response instanceof Error) throw response;
    return response;
  }) as typeof fetch;
  return { doFetch, calls };
}

describe('sendFeedback', () => {
  it('envia JSON para /api/feedback e reconhece o sucesso', async () => {
    const { doFetch, calls } = respond(Response.json({ ok: true }, { status: 201 }));
    expect(await sendFeedback(PAYLOAD, 'https://api.exemplo.com', doFetch)).toEqual({
      status: 'sent',
    });
    expect(calls[0]?.url).toBe('https://api.exemplo.com/api/feedback');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(PAYLOAD);
  });

  it('traduz erros de validação, limite, indisponibilidade e rede', async () => {
    const invalid = respond(
      Response.json(
        { error: 'invalid', fields: [{ field: 'email', code: 'invalid' }] },
        { status: 400 },
      ),
    );
    expect(await sendFeedback(PAYLOAD, '', invalid.doFetch)).toEqual({
      status: 'invalid',
      errors: [{ field: 'email', code: 'invalid' }],
    });
    const limited = respond(Response.json({ error: 'rate-limited' }, { status: 429 }));
    expect(await sendFeedback(PAYLOAD, '', limited.doFetch)).toEqual({ status: 'rate-limited' });
    const down = respond(Response.json({ error: 'unavailable' }, { status: 503 }));
    expect(await sendFeedback(PAYLOAD, '', down.doFetch)).toEqual({ status: 'unavailable' });
    const html = respond(new Response('<html>', { status: 400 }));
    expect(await sendFeedback(PAYLOAD, '', html.doFetch)).toEqual({ status: 'unavailable' });
    const offline = respond(new TypeError('Failed to fetch'));
    expect(await sendFeedback(PAYLOAD, '', offline.doFetch)).toEqual({ status: 'network' });
  });
});

describe('contexto técnico', () => {
  it('reduz a rota ao padrão, sem ids nem o deck do link compartilhado', () => {
    expect(routePattern(parseRoute('#/decks/3f2a-uuid'))).toBe('#/decks/:id');
    expect(routePattern(parseRoute('#/wants/abc'))).toBe('#/wants/:id');
    expect(routePattern(parseRoute('#/import/abc'))).toBe('#/import/:id');
    expect(routePattern(parseRoute('#/print/3f2a-uuid'))).toBe('#/print/:id');
    expect(routePattern(parseRoute('#/print/share/GADB1%3Bx'))).toBe('#/print/share');
    expect(routePattern(parseRoute('#/share/GADB1;STANDARD;Meu%20deck;abc,4'))).toBe('#/share');
    expect(routePattern(parseRoute('#/feedback'))).toBe('#/feedback');
    expect(routePattern(parseRoute(''))).toBe('#/');
  });

  it('reúne só versão, rota, idioma, navegador e tela', () => {
    const context = collectFeedbackContext(parseRoute('#/decks/x'), 'pt-BR', {
      userAgent: 'Mozilla/5.0 Teste',
      width: 390,
      height: 844,
    });
    expect(context).toEqual({
      appVersion: 'dev',
      route: '#/decks/:id',
      locale: 'pt-BR',
      userAgent: 'Mozilla/5.0 Teste',
      viewport: '390×844',
    });
  });
});

describe('rascunho do formulário', () => {
  it('sobrevive a fechar; o tipo sugerido só vale para rascunho vazio', () => {
    resetFeedbackDraft();
    openFeedback('bug');
    updateFeedbackDraft({ kind: 'suggestion', message: 'Uma ideia boa demais' });
    closeFeedback();
    expect(peekFeedbackState().open).toBe(false);
    openFeedback('bug'); // atalho de erro não troca o tipo já escolhido
    expect(peekFeedbackState()).toEqual({
      open: true,
      draft: { ...EMPTY_DRAFT, kind: 'suggestion', message: 'Uma ideia boa demais' },
    });

    resetFeedbackDraft();
    closeFeedback();
    openFeedback('security');
    expect(peekFeedbackState().draft).toEqual({ ...EMPTY_DRAFT, kind: 'security' });
    closeFeedback();
  });
});
