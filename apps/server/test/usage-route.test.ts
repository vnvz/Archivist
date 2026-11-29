import { describe, expect, it } from 'bun:test';
import { createApp, type CatalogProvider } from '../src/app';
import type { UsageBatch, UsageStore } from '../src/usage/handler';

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

describe('rota POST /api/usage', () => {
  const post = (app: ReturnType<typeof createApp>, body: string) =>
    app.handle(
      new Request('http://localhost/api/usage', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      }),
    );
  const valid = JSON.stringify({ events: [{ event: 'page_view', dim: 'catalog' }] });

  it('sem destino configurado responde 503 (nada é gravado)', async () => {
    expect((await post(createApp(noCatalog), valid)).status).toBe(503);
  });

  it('com destino: 204 e o lote chega ao destino com o IP só como código', async () => {
    const batches: UsageBatch[] = [];
    const store: UsageStore = {
      record: (batch) => {
        batches.push(batch);
        return Promise.resolve('ok');
      },
    };
    const app = createApp(noCatalog, {
      usage: { store, salt: 'sal-de-teste-com-mais-de-16-caracteres' },
      ipOf: () => '203.0.113.7',
    });
    expect((await post(app, valid)).status).toBe(204);
    expect(batches[0]!.events).toEqual([{ event: 'page_view', dim: 'catalog' }]);
    expect(JSON.stringify(batches)).not.toContain('203.0.113.7');
  });
});
