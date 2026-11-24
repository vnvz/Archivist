import type { FxRates } from './types';

/**
 * Moeda local (Fase 17). Sem geolocalização nem consulta de IP: a moeda
 * padrão vem da região do idioma do navegador (`pt-BR` → BRL), e a pessoa
 * pode trocar. Os preços de origem estão em USD.
 */

/** Região (ISO 3166-1) → moeda (ISO 4217). Regiões fora da lista usam USD. */
const REGION_CURRENCY: Readonly<Record<string, string>> = {
  US: 'USD',
  BR: 'BRL',
  PT: 'EUR',
  ES: 'EUR',
  FR: 'EUR',
  DE: 'EUR',
  IT: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  IE: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
  LU: 'EUR',
  SK: 'EUR',
  SI: 'EUR',
  EE: 'EUR',
  LV: 'EUR',
  LT: 'EUR',
  HR: 'EUR',
  MT: 'EUR',
  CY: 'EUR',
  GB: 'GBP',
  CH: 'CHF',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  PL: 'PLN',
  CZ: 'CZK',
  HU: 'HUF',
  RO: 'RON',
  TR: 'TRY',
  CA: 'CAD',
  MX: 'MXN',
  AR: 'ARS',
  CL: 'CLP',
  CO: 'COP',
  PE: 'PEN',
  UY: 'UYU',
  JP: 'JPY',
  KR: 'KRW',
  CN: 'CNY',
  TW: 'TWD',
  HK: 'HKD',
  SG: 'SGD',
  MY: 'MYR',
  TH: 'THB',
  ID: 'IDR',
  PH: 'PHP',
  IN: 'INR',
  AU: 'AUD',
  NZ: 'NZD',
  ZA: 'ZAR',
};

export const BASE_CURRENCY = 'USD';

/** Região de uma etiqueta de idioma (`pt-BR` → `BR`); `null` sem região. */
function regionOf(tag: string): string | null {
  try {
    return new Intl.Locale(tag).region ?? null;
  } catch {
    return null;
  }
}

/**
 * Moeda pela região do primeiro idioma que tem região (`navigator.languages`).
 * Sem região ou região fora da lista: USD.
 */
export function currencyForLocale(languages: readonly string[]): string {
  for (const tag of languages) {
    const region = regionOf(tag);
    if (region) return REGION_CURRENCY[region.toUpperCase()] ?? BASE_CURRENCY;
  }
  return BASE_CURRENCY;
}

/** Valor em USD convertido; `null` se não houver taxa para a moeda. */
export function convertUsd(amountUsd: number, currency: string, fx: FxRates | null): number | null {
  if (currency === BASE_CURRENCY) return amountUsd;
  const rate = fx && Object.hasOwn(fx.rates, currency) ? fx.rates[currency] : undefined;
  return rate ? amountUsd * rate.rate : null;
}

/** Moedas oferecidas no seletor: USD e as que têm taxa, em ordem alfabética. */
export function availableCurrencies(fx: FxRates | null): string[] {
  const codes = new Set([BASE_CURRENCY, ...(fx ? Object.keys(fx.rates) : [])]);
  return [...codes].sort();
}
