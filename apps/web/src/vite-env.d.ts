/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * URL base do servidor do deckbuilder (ex.: `https://deckbuilder.exemplo.com`).
   * Vazio = mesma origem; em desenvolvimento o Vite encaminha `/api` ao servidor local.
   */
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
