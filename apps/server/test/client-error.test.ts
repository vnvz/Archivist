import { describe, expect, it } from 'bun:test';
import { createApp, type CatalogProvider } from '../src/app';
import {
  CLIENT_ERROR_MAX_BYTES,
  ClientErrorLimiter,
  handleClientError,
  parseClientError,
} from '../src/client-errors/report';

const noCatalog: CatalogProvider = {
  getMeta: () => null,
  getEncoded: () => null,
  status: () => ({
    ready: false,
    syncing: false,
    version: null,
    generatedAt: null,
    cardCount: 0,
    lastError: null,
  }),
};

const valid = {
  kind: 'error',
  message: "TypeError: Cannot read properties of undefined (reading 'id')",
  source: 'https://archivist-ga.vercel.app/assets/index-Cdj2mYic.js?v=1:12:3456',
  route: '#/decks/:id',
  version: '0.11.6',
  locale: 'pt-BR',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140',
};

describe('relatório de erro do navegador', () => {
  it('mantém só os campos técnicos, reduzidos', () => {
    expect(parseClientError({ ...valid, email: 'x@y.z', deck: { name: 'Meu deck' } })).toEqual({
      kind: 'error',
      message: valid.message,
      source: 'assets/index-Cdj2mYic.js:12:3456',
      route: '#/decks/:id',
      version: '0.11.6',
      locale: 'pt-BR',
      userAgent: valid.userAgent,
    });
  });

  it('rota com identificador ou texto livre vira "?"; mensagem sem quebras e cortada', () => {
    const report = parseClientError({
      ...valid,
      route: '#/share/GADB1;abc def',
      message: `linha 1\nlinha 2${'x'.repeat(500)}`,
    })!;
    expect(report.route).toBe('?');
    expect(report.message.includes('\n')).toBe(false);
    expect(report.message.length).toBe(300);
  });

  it('recusa o que não é relatório', () => {
    expect(parseClientError(null)).toBeNull();
    expect(parseClientError({ kind: 'outro', message: 'x' })).toBeNull();
    expect(parseClientError({ kind: 'error', message: '   ' })).toBeNull();
  });

  it('rota POST /api/client-error: 204 e uma linha de log; 400 e 413 nos inválidos', async () => {
    const lines: string[] = [];
    const app = createApp(noCatalog, { logClientError: (line) => lines.push(line) });
    const post = (body: string) =>
      app.handle(
        new Request('http://localhost/api/client-error', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        }),
      );
    expect((await post(JSON.stringify(valid))).status).toBe(204);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ type: 'client-error', route: '#/decks/:id' });
    expect((await post('não é json')).status).toBe(400);
    expect((await post('x'.repeat(CLIENT_ERROR_MAX_BYTES + 1))).status).toBe(413);
    expect(lines).toHaveLength(1);
  });

  it('exige content-type JSON (415)', async () => {
    const lines: string[] = [];
    const response = await handleClientError(
      new Request('http://x/api/client-error', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: JSON.stringify(valid),
      }),
      (line) => lines.push(line),
    );
    expect(response.status).toBe(415);
    expect(lines).toHaveLength(0);
  });

  it('limite de envios por origem e total, por janela de um minuto (429)', async () => {
    let now = 0;
    const limiter = new ClientErrorLimiter({ perOrigin: 2, total: 3, windowMs: 60_000 }, () => now);
    const lines: string[] = [];
    const send = (origin: string) =>
      handleClientError(
        new Request('http://x/api/client-error', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(valid),
        }),
        (line) => lines.push(line),
        { limiter, origin },
      ).then((r) => r.status);
    expect(await send('a')).toBe(204);
    expect(await send('a')).toBe(204);
    expect(await send('a')).toBe(429);
    expect(await send('b')).toBe(204);
    expect(await send('c')).toBe(429); // total da janela
    expect(lines).toHaveLength(3);
    now = 60_000;
    expect(await send('a')).toBe(204);
  });

  it('rota no Elysia aplica o limite pelo IP da conexão', async () => {
    const app = createApp(noCatalog, { logClientError: () => undefined, ipOf: () => '9.9.9.9' });
    const post = () =>
      app.handle(
        new Request('http://localhost/api/client-error', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': `1.1.1.${Math.random()}`,
          },
          body: JSON.stringify(valid),
        }),
      );
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await post()).status);
    expect(statuses.slice(0, 20).every((s) => s === 204)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});
