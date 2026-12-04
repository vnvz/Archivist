import { describe, expect, it } from 'bun:test';
import { parseRoute, routeHref } from '../src/routing';

describe('rota de impressão de proxies (#/print)', () => {
  it('deck salvo: ida e volta', () => {
    const route = parseRoute('#/print/3f2a-uuid');
    expect(route).toEqual({ name: 'print', source: { kind: 'deck', id: '3f2a-uuid' } });
    expect(routeHref(route)).toBe('#/print/3f2a-uuid');
  });

  it('deck compartilhado: o código pode ter "/" e ";" codificados', () => {
    const code = 'GADB1;Meu deck;STANDARD;a/b';
    const href = routeHref({ name: 'print', source: { kind: 'share', code } });
    expect(href).toBe(`#/print/share/${encodeURIComponent(code)}`);
    expect(parseRoute(href)).toEqual({ name: 'print', source: { kind: 'share', code } });
  });

  it('código corrompido não quebra: código vazio (a tela explica)', () => {
    expect(parseRoute('#/print/share/%E0%A4%A')).toEqual({
      name: 'print',
      source: { kind: 'share', code: '' },
    });
  });
});

describe('rotas de tierlists', () => {
  it('lista, editor e compartilhada: ida e volta', () => {
    expect(parseRoute('#/tierlists')).toEqual({ name: 'tierlists' });
    expect(parseRoute('#/tierlists/abc-1')).toEqual({ name: 'tierlist', id: 'abc-1' });
    const code = 'GATL1;Top%20Champions;h;Tff7f7fS:abcdefghij';
    const href = routeHref({ name: 'tierlist-share', code });
    expect(parseRoute(href)).toEqual({ name: 'tierlist-share', code });
    expect(routeHref(parseRoute('#/tierlists/abc-1'))).toBe('#/tierlists/abc-1');
  });
});

describe('rotas de torneios', () => {
  it('lista e editor: ida e volta; endereço malformado volta para a lista', () => {
    expect(parseRoute('#/tournaments')).toEqual({ name: 'tournaments' });
    expect(parseRoute('#/tournaments/abc-1')).toEqual({ name: 'tournament', id: 'abc-1' });
    expect(routeHref({ name: 'tournament', id: 'abc-1' })).toBe('#/tournaments/abc-1');
    expect(parseRoute('#/tournaments/%E0%A4%A')).toEqual({ name: 'tournaments' });
    expect(parseRoute('#/metagame')).toEqual({ name: 'metagame' });
    expect(routeHref({ name: 'metagame' })).toBe('#/metagame');
    expect(parseRoute('#/binders')).toEqual({ name: 'binders' });
    expect(parseRoute('#/binders/b%201')).toEqual({ name: 'binder', id: 'b 1' });
    expect(routeHref({ name: 'binders' })).toBe('#/binders');
    expect(routeHref({ name: 'binder', id: 'b 1' })).toBe('#/binders/b%201');
    expect(parseRoute('#/binders/%E0%A4%A')).toEqual({ name: 'binders' });
  });
});
