import { describe, expect, it } from 'bun:test';
import {
  adoptConsentRequest,
  clearConsentRequest,
  isTrustedRedirect,
  pendingConsentRequest,
  redirectHost,
} from '../src/features/connect/consent-request';
import { parseRoute, routeHref } from '../src/routing';

const ID = '0b6c1f9e-3a4d-4c1b-9f6e-2d8a7c5b4e3f';

function adopt(pathname: string, search: string) {
  const replaced: string[] = [];
  adoptConsentRequest(
    { pathname, search },
    {
      replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => {
        replaced.push(String(url));
      },
    },
  );
  return replaced;
}

describe('pedido de conexão (/oauth/consent → #/connect)', () => {
  it('guarda o código e troca o endereço pela tela de consentimento', () => {
    clearConsentRequest();
    expect(adopt('/oauth/consent', `?authorization_id=${ID}`)).toEqual(['/#/connect']);
    expect(pendingConsentRequest()).toBe(ID);
    clearConsentRequest();
    expect(pendingConsentRequest()).toBeNull();
  });

  it('código malformado é ignorado; outras páginas não mudam', () => {
    clearConsentRequest();
    expect(adopt('/oauth/consent', '?authorization_id=<script>')).toEqual(['/#/connect']);
    expect(pendingConsentRequest()).toBeNull();
    expect(adopt('/', `?authorization_id=${ID}`)).toEqual([]);
    expect(pendingConsentRequest()).toBeNull();
  });

  it('rota #/connect: ida e volta', () => {
    expect(parseRoute('#/connect')).toEqual({ name: 'connect' });
    expect(routeHref({ name: 'connect' })).toBe('#/connect');
  });
});

describe('retornos aceitos para o app conectado', () => {
  it('Claude (web e apps) e o próprio computador', () => {
    expect(isTrustedRedirect('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isTrustedRedirect('https://claude.com/api/mcp/auth_callback')).toBe(true);
    expect(isTrustedRedirect('http://localhost:33418/callback')).toBe(true);
    expect(isTrustedRedirect('http://127.0.0.1:5000/callback')).toBe(true);
  });

  it('recusa outros sites, imitações e esquemas estranhos', () => {
    for (const uri of [
      'https://evil.example/callback',
      'https://claude.ai.evil.example/cb',
      'https://evilclaude.ai/cb',
      'http://claude.ai/api/mcp/auth_callback',
      'https://user:pass@claude.ai/cb',
      'https://localhost/cb',
      'javascript:alert(1)',
      'cursor://anysphere.cursor-retrieval/oauth',
      'not a url',
    ]) {
      expect(isTrustedRedirect(uri)).toBe(false);
    }
  });

  it('mostra só o host do retorno', () => {
    expect(redirectHost('https://claude.ai/api/mcp/auth_callback?x=1')).toBe('claude.ai');
    expect(redirectHost('http://localhost:33418/callback')).toBe('localhost:33418');
  });
});
