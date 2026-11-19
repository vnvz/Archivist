/**
 * Dados da pessoa conectada, extraídos do usuário do Supabase Auth. Funções
 * puras (sem o cliente), testadas em `apps/web/test/account-user.test.ts`.
 */

/** Só os campos do usuário do Supabase que usamos (evita depender do tipo completo). */
export interface AuthUserLike {
  readonly id: string;
  readonly email?: string | undefined;
  readonly user_metadata: Record<string, unknown>;
  readonly app_metadata: Record<string, unknown>;
  readonly identities?:
    | readonly {
        readonly provider: string;
        readonly last_sign_in_at?: string | undefined;
      }[]
    | undefined;
}

export interface AccountUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /** Provedor do login mais recente (`google`, `discord`…). */
  readonly provider: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/**
 * Provedor usado no login mais recente. Uma conta pode ter Google e Discord
 * ligados (mesmo e-mail verificado); `app_metadata.provider` guarda só o
 * primeiro, então vale a identidade com o `last_sign_in_at` mais novo.
 */
export function lastProvider(user: AuthUserLike): string {
  let latest: { provider: string; at: string } | null = null;
  for (const identity of user.identities ?? []) {
    const at = identity.last_sign_in_at ?? '';
    if (!latest || at > latest.at) latest = { provider: identity.provider, at };
  }
  return latest?.provider ?? text(user.app_metadata['provider']);
}

export function accountUserFrom(user: AuthUserLike): AccountUser {
  const meta = user.user_metadata;
  const claims = meta['custom_claims'];
  const email = user.email ?? '';
  const name =
    text(meta['full_name']) ||
    text(meta['name']) ||
    text(
      claims && typeof claims === 'object'
        ? (claims as Record<string, unknown>)['global_name']
        : '',
    ) ||
    text(meta['user_name']) ||
    email.split('@')[0] ||
    '?';
  return { id: user.id, name, email, provider: lastProvider(user) };
}
