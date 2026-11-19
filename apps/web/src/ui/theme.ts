/**
 * Temas do site (docs/ARCHITECTURE.md §5.6): claro, escuro e Midnight (fundo
 * #000000, para telas OLED/AMOLED gastarem menos bateria). A escolha fica em
 * `localStorage` (`ga-theme`) e vira `<html data-theme="…">`; sem escolha, o
 * site segue o sistema e, no celular com o sistema escuro, usa o Midnight.
 *
 * O CSS (`theme.css`) e `public/prefs-init.js` (antes da primeira pintura)
 * aplicam as mesmas regras; este módulo é a fonte para a interface.
 */

export type Theme = 'light' | 'dark' | 'midnight';

/** Ordem do botão do cabeçalho: cada toque vai para o próximo. */
export const THEMES: readonly Theme[] = ['light', 'dark', 'midnight'];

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
 * fora. Igual à media query do Midnight padrão em `theme.css`.
 */
export const PHONE_DEVICE_QUERY =
  '(pointer: coarse) and (max-width: 599px), (pointer: coarse) and (max-height: 599px)';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'midnight';
}

/** Tema em uso: o escolhido; sem escolha, o do sistema (Midnight no lugar do escuro no celular). */
export function resolveTheme(
  chosen: Theme | null,
  system: { readonly prefersLight: boolean; readonly isPhone: boolean },
): Theme {
  if (chosen) return chosen;
  if (system.prefersLight) return 'light';
  return system.isPhone ? 'midnight' : 'dark';
}

/** Próximo tema do botão: claro → escuro → Midnight → claro. */
export function nextTheme(theme: Theme): Theme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] ?? 'light';
}

/** Escolha salva neste navegador; `null` = seguir o sistema. */
export function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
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

/**
 * Aplica e guarda a escolha: `data-theme` no `<html>` e a cor da barra do
 * navegador. Sem armazenamento (modo privado restrito), vale só nesta visita.
 */
export function chooseTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = THEME_COLORS[theme];
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // vale só nesta visita
  }
}
