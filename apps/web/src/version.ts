/**
 * Versão do site, no formato `maior.geral.hotfix` (regra em CHANGELOG.md):
 * - maior: atualização grande (uma fase nova do ROADMAP);
 * - geral: melhorias e correções gerais;
 * - hotfix: correção pontual e urgente.
 *
 * A fonte única é o campo `version` de `apps/web/package.json`, injetado pelo
 * Vite (`__APP_RELEASE__`). Fora do Vite, como nos testes, vale `dev`.
 */
export function appRelease(): string {
  return typeof __APP_RELEASE__ === 'string' ? __APP_RELEASE__ : 'dev';
}

/** Commit do build (curto, informado pela Vercel); `dev` localmente e nos testes. */
export function appBuild(): string {
  return typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
}

/** Versão completa, para o contexto técnico dos relatos: `3.2.0 (abc1234)`. */
export function appVersionLabel(release = appRelease(), build = appBuild()): string {
  return release === 'dev' ? build : `${release} (${build})`;
}

/** `maior.geral.hotfix`, só dígitos, sem zeros à esquerda. */
export const RELEASE_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
