/**
 * Configuração das contas (Supabase). Sem as duas variáveis de ambiente, o app
 * funciona como antes, só com armazenamento local, e não mostra o botão de
 * conta. As duas são públicas por natureza (vão no JavaScript do site): o
 * acesso aos dados é protegido pelas regras do banco (RLS), não pela chave.
 * Configuração: docs/ACCOUNTS.md.
 */
export interface AccountConfig {
  readonly url: string;
  readonly key: string;
}

function readConfig(): AccountConfig | null {
  // Aceita também o endereço da API REST (`…/rest/v1/`), que o painel mostra perto da chave:
  // o cliente precisa só da raiz do projeto.
  const url = (import.meta.env.VITE_SUPABASE_URL ?? '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/, '');
  const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  return url && key ? { url, key } : null;
}

export const accountConfig: AccountConfig | null = readConfig();

/** Provedores de login oferecidos (nomes do Supabase). */
export const PROVIDERS = ['google', 'discord'] as const;
export type Provider = (typeof PROVIDERS)[number];

/** Chave da sessão no `localStorage` (definida por nós para detectar sessão sem carregar o cliente). */
export const AUTH_STORAGE_KEY = 'archivist-auth';

/** Tela a reabrir depois do retorno do login (o retorno chega na raiz do site). */
export const RETURN_HASH_KEY = 'archivist-auth-return';
