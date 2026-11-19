import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PHONE_DEVICE_QUERY,
  THEMES,
  THEME_COLORS,
  isTheme,
  nextTheme,
  resolveTheme,
} from '../src/ui/theme';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('resolveTheme', () => {
  const desktop = { prefersLight: false, isPhone: false };
  const phone = { prefersLight: false, isPhone: true };

  it('escolha salva vale em qualquer tela', () => {
    for (const theme of THEMES) {
      expect(resolveTheme(theme, desktop)).toBe(theme);
      expect(resolveTheme(theme, { prefersLight: true, isPhone: true })).toBe(theme);
    }
  });

  it('sem escolha: segue o sistema; no celular, o escuro padrão é o Midnight', () => {
    expect(resolveTheme(null, desktop)).toBe('dark');
    expect(resolveTheme(null, phone)).toBe('midnight');
    expect(resolveTheme(null, { prefersLight: true, isPhone: false })).toBe('light');
    expect(resolveTheme(null, { prefersLight: true, isPhone: true })).toBe('light');
  });
});

describe('nextTheme', () => {
  it('claro → escuro → Midnight → claro', () => {
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('midnight');
    expect(nextTheme('midnight')).toBe('light');
  });

  it('isTheme aceita só os três temas', () => {
    expect(THEMES.every(isTheme)).toBe(true);
    for (const value of ['system', '', null, 'Dark', 1]) expect(isTheme(value)).toBe(false);
  });
});

describe('Midnight no CSS e no HTML (mesmas regras de ui/theme.ts)', () => {
  const css = read('../src/theme.css');

  /** Declarações de um bloco `seletor { … }` (sem espaços nem comentários). */
  function declarations(selector: string, from = 0): string[] {
    const start = css.indexOf(`${selector} {`, from);
    expect(start).toBeGreaterThan(-1);
    const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
    return body
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean);
  }

  it('fundo preto puro', () => {
    expect(declarations(":root[data-theme='midnight']")).toContain('--bg: #000000');
    expect(THEME_COLORS.midnight).toBe('#000000');
  });

  it('o bloco escolhido e o padrão do celular têm os mesmos valores', () => {
    const media = css.indexOf('@media (prefers-color-scheme: dark) and (pointer: coarse)');
    expect(media).toBeGreaterThan(-1);
    expect(declarations(':root:not([data-theme])', media)).toEqual(
      declarations(":root[data-theme='midnight']"),
    );
  });

  it('a media query de celular do CSS e do HTML é a mesma de PHONE_DEVICE_QUERY', () => {
    const withDark = PHONE_DEVICE_QUERY.split(', ')
      .map((part) => `(prefers-color-scheme: dark) and ${part}`)
      .join(', ');
    const cssQuery = css
      .slice(css.indexOf('@media (prefers-color-scheme: dark) and (pointer: coarse)'))
      .split('{')[0]!
      .replace('@media ', '')
      .replace(/\s+/g, ' ')
      .trim();
    expect(cssQuery).toBe(withDark);
    expect(read('../index.html')).toContain(`content="#000000"\n      media="${withDark}"`);
  });

  it('prefs-init.js usa as mesmas cores e aceita os três temas', () => {
    const init = read('../public/prefs-init.js');
    for (const theme of THEMES) {
      expect(init).toContain(`${theme}: '${THEME_COLORS[theme]}'`);
      expect(init).toContain(`theme === '${theme}'`);
    }
  });
});
