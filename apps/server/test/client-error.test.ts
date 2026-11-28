import { describe, expect, it } from 'bun:test';
import { createApp, type CatalogProvider } from '../src/app';
import { CLIENT_ERROR_MAX_BYTES, parseClientError } from '../src/client-errors/report';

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
});
