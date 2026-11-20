import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASE_PATTERN, appRelease, appVersionLabel } from '../src/version';

const pkg = JSON.parse(readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8')) as {
  version: string;
};
const changelog = readFileSync(join(import.meta.dir, '..', '..', '..', 'CHANGELOG.md'), 'utf8');

describe('versão do site', () => {
  it('o package.json traz uma versão maior.geral.hotfix', () => {
    expect(pkg.version).toMatch(RELEASE_PATTERN);
  });

  it('a versão atual tem entrada no CHANGELOG', () => {
    expect(changelog).toContain(`## ${pkg.version} `);
  });

  it('o padrão recusa formatos fora da regra', () => {
    for (const bad of ['3.2', '3.2.0.1', 'v3.2.0', '03.2.0', '3.2.0-beta']) {
      expect(bad).not.toMatch(RELEASE_PATTERN);
    }
  });

  it('fora do Vite vale dev', () => {
    expect(appRelease()).toBe('dev');
  });

  it('rótulo dos relatos junta versão e commit', () => {
    expect(appVersionLabel('3.2.0', 'abc1234')).toBe('3.2.0 (abc1234)');
    expect(appVersionLabel('dev', 'dev')).toBe('dev');
    expect(appVersionLabel('3.2.0', 'abc1234').length).toBeLessThanOrEqual(40);
  });
});
