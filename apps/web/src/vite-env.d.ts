/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * URL base do servidor do deckbuilder (ex.: `https://deckbuilder.exemplo.com`).
   * Vazio = mesma origem; em desenvolvimento o Vite encaminha `/api` ao servidor local.
   */
  readonly VITE_SERVER_URL?: string;
  /** URL do projeto Supabase (contas). Sem ela, o app funciona só com dados locais. */
  readonly VITE_SUPABASE_URL?: string;
  /** Chave pública (publishable/anon) do projeto Supabase. Ver docs/ACCOUNTS.md. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

/** Versão do build (commit curto na Vercel; 'dev' localmente). Definida em vite.config.ts. */
declare const __APP_VERSION__: string;

/** Versão do site (`x.y.z`; beta `0.y.z`), lida de apps/web/package.json. Ver CHANGELOG.md. */
declare const __APP_RELEASE__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
