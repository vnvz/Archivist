import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CREDITS } from '../src/credits';
import { en } from '../src/i18n/en';
import { ptBR } from '../src/i18n/pt-BR';

const WEB = join(import.meta.dir, '..');
const ROOT = join(WEB, '..', '..');
const read = (...parts: string[]) => readFileSync(join(...parts), 'utf8');

describe('créditos do lead dev', () => {
  it('o nome é não vazio e sem espaços nas pontas', () => {
    expect(CREDITS.name.length).toBeGreaterThan(0);
    expect(CREDITS.name.trim()).toBe(CREDITS.name);
  });

  it('páginas legais, metadados e docs trazem o mesmo nome', () => {
    for (const file of [
      [WEB, 'public', 'privacy.html'],
      [WEB, 'public', 'terms.html'],
      [WEB, 'index.html'],
      [ROOT, 'README.md'],
      [ROOT, 'SECURITY.md'],
      [ROOT, 'LICENSE'],
    ]) {
      expect(read(...file)).toContain(CREDITS.name);
    }
    expect(read(WEB, 'index.html')).toContain(`<meta name="author" content="${CREDITS.name}" />`);
  });

  it('os package.json têm author igual ao nome', () => {
    for (const dir of [WEB, ROOT]) {
      const pkg = JSON.parse(read(dir, 'package.json')) as { author?: string };
      expect(pkg.author).toBe(CREDITS.name);
    }
  });

  it('o link do perfil, se houver, é https', () => {
    if (CREDITS.profileUrl !== null) expect(CREDITS.profileUrl).toStartWith('https://');
  });

  it('o rótulo existe nos dois idiomas', () => {
    expect(en.app.footerCredit.length).toBeGreaterThan(0);
    expect(ptBR.app.footerCredit.length).toBeGreaterThan(0);
    expect(ptBR.app.footerCreditProfile(CREDITS.name, CREDITS.platform)).toContain(CREDITS.name);
  });
});
