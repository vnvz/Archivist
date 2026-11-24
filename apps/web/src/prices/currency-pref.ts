import { currencyForLocale } from '@ga-deckbuilder/core';

/**
 * Moeda escolhida para os preços (Fase 17). Preferência deste navegador; sem
 * escolha, a moeda da região do idioma do navegador (`pt-BR` → BRL). Leitura
 * e gravação protegidas como em `ui/edit-mode.ts`.
 */
export const CURRENCY_KEY = 'ga-deckbuilder:currency';

type PrefStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): PrefStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function defaultLanguages(): readonly string[] {
  try {
    return globalThis.navigator?.languages ?? [];
  } catch {
    return [];
  }
}

const isCurrencyCode = (value: string | null): value is string =>
  value !== null && /^[A-Z]{3}$/.test(value);

export function readCurrency(
  storage: PrefStorage | null = defaultStorage(),
  languages: readonly string[] = defaultLanguages(),
): string {
  try {
    const saved = storage?.getItem(CURRENCY_KEY) ?? null;
    if (isCurrencyCode(saved)) return saved;
  } catch {
    // Armazenamento indisponível: usa a moeda do idioma.
  }
  return currencyForLocale(languages);
}

export function saveCurrency(currency: string, storage: PrefStorage | null = defaultStorage()) {
  try {
    storage?.setItem(CURRENCY_KEY, currency);
  } catch {
    // Sem armazenamento: vale só nesta visita.
  }
}
