import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  PHONE_DEVICE_QUERY,
  THEMES,
  THEME_CHOICES,
  THEME_COLORS,
  THEME_OPTIONS,
  isDaytime,
  isTheme,
  isThemeChoice,
  msUntilNextThemeChange,
  resolveTheme,
  systemBarColor,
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

describe('pelo horário', () => {
  it('claro das 7h às 18h59; à noite, escuro (Midnight no celular)', () => {
    for (let hour = 0; hour < 24; hour++) {
      const day = hour >= 7 && hour < 19;
      expect(isDaytime(hour)).toBe(day);
      expect(resolveTheme('time', { prefersLight: false, isPhone: false, hour })).toBe(
        day ? 'light' : 'dark',
      );
      expect(resolveTheme('time', { prefersLight: true, isPhone: true, hour })).toBe(
        day ? 'light' : 'midnight',
      );
    }
  });

  it('próxima troca: às 7h ou às 19h, no fuso do aparelho', () => {
    const at = (h: number, min = 0) => new Date(2026, 10, 27, h, min);
    const hours = (ms: number) => ms / 3_600_000;
    expect(hours(msUntilNextThemeChange(at(6, 30)))).toBe(0.5);
    expect(hours(msUntilNextThemeChange(at(7)))).toBe(12);
    expect(hours(msUntilNextThemeChange(at(18, 59)))).toBeCloseTo(1 / 60);
    expect(hours(msUntilNextThemeChange(at(19)))).toBe(12);
    expect(hours(msUntilNextThemeChange(at(23)))).toBe(8);
    expect(hours(msUntilNextThemeChange(at(0)))).toBe(7);
  });
});

describe('opções do menu', () => {
  it('Sistema, Claro, Escuro, Nightframe e Automático, nessa ordem', () => {
    expect(THEME_OPTIONS).toEqual(['system', 'light', 'dark', 'midnight', 'time']);
  });

  it('"Sistema" devolve a cada meta do index.html a cor da sua media query', () => {
    const html = read('../index.html');
    const metas = [
      ...html.matchAll(/<meta\s+name="theme-color"\s+content="([^"]+)"\s+media="([^"]+)"/g),
    ];
    expect(metas.length).toBe(3);
    for (const [, content, media] of metas) expect(systemBarColor(media!)).toBe(content!);
  });

  it('isTheme aceita só os três temas; isThemeChoice, também o horário', () => {
    expect(THEMES.every(isTheme)).toBe(true);
    expect(isTheme('time')).toBe(false);
    expect(THEME_CHOICES.every(isThemeChoice)).toBe(true);
    for (const value of ['system', '', null, 'Dark', 1]) {
      expect(isTheme(value)).toBe(false);
      expect(isThemeChoice(value)).toBe(false);
    }
  });
});

describe('Midnight no CSS e no HTML (mesmas regras de ui/theme.ts)', () => {
  const css = read('../src/styles/tokens.css');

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

  it('prefs-init.js resolve o horário com as mesmas horas e a mesma query de celular', () => {
    const init = read('../public/prefs-init.js').replace(/\s+/g, ' ');
    expect(init).toContain(`theme === 'time'`);
    expect(init).toContain(`hour >= ${DAY_START_HOUR} && hour < ${DAY_END_HOUR}`);
    expect(init).toContain(`'${PHONE_DEVICE_QUERY}'`);
  });
});
