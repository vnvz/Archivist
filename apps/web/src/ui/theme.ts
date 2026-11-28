/**
 * Temas do site (docs/ARCHITECTURE.md §5.6): claro, escuro e Nightframe (id
 * interno `midnight`; fundo #000000, para telas OLED/AMOLED gastarem menos
 * bateria). A escolha fica em
 * `localStorage` (`ga-theme`) e vira `<html data-theme="…">`; sem escolha, o
 * site segue o sistema e, no celular com o sistema escuro, usa o Nightframe.
 * A escolha `time` segue o relógio do aparelho: claro de dia, escuro à noite
 * (Nightframe no celular).
 *
 * O CSS (`styles/tokens.css`) e `public/prefs-init.js` (antes da primeira pintura)
 * aplicam as mesmas regras; este módulo é a fonte para a interface.
 */

export type Theme = 'light' | 'dark' | 'midnight';

export const THEMES: readonly Theme[] = ['light', 'dark', 'midnight'];

/** O que o usuário pode escolher: um tema fixo ou `time` (pelo horário do aparelho). */
export type ThemeChoice = Theme | 'time';

export const THEME_CHOICES: readonly ThemeChoice[] = ['light', 'dark', 'midnight', 'time'];

/** Opções do menu de tema, na ordem: `system` = sem escolha salva (segue o sistema). */
export type ThemeOption = ThemeChoice | 'system';
export const THEME_OPTIONS: readonly ThemeOption[] = ['system', ...THEME_CHOICES];

/**
 * Horário do tema claro na escolha `time`: das 7h (inclusive) às 19h (exclusive),
 * no fuso do aparelho. Mesmos valores em `public/prefs-init.js`.
 */
export const DAY_START_HOUR = 7;
export const DAY_END_HOUR = 19;

/** Mesma chave lida por `public/prefs-init.js`. */
export const THEME_STORAGE_KEY = 'ga-theme';

/** Cor da barra do navegador (`<meta name="theme-color">`) em cada tema: o `--bg` dele. */
export const THEME_COLORS: Readonly<Record<Theme, string>> = {
  light: '#f3efe6',
  dark: '#10131b',
  midnight: '#000000',
};

export const PREFERS_LIGHT_QUERY = '(prefers-color-scheme: light)';

/**
 * Celular: toque como ponteiro principal e o menor lado da tela abaixo de 600 px
 * (mesmo limite do layout de celular). Vale em pé e deitado; tablets ficam de
 * fora. Igual à media query do Nightframe padrão em `styles/tokens.css`.
 */
export const PHONE_DEVICE_QUERY =
  '(pointer: coarse) and (max-width: 599px), (pointer: coarse) and (max-height: 599px)';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'midnight';
}

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return isTheme(value) || value === 'time';
}

/** Hora do dia (0–23) em que vale o tema claro na escolha `time`. */
export function isDaytime(hour: number): boolean {
  return hour >= DAY_START_HOUR && hour < DAY_END_HOUR;
}

/**
 * Tema em uso: o escolhido; `time`, pelo horário; sem escolha, o do sistema. Nos
 * dois automáticos, o escuro vira Nightframe no celular.
 */
export function resolveTheme(
  chosen: ThemeChoice | null,
  system: { readonly prefersLight: boolean; readonly isPhone: boolean; readonly hour?: number },
): Theme {
  if (chosen === 'time') {
    if (isDaytime(system.hour ?? new Date().getHours())) return 'light';
    return system.isPhone ? 'midnight' : 'dark';
  }
  if (chosen) return chosen;
  if (system.prefersLight) return 'light';
  return system.isPhone ? 'midnight' : 'dark';
}

/**
 * Milissegundos até a próxima troca de tema na escolha `time` (7h ou 19h). Usado
 * para trocar na hora certa sem ficar consultando o relógio.
 */
export function msUntilNextThemeChange(now: Date): number {
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  const hour = now.getHours();
  if (hour < DAY_START_HOUR) next.setHours(DAY_START_HOUR);
  else if (hour < DAY_END_HOUR) next.setHours(DAY_END_HOUR);
  else {
    next.setDate(next.getDate() + 1);
    next.setHours(DAY_START_HOUR);
  }
  return next.getTime() - now.getTime();
}

/** Escolha salva neste navegador; `null` = seguir o sistema. */
export function storedTheme(): ThemeChoice | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeChoice(value) ? value : null;
  } catch {
    return null;
  }
}

function matches(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

export function systemTheme(): Theme {
  return resolveTheme(null, {
    prefersLight: matches(PREFERS_LIGHT_QUERY),
    isPhone: matches(PHONE_DEVICE_QUERY),
  });
}

/** Tema em uso agora (escolha salva ou sistema). */
export function currentTheme(): Theme {
  return resolveTheme(storedTheme(), {
    prefersLight: matches(PREFERS_LIGHT_QUERY),
    isPhone: matches(PHONE_DEVICE_QUERY),
  });
}

/** Aplica um tema na página: `data-theme` no `<html>` e a cor da barra do navegador. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = THEME_COLORS[theme];
  }
}

/**
 * Cor de cada `<meta name="theme-color">` do `index.html` ao seguir o sistema,
 * pela media query dela: a do celular escuro é a do Nightframe.
 */
export function systemBarColor(media: string): string {
  if (media.includes('pointer: coarse')) return THEME_COLORS.midnight;
  return media.includes('light') ? THEME_COLORS.light : THEME_COLORS.dark;
}

/**
 * Aplica e guarda a opção do menu. `system` apaga a escolha: sem `data-theme`,
 * o CSS segue o sistema, e cada meta volta à cor da sua media query. Sem
 * armazenamento (modo privado restrito), vale só nesta visita. Devolve o tema
 * em uso.
 */
export function chooseTheme(option: ThemeOption): Theme {
  try {
    if (option === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, option);
  } catch {
    // vale só nesta visita
  }
  const theme = resolveTheme(option === 'system' ? null : option, {
    prefersLight: matches(PREFERS_LIGHT_QUERY),
    isPhone: matches(PHONE_DEVICE_QUERY),
  });
  if (option !== 'system') {
    applyTheme(theme);
    return theme;
  }
  delete document.documentElement.dataset.theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = systemBarColor(meta.media);
  }
  return theme;
}
