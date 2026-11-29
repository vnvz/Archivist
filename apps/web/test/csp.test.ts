import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { exactConnectSrc, headerCspFrom, injectConnectSrcMeta } from '../config/csp';

/** Spec 10 (F12): no build, `connect-src` ganha o host exato do projeto Supabase. */
const header = headerCspFrom(
  readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'),
);

describe('CSP com o host exato do Supabase', () => {
  it('troca o curinga do cabeçalho pelo host do projeto, mantendo o resto do connect-src', () => {
    const policy = exactConnectSrc(header, 'https://abcdefgh.supabase.co');
    expect(policy).toBe(
      header
        .split(';')
        .map((p) => p.trim())
        .find((p) => p.startsWith('connect-src '))!
        .replace('https://*.supabase.co', 'https://abcdefgh.supabase.co'),
    );
    expect(policy).toContain("'self'");
    expect(policy).not.toContain('*');
  });

  it('sem URL, com URL inválida ou fora do Supabase: nenhuma política extra', () => {
    expect(exactConnectSrc(header, undefined)).toBeNull();
    expect(exactConnectSrc(header, 'não é url')).toBeNull();
    expect(exactConnectSrc(header, 'http://abc.supabase.co')).toBeNull();
    expect(exactConnectSrc(header, 'https://evil.example')).toBeNull();
  });

  it('a meta entra logo depois do charset, antes de qualquer script', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const out = injectConnectSrcMeta(html, "connect-src 'self' https://x.supabase.co");
    const meta = out.indexOf('http-equiv="Content-Security-Policy"');
    expect(meta).toBeGreaterThan(out.indexOf('<meta charset'));
    expect(meta).toBeLessThan(out.indexOf('<script'));
  });
});
