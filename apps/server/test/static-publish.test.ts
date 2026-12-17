import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  isCatalogMeta,
  isCatalogSnapshot,
  toCatalogMeta,
  type CatalogSnapshot,
} from '@ga-deckbuilder/core';
import { STATIC_CATALOG_FILES, writeStaticCatalog } from '../src/catalog/static-files';
import { STATIC_PRICE_FILES } from '../src/prices/static-build';
import { loadVercelConfig, matchesSource } from '../src/vercel-config';
import { contentSecurityPolicy, SECURITY_HEADERS } from '../src/web';
import { makeSnapshot } from './helpers';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('writeStaticCatalog', () => {
  it('grava snapshot e meta legíveis pelo frontend', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ga-static-'));
    dirs.push(dir);
    const snapshot = makeSnapshot({ version: 'v9' });

    await writeStaticCatalog(snapshot, dir);

    const written: unknown = await Bun.file(join(dir, STATIC_CATALOG_FILES.snapshot)).json();
    const meta: unknown = await Bun.file(join(dir, STATIC_CATALOG_FILES.meta)).json();
    expect(isCatalogSnapshot(written)).toBe(true);
    expect(written).toEqual(snapshot);
    expect(isCatalogMeta(meta)).toBe(true);
    expect(meta).toEqual(toCatalogMeta(snapshot));
  });

  it('recusa snapshot inválido sem gravar nada', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ga-static-'));
    dirs.push(dir);
    const invalid = { ...makeSnapshot(), schemaVersion: -1 } as unknown as CatalogSnapshot;

    await expect(writeStaticCatalog(invalid, dir)).rejects.toThrow();
    expect(await Bun.file(join(dir, STATIC_CATALOG_FILES.snapshot)).exists()).toBe(false);
  });
});

describe('vercel.json', () => {
  const configPromise = loadVercelConfig(resolve(import.meta.dir, '../../../vercel.json'));

  const headersFor = async (pathname: string) => {
    const result = new Map<string, string>();
    for (const rule of (await configPromise).headers) {
      if (!matchesSource(rule.source, pathname)) continue;
      for (const { key, value } of rule.headers) result.set(key.toLowerCase(), value);
    }
    return result;
  };

  it('reescreve as rotas da API para os arquivos gerados', async () => {
    const { rewrites, outputDirectory } = await configPromise;
    expect(outputDirectory).toBe('apps/web/dist');
    expect(rewrites).toEqual([
      { source: '/api/catalog', destination: `/${STATIC_CATALOG_FILES.snapshot}` },
      { source: '/api/catalog/meta', destination: `/${STATIC_CATALOG_FILES.meta}` },
      { source: '/api/prices', destination: `/${STATIC_PRICE_FILES.snapshot}` },
      { source: '/api/prices/meta', destination: `/${STATIC_PRICE_FILES.meta}` },
      // Links curtos com prévia (spec 03): a função monta a página com as metatags.
      { source: '/s/:id', destination: '/api/share-page?id=:id' },
      // Conector MCP (docs/MCP.md): mensagens, metadados do recurso e tela de consentimento.
      { source: '/mcp', destination: '/api/mcp' },
      { source: '/.well-known/oauth-protected-resource/mcp', destination: '/api/mcp?metadata=1' },
      { source: '/.well-known/oauth-protected-resource', destination: '/api/mcp?metadata=1' },
      { source: '/oauth/consent', destination: '/index.html' },
    ]);
  });

  it('links curtos: função publicada, cache na CDN e noindex (regra depois da geral)', async () => {
    const config = (await configPromise) as unknown as {
      functions: Record<string, { includeFiles?: string }>;
    };
    expect(config.functions['api/share-page.ts']?.includeFiles).toContain('apps/server/src/share');
    const headers = await headersFor('/s/abcDEF1234');
    expect(headers.get('cache-control')).toBe('public, s-maxage=300, stale-while-revalidate=86400');
    expect(headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });

  it('conector MCP: função publicada com o core e a versão do site', async () => {
    const config = (await configPromise) as unknown as {
      functions: Record<string, { includeFiles?: string }>;
    };
    const include = config.functions['api/mcp.ts']?.includeFiles ?? '';
    expect(include).toContain('apps/server/src/mcp/**');
    expect(include).toContain('packages/core/src/**');
  });

  it('usa a mesma CSP e os mesmos cabeçalhos de segurança do servidor', async () => {
    const headers = await headersFor('/');
    expect(headers.get('content-security-policy')).toBe(contentSecurityPolicy(null));
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      expect(headers.get(key)).toBe(value);
    }
  });

  it('cache: assets imutáveis; página, catálogo e preços sempre revalidados', async () => {
    expect((await headersFor('/assets/index-abc.js')).get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );
    const paths = ['/', '/index.html', '/api/catalog', '/api/catalog/meta'];
    for (const path of [...paths, '/api/prices', '/api/prices/meta']) {
      expect((await headersFor(path)).get('cache-control')).toBe(
        'public, max-age=0, must-revalidate',
      );
    }
  });
});
