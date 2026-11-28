import { describe, expect, it } from 'bun:test';
import { buildReport } from '../src/errors/report-errors';

const context = {
  origin: 'https://archivist-ga.vercel.app',
  hash: '#/decks/3b69c651-3420-492a-882d-7eba2e41a3d6',
  locale: 'pt-BR',
  userAgent: 'Mozilla/5.0 Chrome/140',
};

describe('relatório de erro do navegador', () => {
  it('erro do site: rota sem o id do deck, arquivo e posição', () => {
    expect(
      buildReport(
        {
          kind: 'error',
          message: 'TypeError: x is undefined',
          filename: 'https://archivist-ga.vercel.app/assets/index-abc.js',
          line: 12,
          column: 34,
        },
        context,
      ),
    ).toMatchObject({
      kind: 'error',
      message: 'TypeError: x is undefined',
      source: 'https://archivist-ga.vercel.app/assets/index-abc.js:12:34',
      route: '#/decks/:id',
      locale: 'pt-BR',
    });
  });

  it('ignora erros de fora do site (extensões) e avisos inofensivos', () => {
    const base = { kind: 'error' as const, line: 1 };
    expect(
      buildReport({ ...base, message: 'boom', filename: 'chrome-extension://abc/x.js' }, context),
    ).toBeNull();
    expect(
      buildReport(
        {
          ...base,
          message: 'ResizeObserver loop completed with undelivered notifications.',
          filename: '',
        },
        context,
      ),
    ).toBeNull();
    expect(buildReport({ ...base, message: 'Script error.', filename: '' }, context)).toBeNull();
    expect(buildReport({ ...base, message: '  ', filename: '' }, context)).toBeNull();
  });

  it('promessa rejeitada (sem arquivo) também é relatada', () => {
    expect(
      buildReport({ kind: 'unhandledrejection', message: 'Error: falhou', filename: '' }, context),
    ).toMatchObject({ kind: 'unhandledrejection', source: '' });
  });
});
