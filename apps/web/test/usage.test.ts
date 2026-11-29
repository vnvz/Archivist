import { describe, expect, it } from 'bun:test';
import { isUsagePage, track, usageAllowed } from '../src/usage/usage';

describe('medição de uso no navegador', () => {
  it('só mede em produção e quando a pessoa não pediu privacidade', () => {
    const ok = { production: true, doNotTrack: null, globalPrivacyControl: undefined };
    expect(usageAllowed(ok)).toBe(true);
    expect(usageAllowed({ ...ok, production: false })).toBe(false);
    expect(usageAllowed({ ...ok, doNotTrack: '1' })).toBe(false);
    expect(usageAllowed({ ...ok, globalPrivacyControl: true })).toBe(false);
    expect(usageAllowed({ ...ok, doNotTrack: '0', globalPrivacyControl: false })).toBe(true);
  });

  it('telas contadas: as do app, nunca a administração nem o formulário', () => {
    expect(isUsagePage('decks')).toBe(true);
    expect(isUsagePage('tournament')).toBe(true);
    expect(isUsagePage('admin')).toBe(false);
    expect(isUsagePage('feedback')).toBe(false);
  });

  it('sem `startUsage` (desligada) `track` não faz nada nem lança erro', () => {
    expect(() => track('page_view', 'home')).not.toThrow();
  });
});
