/**
 * Crédito do lead dev (fonte única do nome e do link). O papel ("Lead dev") é texto
 * traduzível e fica nos dicionários (`app.footerCredit`). Páginas estáticas e Markdown
 * repetem o nome à mão; `test/credits.test.ts` confere que continuam iguais.
 */
export const CREDITS = {
  name: 'maintainer',
  platform: 'Omnidex',
  /** Perfil no Omnidex; com `null`, o rodapé mostra o nome como texto simples. */
  profileUrl: null as string | null,
} as const;
