import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/store';
import {
  PHONE_DEVICE_QUERY,
  PREFERS_LIGHT_QUERY,
  chooseTheme,
  currentTheme,
  nextTheme,
  storedTheme,
  type Theme,
} from './theme';

/**
 * Botão de tema do cabeçalho: claro → escuro → Midnight → claro. Mostra o
 * tema em uso; o rótulo diz para qual vai. Sem escolha salva, o site segue o
 * sistema (e acompanha mudanças dele); a escolha fica só neste navegador.
 */
export function ThemeToggle() {
  const { m } = useI18n();
  const [theme, setTheme] = useState<Theme>(currentTheme);

  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const queries = [matchMedia(PREFERS_LIGHT_QUERY), matchMedia(PHONE_DEVICE_QUERY)];
    const follow = () => {
      if (!storedTheme()) setTheme(currentTheme());
    };
    for (const query of queries) query.addEventListener('change', follow);
    return () => {
      for (const query of queries) query.removeEventListener('change', follow);
    };
  }, []);

  const next = nextTheme(theme);
  const label = {
    light: m.app.themeToLight,
    dark: m.app.themeToDark,
    midnight: m.app.themeToMidnight,
  }[next];

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={label}
      title={label}
      onClick={() => {
        chooseTheme(next);
        setTheme(next);
      }}
    >
      {theme === 'light' ? <SunIcon /> : theme === 'dark' ? <MoonIcon /> : <MidnightIcon />}
    </button>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Midnight: lua cheia (preenchida) com uma estrela, para diferenciar do escuro. */
function MidnightIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M17.5 15.6A7.4 7.4 0 0 1 8 6a7.4 7.4 0 1 0 9.5 9.6z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="m18 3.5.7 1.6 1.6.7-1.6.7L18 8.1l-.7-1.6-1.6-.7 1.6-.7Z" fill="currentColor" />
    </svg>
  );
}
