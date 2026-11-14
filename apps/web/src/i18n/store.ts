import { useSyncExternalStore } from 'react';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@ga-deckbuilder/core';
import { en, type Messages } from './en';
import { ptBR } from './pt-BR';

/**
 * Idioma da interface. Inglês por padrão; a escolha fica neste navegador
 * (`localStorage`, mesma chave lida por `public/prefs-init.js`). Um estado de
 * módulo (e não só um contexto React) permite traduzir também mensagens
 * criadas fora de componentes (erros de armazenamento, rede…).
 */

export const LOCALE_STORAGE_KEY = 'ga-locale';

const MESSAGES: Record<Locale, Messages> = { en, 'pt-BR': ptBR };

/** Nome de cada idioma nele mesmo, para o seletor. */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', 'pt-BR': 'Português' };

function readStoredLocale(): Locale {
  try {
    const value = localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(value) ? value : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

let current: Locale = typeof localStorage === 'undefined' ? DEFAULT_LOCALE : readStoredLocale();
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  return current;
}

/** Mensagens do idioma atual (para código fora de componentes). */
export function messages(): Messages {
  return MESSAGES[current];
}

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Sem armazenamento: vale só nesta visita.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface I18n {
  readonly locale: Locale;
  readonly m: Messages;
  readonly setLocale: (locale: Locale) => void;
  /** Número no formato do idioma (ex.: 2,535 / 2.535). */
  readonly number: (value: number) => string;
  /** Número com uma casa decimal (ex.: 2.1 / 2,1). */
  readonly decimal: (value: number) => string;
  /** Data e hora curtas (ex.: 11/14/26, 7:40 AM / 14/11/2026, 07:40). */
  readonly dateTime: (value: string | number | Date) => string;
  /** Só a data (ex.: 11/14/2026 / 14/11/2026). */
  readonly date: (value: string | number | Date) => string;
}

interface Formatters {
  readonly number: Intl.NumberFormat;
  readonly decimal: Intl.NumberFormat;
  readonly dateTime: Intl.DateTimeFormat;
  readonly date: Intl.DateTimeFormat;
}

const formatters = new Map<Locale, Formatters>();

export function formattersFor(locale: Locale): Formatters {
  let f = formatters.get(locale);
  if (!f) {
    f = {
      number: new Intl.NumberFormat(locale),
      decimal: new Intl.NumberFormat(locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      dateTime: new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }),
      date: new Intl.DateTimeFormat(locale, { dateStyle: 'short' }),
    };
    formatters.set(locale, f);
  }
  return f;
}

/** Idioma atual e mensagens; o componente renderiza de novo quando o idioma muda. */
export function useI18n(): I18n {
  const locale = useSyncExternalStore(subscribe, getLocale, getLocale);
  const f = formattersFor(locale);
  return {
    locale,
    m: MESSAGES[locale],
    setLocale,
    number: (value) => f.number.format(value),
    decimal: (value) => f.decimal.format(value),
    dateTime: (value) => f.dateTime.format(new Date(value)),
    date: (value) => f.date.format(new Date(value)),
  };
}
