/**
 * Versão do site, `x.y.z` (regra completa em CHANGELOG.md):
 * - beta (`0.y.z`, até o domínio próprio): `y` = atualização grande (fase nova
 *   do ROADMAP); `z` = melhorias, correções gerais e hotfixes;
 * - a partir da 1.0.0 (domínio próprio): `maior.geral.hotfix`.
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

/** Versão completa, para o contexto técnico dos relatos: `0.4.5 (abc1234)`. */
export function appVersionLabel(release = appRelease(), build = appBuild()): string {
  return release === 'dev' ? build : `${release} (${build})`;
}

/** `x.y.z` (beta `0.y.z`; ver CHANGELOG.md), só dígitos, sem zeros à esquerda. */
export const RELEASE_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
