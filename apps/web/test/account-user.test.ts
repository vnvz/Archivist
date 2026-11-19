import { describe, expect, it } from 'bun:test';
import { accountUserFrom, lastProvider } from '../src/account/user';

const base = {
  id: 'u1',
  email: 'ana@example.com',
  user_metadata: { full_name: 'Ana Teste' },
  app_metadata: { provider: 'google' },
};

describe('lastProvider', () => {
  it('usa a identidade do login mais recente, não a que criou a conta', () => {
    const user = {
      ...base,
      identities: [
        { provider: 'google', last_sign_in_at: '2026-11-18T10:00:00Z' },
        { provider: 'discord', last_sign_in_at: '2026-11-18T12:30:00Z' },
      ],
    };
    expect(lastProvider(user)).toBe('discord');
    expect(
      lastProvider({
        ...user,
        identities: [
          { provider: 'google', last_sign_in_at: '2026-11-19T08:00:00Z' },
          { provider: 'discord', last_sign_in_at: '2026-11-18T12:30:00Z' },
        ],
      }),
    ).toBe('google');
  });

  it('sem identidades, cai no provedor de criação', () => {
    expect(lastProvider(base)).toBe('google');
    expect(lastProvider({ ...base, app_metadata: {} })).toBe('');
  });
});

describe('accountUserFrom', () => {
  it('nome: nome completo, nome global do Discord, usuário ou início do e-mail', () => {
    expect(accountUserFrom(base).name).toBe('Ana Teste');
    expect(
      accountUserFrom({
        ...base,
        user_metadata: { custom_claims: { global_name: 'Aninha' }, user_name: 'ana_99' },
      }).name,
    ).toBe('Aninha');
    expect(accountUserFrom({ ...base, user_metadata: { user_name: 'ana_99' } }).name).toBe(
      'ana_99',
    );
    expect(accountUserFrom({ ...base, user_metadata: {} }).name).toBe('ana');
  });
});
