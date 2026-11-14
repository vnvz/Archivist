import { LOCALES, isLocale } from '@ga-deckbuilder/core';
import { LOCALE_NAMES, useI18n } from '../i18n/store';

/** Seletor de idioma do cabeçalho; cada idioma aparece com o próprio nome. */
export function LanguageSelect() {
  const { locale, m, setLocale } = useI18n();
  return (
    <label className="language-select" title={m.app.language}>
      <span className="visually-hidden">{m.app.language}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.7" />
        <path
          d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </svg>
      <select
        value={locale}
        onChange={(e) => {
          if (isLocale(e.target.value)) setLocale(e.target.value);
        }}
      >
        {LOCALES.map((value) => (
          <option key={value} value={value} lang={value}>
            {LOCALE_NAMES[value]}
          </option>
        ))}
      </select>
    </label>
  );
}
